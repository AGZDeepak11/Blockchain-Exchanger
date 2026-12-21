import { apiClient } from './api.js';

export const authService = {
  register: async (payload) => {
    const { data } = await apiClient.post('/auth/register', payload);
    return data.data;
  },
  login: async (payload) => {
    const { data } = await apiClient.post('/auth/login', payload);
    return data.data;
  },
  getProfile: async () => {
    const { data } = await apiClient.get('/auth/profile');
    return data.data;
  },
  logout: async () => {
    const { data } = await apiClient.post('/auth/logout');
    return data.data;
  },
  changePassword: async (payload) => {
    const { data } = await apiClient.patch('/auth/password', payload);
    return data.data;
  },
  updateSecuritySettings: async (payload) => {
    const { data } = await apiClient.patch('/auth/security', payload);
    return data.data;
  },
  revokeSession: async (sessionId) => {
    const { data } = await apiClient.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`);
    return data.data;
  },
};
