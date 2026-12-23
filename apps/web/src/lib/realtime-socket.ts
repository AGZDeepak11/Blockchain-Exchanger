import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  MarketTickerDto,
  NotificationDto,
  OrderDto,
  OrderStatus,
  PublicTradeDto,
} from '@visionx/shared';
import { io, Socket } from 'socket.io-client';
import { useToast } from '../components/ToastProvider';
import { getWsBaseUrl, loadStoredTokens } from './exchange-api';

export function applyTickerUpdateInPlace(
  prev: MarketTickerDto[] | undefined,
  incoming: MarketTickerDto | undefined,
): MarketTickerDto[] | undefined {
  if (!incoming || !incoming.symbol) return prev;
  if (!prev || prev.length === 0) return [incoming];
  const idx = prev.findIndex((item) => item.symbol === incoming.symbol);
  if (idx === -1) {
    return [...prev, incoming];
  }
  const current = prev[idx];
  // Never let a backend SYNTHETIC tick overwrite an active live external feed within 15s
  if (
    incoming.isSynthetic &&
    current &&
    !current.isSynthetic &&
    Date.now() - Date.parse(current.updatedAt) < 15000
  ) {
    return prev;
  }
  const next = [...prev];
  next[idx] = incoming;
  return next;
}

export function applyPublicTradeInPlace(
  prev: PublicTradeDto[] | undefined,
  incoming: PublicTradeDto | undefined,
  maxItems = 50,
): PublicTradeDto[] | undefined {
  if (!incoming || !incoming.id) return prev;
  if (!prev || prev.length === 0) return [incoming];
  if (prev.some((t) => t.id === incoming.id)) return prev;
  return [incoming, ...prev].slice(0, maxItems);
}

export function useExchangeSocket(activeSymbol: string | null, isAuthenticated: boolean) {
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const [connected, setConnected] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const activeSymbolRef = useRef<string | null>(activeSymbol);
  const subscribedSymbolRef = useRef<string | null>(null);
  const pushToastRef = useRef(pushToast);

  pushToastRef.current = pushToast;
  activeSymbolRef.current = activeSymbol;

  useEffect(() => {
    const wsBase = getWsBaseUrl();
    if (!wsBase) {
      // Static hosting (GitHub Pages) has no WebSocket backend; avoid console retry spam
      setConnected(false);
      return;
    }

    const tokens = loadStoredTokens();
    const socket: Socket = io(`${wsBase}/ws`, {
      transports: ['websocket', 'polling'],
      auth: tokens?.accessToken ? { token: tokens.accessToken } : undefined,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      const currentSym = activeSymbolRef.current;
      if (currentSym) {
        socket.emit('subscribe:pair', { symbol: currentSym });
        subscribedSymbolRef.current = currentSym;
      }
    });

    socket.on('disconnect', () => {
      setConnected(false);
      subscribedSymbolRef.current = null;
    });

    socket.on('market:ticker', (evt: { symbol?: string; data?: MarketTickerDto }) => {
      if (evt?.data) {
        queryClient.setQueryData<MarketTickerDto[]>(['tickers'], (prev) =>
          applyTickerUpdateInPlace(prev, evt.data),
        );
      }
    });

    socket.on('market:orderbook', (evt: { symbol?: string; data?: unknown }) => {
      if (evt?.symbol && evt.data) {
        queryClient.setQueryData(['orderbook', evt.symbol], evt.data);
      }
    });

    socket.on('market:trade', (evt: { symbol?: string; data?: PublicTradeDto }) => {
      if (evt?.symbol && evt.data) {
        queryClient.setQueryData<PublicTradeDto[]>(['public-trades', evt.symbol], (prev) =>
          applyPublicTradeInPlace(prev, evt.data),
        );
      } else if (evt?.symbol) {
        void queryClient.invalidateQueries({ queryKey: ['public-trades', evt.symbol] });
      }
    });

    socket.on('user:order', (evt: { data?: OrderDto }) => {
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['my-trades'] });

      const order = evt?.data;
      if (!order) return;

      if (order.status === OrderStatus.FILLED) {
        pushToastRef.current({
          variant: 'success',
          title: `WS Execution · ${order.symbol}`,
          description: `${order.side} ${order.filledQuantity} filled (${order.type})`,
        });
      } else if (order.status === OrderStatus.PARTIALLY_FILLED) {
        pushToastRef.current({
          variant: 'info',
          title: `Partial Fill · ${order.symbol}`,
          description: `${order.side} ${order.filledQuantity} / ${order.quantity} filled`,
        });
      } else if (order.status === OrderStatus.REJECTED) {
        pushToastRef.current({
          variant: 'error',
          title: `Order Rejected · ${order.symbol}`,
          description: order.rejectReason ?? `${order.side} ${order.quantity}`,
        });
      }
    });

    socket.on('user:balance', (evt: { data?: unknown }) => {
      if (evt?.data) {
        queryClient.setQueryData(['wallets'], evt.data);
      }
      void queryClient.invalidateQueries({ queryKey: ['portfolio'] });
      void queryClient.invalidateQueries({ queryKey: ['hot-wallet'] });
      void queryClient.invalidateQueries({ queryKey: ['ledger'] });
    });

    socket.on('user:notification', (evt: { data?: NotificationDto }) => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      const notif = evt?.data;
      if (notif?.title) {
        pushToastRef.current({
          variant: 'info',
          title: notif.title,
          description: notif.message,
        });
      }
    });

    return () => {
      const prevSub = subscribedSymbolRef.current;
      if (prevSub) {
        socket.emit('unsubscribe:pair', { symbol: prevSub });
        subscribedSymbolRef.current = null;
      }
      socket.disconnect();
      socketRef.current = null;
      setConnected(false);
    };
  }, [isAuthenticated, queryClient]);

  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) return;

    const prevSub = subscribedSymbolRef.current;
    if (prevSub && prevSub !== activeSymbol) {
      socket.emit('unsubscribe:pair', { symbol: prevSub });
      subscribedSymbolRef.current = null;
    }

    if (activeSymbol && subscribedSymbolRef.current !== activeSymbol) {
      socket.emit('subscribe:pair', { symbol: activeSymbol });
      subscribedSymbolRef.current = activeSymbol;
    }
  }, [activeSymbol]);

  return { connected };
}
