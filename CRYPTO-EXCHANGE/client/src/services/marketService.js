import { apiClient } from './api.js';

export const marketService = {
  getMarkets: async () => {
    const { data } = await apiClient.get('/markets');
    return data.data;
  },
  getMarketDetail: async (symbol) => {
    const safe = encodeURIComponent(symbol.replace('/', '-'));
    const { data } = await apiClient.get(`/markets/${safe}`);
    return data.data;
  },
  getCandles: async (symbol = 'BTC/USDT', interval = '1m', limit = 120) => {
    const { data } = await apiClient.get('/markets/candles', {
      params: { symbol, interval, limit },
    });
    return data.data;
  },
  getHealth: async () => {
    const { data } = await apiClient.get('/health');
    return data.data;
  },
};
