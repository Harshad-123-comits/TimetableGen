import React, { createContext, useState, useEffect, useCallback } from 'react';
import { api, clearAuthStorage } from '../services/apiClient';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [user, setUser] = useState(() => {
    try {
      const saved = localStorage.getItem('user');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('token')));

  const applyAuthSession = useCallback((data) => {
    if (data?.token) {
      localStorage.setItem('token', data.token);
      setToken(data.token);
    }
    if (data?.refreshToken) {
      localStorage.setItem('refreshToken', data.refreshToken);
    }
    const userObj = {
      _id: data._id,
      name: data.name,
      email: data.email,
      role: data.role,
      department: data.department,
      facultyId: data.facultyId,
    };
    localStorage.setItem('user', JSON.stringify(userObj));
    setUser(userObj);
  }, []);

  const clearSession = useCallback(() => {
    clearAuthStorage();
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      const currentToken = localStorage.getItem('token');
      if (!currentToken) {
        if (active) setLoading(false);
        return;
      }
      try {
        const me = await api.get('/auth/me');
        if (active && me) {
          setUser(me);
          localStorage.setItem('user', JSON.stringify(me));
        }
      } catch {
        if (active) {
          clearSession();
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    hydrate();
    return () => {
      active = false;
    };
  }, [clearSession]);

  useEffect(() => {
    const handleUnauthorized = () => {
      clearSession();
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [clearSession]);

  const login = async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    applyAuthSession(data);
    return data;
  };

  const logout = async () => {
    const refreshToken = localStorage.getItem('refreshToken');
    try {
      if (localStorage.getItem('token')) {
        await api.post('/auth/logout', { refreshToken }).catch(() => {});
      }
    } finally {
      clearSession();
    }
  };

  const value = {
    token,
    user,
    role: user?.role || null,
    isAuthenticated: Boolean(token && user),
    loading,
    login,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export { AuthContext };
