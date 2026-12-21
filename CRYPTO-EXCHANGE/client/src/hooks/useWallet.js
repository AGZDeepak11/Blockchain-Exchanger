import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { walletService } from '../services/walletService.js';

export function useWallet() {
  const { isAuthenticated } = useAuth();
  const { socket } = useSocket();
  const [wallets, setWallets] = useState([]);
  const [portfolio, setPortfolio] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const refreshWallet = useCallback(async () => {
    if (!isAuthenticated) {
      setWallets([]);
      setPortfolio(null);
      return;
    }
    setLoading(true);
    try {
      const [wRes, pRes] = await Promise.all([
        walletService.getWalletOverview(),
        walletService.getPortfolio(),
      ]);
      setWallets(wRes.wallets || []);
      setPortfolio(pRes || null);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void refreshWallet();
  }, [refreshWallet]);

  useEffect(() => {
    if (!socket || !isAuthenticated) return;
    const onWalletUpdate = (nextWallets) => {
      if (Array.isArray(nextWallets)) {
        setWallets(nextWallets);
      }
      void refreshWallet();
    };
    socket.on('wallet:updated', onWalletUpdate);
    return () => {
      socket.off('wallet:updated', onWalletUpdate);
    };
  }, [socket, isAuthenticated, refreshWallet]);

  return { wallets, portfolio, loading, error, refreshWallet };
}
