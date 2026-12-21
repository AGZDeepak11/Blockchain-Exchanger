import { apiClient } from './api.js';

export const walletService = {
  getWalletOverview: async () => {
    const { data } = await apiClient.get('/wallet');
    return data.data;
  },
  getAssets: async () => {
    const { data } = await apiClient.get('/wallet/assets');
    return data.data;
  },
  getTransactions: async (params = {}) => {
    const { data } = await apiClient.get('/wallet/transactions', { params });
    return data.data;
  },
  simulateDeposit: async (payload) => {
    const { data } = await apiClient.post('/wallet/simulate-deposit', payload);
    return data.data;
  },
  simulateWithdraw: async (payload) => {
    const { data } = await apiClient.post('/wallet/simulate-withdraw', payload);
    return data.data;
  },
  getPortfolio: async () => {
    const { data } = await apiClient.get('/portfolio');
    return data.data;
  },
  getPortfolioPerformance: async () => {
    const { data } = await apiClient.get('/portfolio/performance');
    return data.data;
  },
};
