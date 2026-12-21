import { useCallback, useEffect, useState } from 'react';
import { useSocket } from '../context/SocketContext.jsx';
import { marketService } from '../services/marketService.js';

export function useMarketData(selectedSymbol = 'BTC/USDT') {
  const { socket } = useSocket();
  const [markets, setMarkets] = useState([]);
  const [providerStatus, setProviderStatus] = useState(null);
  const [orderBook, setOrderBook] = useState(null);
  const [recentTrades, setRecentTrades] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadAll = useCallback(async () => {
    try {
      const [mktRes, detailRes] = await Promise.all([
        marketService.getMarkets(),
        marketService.getMarketDetail(selectedSymbol),
      ]);
      setMarkets(mktRes.markets || []);
      setProviderStatus(mktRes.providerStatus || null);
      setOrderBook(detailRes.internalOrderBook || null);
      setRecentTrades(detailRes.recentInternalTrades || []);
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [selectedSymbol]);

  useEffect(() => {
    setOrderBook(null);
    setRecentTrades([]);
    setLoading(true);
    void loadAll();
    const timer = setInterval(() => {
      void loadAll();
    }, 15000);
    return () => clearInterval(timer);
  }, [loadAll]);

  useEffect(() => {
    if (!socket) return;
    const subscribe = () => socket.emit('market:subscribe', selectedSymbol);
    subscribe();

    const onMarketUpdate = (list) => {
      if (Array.isArray(list) && list.length > 0) {
        setMarkets(list);
      }
    };
    const onTickerUpdate = (ticker) => {
      setMarkets((prev) =>
        prev.map((item) => (item.symbol === ticker.symbol ? ticker : item)),
      );
    };
    const onOrderBookUpdate = (book) => {
      if (book?.tradingPair === selectedSymbol.toUpperCase()) {
        setOrderBook(book);
      }
    };
    const onTradeExecuted = (trade) => {
      if (trade?.tradingPair === selectedSymbol.toUpperCase()) {
        setRecentTrades((prev) => {
          if (prev.some((item) => item.id === trade.id)) return prev;
          return [trade, ...prev].slice(0, 30);
        });
      }
    };

    socket.on('connect', subscribe);
    socket.on('market:update', onMarketUpdate);
    socket.on('ticker:update', onTickerUpdate);
    socket.on('orderbook:update', onOrderBookUpdate);
    socket.on('trade:executed', onTradeExecuted);

    return () => {
      socket.emit('market:unsubscribe', selectedSymbol);
      socket.off('connect', subscribe);
      socket.off('market:update', onMarketUpdate);
      socket.off('ticker:update', onTickerUpdate);
      socket.off('orderbook:update', onOrderBookUpdate);
      socket.off('trade:executed', onTradeExecuted);
    };
  }, [socket, selectedSymbol]);

  return {
    markets,
    providerStatus,
    orderBook,
    recentTrades,
    loading,
    error,
    refresh: loadAll,
  };
}
