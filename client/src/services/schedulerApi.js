import { api } from './apiClient';

const triggerDownload = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.URL.revokeObjectURL(url);
};

export const schedulerApi = {
  startJob: (academicContext, options = {}) => api.post('/scheduler/jobs', academicContext, options),
  getJob: (jobId, options = {}) => api.get(`/scheduler/jobs/${jobId}`, options),
  cancelJob: (jobId) => api.post(`/scheduler/jobs/${jobId}/cancel`, {}),

  precheck: (academicContext) => api.post('/scheduler/precheck', academicContext),
  getContextSummary: (academicContext) => api.post('/scheduler/context-summary', academicContext),

  generateTimetable: async (academicContext, { onProgress, signal, pollIntervalMs = 800, ...options } = {}) => {
    let startResp;
    try {
      startResp = await api.post('/scheduler/jobs', academicContext, { signal, ...options });
    } catch (err) {
      if (err?.status === 404) {
        return api.post('/scheduler/generate', academicContext, { timeoutMs: 130000, signal, ...options });
      }
      throw err;
    }

    const jobId = startResp?.jobId;
    if (!jobId) {
      return startResp;
    }

    onProgress?.(startResp);

    const cancelOnAbort = () => {
      api.post(`/scheduler/jobs/${jobId}/cancel`, {}).catch(() => {});
    };

    if (signal) {
      if (signal.aborted) {
        cancelOnAbort();
        const abortErr = new Error('Generation cancelled');
        abortErr.code = 'CANCELLED';
        throw abortErr;
      }
      signal.addEventListener('abort', cancelOnAbort, { once: true });
    }

    try {
      while (true) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, pollIntervalMs);
          if (signal) {
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                const abortErr = new Error('Generation cancelled');
                abortErr.code = 'CANCELLED';
                reject(abortErr);
              },
              { once: true }
            );
          }
        });

        const job = await api.get(`/scheduler/jobs/${jobId}`, { signal });
        onProgress?.(job);

        if (job.status === 'COMPLETED') {
          return job.result;
        }
        if (job.status === 'CANCELLED') {
          const abortErr = new Error('Generation cancelled');
          abortErr.code = 'CANCELLED';
          throw abortErr;
        }
        if (job.status === 'FAILED') {
          const failErr = new Error(job.error || 'Timetable generation failed');
          failErr.code = job.code || 'GENERATION_FAILED';
          failErr.diagnostics = job.diagnostics;
          failErr.details = job.details;
          throw failErr;
        }
      }
    } finally {
      if (signal) {
        signal.removeEventListener('abort', cancelOnAbort);
      }
    }
  },

  getTimetables: (params = {}) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v !== undefined && v !== '')
    ).toString();
    return api.get(qs ? `/scheduler/timetables?${qs}` : '/scheduler/timetables');
  },

  getTimetableById: (id) => api.get(`/scheduler/timetables/${id}`),

  validateMove: (data, options = {}) => api.post('/scheduler/validate-move', data, options),

  validateTimetable: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/validate`, { expectedVersion }),

  moveTimetable: (id, data) => api.put(`/scheduler/timetables/${id}/move`, data),

  lockSession: (id, sessionId, locked, expectedVersion) =>
    api.patch(`/scheduler/timetables/${id}/lock`, { sessionId, locked, expectedVersion }),

  resolveUnlocked: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/resolve-unlocked`, { expectedVersion }),

  aiEditPreview: (id, naturalLanguage) =>
    api.post(`/scheduler/timetables/${id}/ai-edit-preview`, { naturalLanguage }),

  aiEditApply: (id, payload) =>
    api.post(`/scheduler/timetables/${id}/ai-edit-apply`, payload),

  createDraft: (id) => api.post(`/scheduler/timetables/${id}/create-draft`, {}),

  requestApproval: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/request-approval`, { expectedVersion }),

  approveTimetable: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/approve`, { expectedVersion }),

  rejectTimetable: (id, reason, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/reject`, { reason, expectedVersion }),

  publishTimetable: (id, expectedVersion) =>
    api.post(`/scheduler/timetables/${id}/publish`, { expectedVersion }),

  getAuditLogs: (id) => api.get(`/scheduler/timetables/${id}/audit`),

  getReviewDiff: (id) => api.get(`/scheduler/timetables/${id}/review-diff`),

  getMyTimetable: () => api.get('/scheduler/my-timetable'),

  computeImpact: (payload) => api.post('/scheduler/impact', payload),
  listImpactReports: () => api.get('/scheduler/impact'),
  getImpactReport: (id) => api.get(`/scheduler/impact/${id}`),
  approveImpact: (id, departmentId) => api.post(`/scheduler/impact/${id}/approve`, { departmentId }),
  rejectImpact: (id, reason) => api.post(`/scheduler/impact/${id}/reject`, { reason }),
  applyImpact: (id) => api.post(`/scheduler/impact/${id}/apply`, {}),
  rollbackTimetable: (id, targetTimetableId) =>
    api.post(`/scheduler/timetables/${id}/rollback`, { targetTimetableId }),

  downloadTimetableCsv: async (id, query = '') => {
    const suffix = query ? `?${query}` : '';
    const blob = await api.blob(`/export/timetable/${id}/csv${suffix}`);
    triggerDownload(blob, `timetable-${id}.csv`);
  },

  downloadTimetablePdf: async (id, query = '') => {
    const suffix = query ? `?${query}` : '';
    const blob = await api.blob(`/export/timetable/${id}/pdf${suffix}`);
    triggerDownload(blob, `timetable-${id}.pdf`);
  },

  getTimetableAnalytics: (id) => api.get(`/reports/timetable/${id}/analytics`),
};
