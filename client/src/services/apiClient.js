let refreshPromise = null;

export const getHeaders = (extraHeaders = {}, isFormData = false) => {
  const headers = { ...extraHeaders };
  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const token = localStorage.getItem('token');
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
};

export const clearAuthStorage = () => {
  localStorage.removeItem('token');
  localStorage.removeItem('refreshToken');
  localStorage.removeItem('user');
};

const notifyUnauthorized = () => {
  clearAuthStorage();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('auth:unauthorized'));
  }
};

const parseErrorPayload = async (response) => {
  const data = await response.json().catch(() => null);
  const message =
    data?.error?.message ||
    data?.message ||
    `API Error: ${response.status} ${response.statusText}`;

  const err = new Error(message);
  err.status = response.status;
  err.code = data?.error?.code || (response.status === 429 ? 'RATE_LIMIT_EXCEEDED' : 'API_ERROR');
  err.details = data?.error?.details || data?.diagnostics;
  err.data = data;

  if (response.status === 429) {
    const retryHeader = response.headers?.get?.('Retry-After');
    const retryAfterSeconds =
      Number(retryHeader) || data?.error?.details?.retryAfterSeconds || 60;
    err.retryAfterSeconds = retryAfterSeconds;
    err.message =
      data?.error?.message ||
      `Too many requests. Please wait ${retryAfterSeconds} seconds before trying again.`;
  }

  return err;
};

const tryRefreshToken = async () => {
  const refreshToken = localStorage.getItem('refreshToken');
  if (!refreshToken) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.token) {
          localStorage.setItem('token', data.token);
          if (data.refreshToken) {
            localStorage.setItem('refreshToken', data.refreshToken);
          }
          if (data.user) {
            localStorage.setItem('user', JSON.stringify(data.user));
          }
          return data.token;
        }
        return null;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
};

export const handleResponse = async (response) => {
  if (!response.ok) {
    throw await parseErrorPayload(response);
  }
  if (response.status === 204) return null;
  return response.json();
};

const request = async (endpoint, options = {}, { allowRetryOn401 = true, responseType = 'json' } = {}) => {
  const { timeoutMs, signal: externalSignal, headers: customHeaders, body, ...rest } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const controller = new AbortController();
  let timeoutId;
  if (timeoutMs) {
    timeoutId = setTimeout(() => controller.abort(new Error('Request timed out')), timeoutMs);
  }
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', () => controller.abort(externalSignal.reason), { once: true });
    }
  }

  const url = endpoint.startsWith('/api') ? endpoint : `/api${endpoint}`;

  try {
    const response = await fetch(url, {
      ...rest,
      body,
      headers: getHeaders(customHeaders, isFormData),
      signal: controller.signal,
    });

    const isAuthRoute = url.includes('/auth/login') || url.includes('/auth/refresh') || url.includes('/auth/register');

    if (response.status === 401 && allowRetryOn401 && !isAuthRoute) {
      const newToken = await tryRefreshToken();
      if (newToken) {
        return request(endpoint, options, { allowRetryOn401: false, responseType });
      }
      notifyUnauthorized();
      throw await parseErrorPayload(response);
    }

    if (response.status === 401 && !isAuthRoute) {
      notifyUnauthorized();
    }

    if (!response.ok) {
      throw await parseErrorPayload(response);
    }

    if (responseType === 'blob') {
      return response.blob();
    }
    if (responseType === 'text') {
      return response.text();
    }
    if (response.status === 204) return null;
    return response.json();
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
};

export const api = {
  request,
  get: (endpoint, options = {}) => request(endpoint, { ...options, method: 'GET' }),
  post: (endpoint, data, options = {}) =>
    request(endpoint, {
      ...options,
      method: 'POST',
      body: data instanceof FormData ? data : JSON.stringify(data),
    }),
  put: (endpoint, data, options = {}) =>
    request(endpoint, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  patch: (endpoint, data, options = {}) =>
    request(endpoint, {
      ...options,
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  delete: (endpoint, options = {}) => request(endpoint, { ...options, method: 'DELETE' }),
  upload: (endpoint, formData, options = {}) =>
    request(endpoint, { ...options, method: 'POST', body: formData }),
  blob: (endpoint, options = {}) =>
    request(endpoint, { ...options, method: 'GET' }, { responseType: 'blob' }),
};
