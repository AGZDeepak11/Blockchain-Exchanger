import axios from 'axios';

const resolveDefaultApiUrl = () => {
  if (import.meta.env.DEV) {
    return '/api';
  }
  return import.meta.env.VITE_API_URL?.replace(/\/$/, '') || 'http://localhost:5000/api';
};

const resolveDefaultSocketUrl = () => {
  if (import.meta.env.DEV && typeof window !== 'undefined') {
    return window.location.origin;
  }
  return import.meta.env.VITE_SOCKET_URL?.replace(/\/$/, '') || 'http://localhost:5000';
};

export const API_URL = resolveDefaultApiUrl();
export const SOCKET_URL = resolveDefaultSocketUrl();

const TOKEN_KEY = 'crypto_exchange_jwt_v1';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  if (!token) {
    localStorage.removeItem(TOKEN_KEY);
  } else {
    localStorage.setItem(TOKEN_KEY, token);
  }
}

export const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401 && getStoredToken()) {
      const reqUrl = String(err.config?.url || '');
      if (!reqUrl.includes('/auth/login') && !reqUrl.includes('/auth/register')) {
        setStoredToken(null);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('cx:unauthorized'));
        }
      }
    }
    const serverMsg =
      err.response?.data?.message ||
      (err.message === 'Network Error'
        ? `Cannot reach backend server (${API_URL}). Verify server is running on port 5000.`
        : err.message) ||
      'API request failed';
    const custom = new Error(serverMsg);
    custom.status = err.response?.status;
    custom.code = err.response?.data?.code;
    custom.details = err.response?.data?.details;
    return Promise.reject(custom);
  },
);
