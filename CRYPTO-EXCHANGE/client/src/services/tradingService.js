import { apiClient } from './api.js';

export const tradingService = {
  buy: async (payload) => {
    const { data } = await apiClient.post('/trades/buy', payload);
    return data.data;
  },
  sell: async (payload) => {
    const { data } = await apiClient.post('/trades/sell', payload);
    return data.data;
  },
  getHistory: async (params = {}) => {
    const { data } = await apiClient.get('/trades/history', { params });
    return data.data;
  },
};
