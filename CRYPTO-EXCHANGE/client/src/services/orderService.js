import { apiClient } from './api.js';

export const orderService = {
  createOrder: async (payload) => {
    const { data } = await apiClient.post('/orders', payload);
    return data.data;
  },
  listOrders: async (params = {}) => {
    const { data } = await apiClient.get('/orders', { params });
    return data.data;
  },
  getOrderById: async (id) => {
    const { data } = await apiClient.get(`/orders/${encodeURIComponent(id)}`);
    return data.data;
  },
  cancelOrder: async (id) => {
    const { data } = await apiClient.delete(`/orders/${encodeURIComponent(id)}`);
    return data.data;
  },
};
