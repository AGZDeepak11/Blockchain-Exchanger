import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { CandlestickChart } from '../components/CandlestickChart';
import { GlassPanel } from '../components/GlassPrimitives';
import { useToast } from '../components/ToastProvider';
import { exchangeApi } from '../lib/exchange-api';
import {
  MAKER_FEE_RATE,
  MAX_LEVERAGE,
  MarginClosedTrade,
  MarginMode,
  MarginOrderType,
  MarginPendingOrder,
  MarginPosition,
  MarginSide,
  TAKER_FEE_RATE,
  calculateLiquidationPrice,
  calculateMarginRatio,
  calculateRoePercent,
  calculateUnrealizedPnl,
  fetchPublicFundingRate,
  previewMarginOrder,
  shouldTriggerExit,
} from '../lib/margin-engine';

const PERP_SYMBOLS = ['BTC/USDT', 'ETH/USDT', 'SOL/USDT', 'BNB/USDT', 'XRP/USDT'] as const;
const STORAGE_KEY = 'exchanger_sim_margin_v1';

interface MarginState {
  walletBalance: number;
  positions: MarginPosition[];
  pendingOrders: MarginPendingOrder[];
  closedTrades: MarginClosedTrade[];
}

const EMPTY_STATE: MarginState = {
  walletBalance: 0,
  positions: [],
  pendingOrders: [],
  closedTrades: [],
};

function loadMarginState(): MarginState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as Partial<MarginState>;
    return {
      walletBalance: Number.isFinite(parsed.walletBalance) ? Number(parsed.walletBalance) : 0,
      positions: Array.isArray(parsed.positions) ? parsed.positions : [],
      pendingOrders: Array.isArray(parsed.pendingOrders) ? parsed.pendingOrders : [],
      closedTrades: Array.isArray(parsed.closedTrades) ? parsed.closedTrades : [],
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function MarginTerminalPage() {
  const { pushToast } = useToast();
  const [symbol, setSymbol] = useState<string>('BTC/USDT');
  const [interval, setIntervalValue] = useState<string>('15m');
  const [side, setSide] = useState<MarginSide>('LONG');
  const [mode, setMode] = useState<MarginMode>('ISOLATED');
  const [orderType, setOrderType] = useState<MarginOrderType>('MARKET');
  const [leverage, setLeverage] = useState<number>(5);
  const [collateralInput, setCollateralInput] = useState<string>('');
  const [limitPriceInput, setLimitPriceInput] = useState<string>('');
  const [tpInput, setTpInput] = useState<string>('');
  const [slInput, setSlInput] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'positions' | 'orders' | 'history'>('positions');
  const [state, setState] = useState<MarginState>(loadMarginState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  const { data: tickers = [] } = useQuery({
    queryKey: ['tickers'],
    queryFn: exchangeApi.getTickers,
    refetchInterval: 5000,
  });

  const { data: candleSeries, isLoading: candlesLoading } = useQuery({
    queryKey: ['candles', symbol, interval],
    queryFn: () => exchangeApi.getCandles(symbol, interval),
    refetchInterval: 15000,
  });

  const { data: fundingData } = useQuery({
    queryKey: ['funding-rate', symbol],
    queryFn: () => fetchPublicFundingRate(symbol),
    refetchInterval: 30000,
  });

  const priceBySymbol = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of tickers) {
      const p = Number(t.lastPrice);
      if (Number.isFinite(p) && p > 0) map[t.symbol] = p;
    }
    return map;
  }, [tickers]);

  const activeTicker = tickers.find((t) => t.symbol === symbol);
  const markPrice = priceBySymbol[symbol] ?? 0;
  const changePct = Number(activeTicker?.priceChangePercent24h ?? 0);

  // Evaluate pending limit orders and TP/SL/Liquidation triggers on live price updates
  useEffect(() => {
    if (Object.keys(priceBySymbol).length === 0) return;

    setState((prev) => {
      let changed = false;
      let wallet = prev.walletBalance;
      const remainingPositions: MarginPosition[] = [];
      const newClosed: MarginClosedTrade[] = [];

      for (const pos of prev.positions) {
        const live = priceBySymbol[pos.symbol];
        if (!live) {
          remainingPositions.push(pos);
          continue;
        }
        const reason = shouldTriggerExit(pos, live, wallet + pos.collateral);
        if (reason) {
          changed = true;
          const pnl = calculateUnrealizedPnl(pos.side, pos.entryPrice, live, pos.quantity);
          const closeFee = live * pos.quantity * TAKER_FEE_RATE;
          const returned = reason === 'LIQUIDATED' ? 0 : Math.max(0, pos.collateral + pnl - closeFee);
          wallet += returned;
          newClosed.push({
            id: `cl-${Date.now()}-${pos.id}`,
            symbol: pos.symbol,
            side: pos.side,
            mode: pos.mode,
            leverage: pos.leverage,
            quantity: pos.quantity,
            entryPrice: pos.entryPrice,
            exitPrice: live,
            realizedPnl: reason === 'LIQUIDATED' ? -pos.collateral : pnl - closeFee - pos.openFee,
            fees: pos.openFee + closeFee,
            reason,
            closedAt: new Date().toISOString(),
          });
        } else {
          remainingPositions.push(pos);
        }
      }

      const remainingPending: MarginPendingOrder[] = [];
      const openedPositions: MarginPosition[] = [];
      for (const ord of prev.pendingOrders) {
        const live = priceBySymbol[ord.symbol];
        const filled =
          live &&
          ((ord.side === 'LONG' && live <= ord.limitPrice) ||
            (ord.side === 'SHORT' && live >= ord.limitPrice));
        if (filled) {
          changed = true;
          const openFee = ord.quantity * ord.limitPrice * MAKER_FEE_RATE;
          openedPositions.push({
            id: `pos-${Date.now()}-${ord.id}`,
            symbol: ord.symbol,
            side: ord.side,
            mode: ord.mode,
            leverage: ord.leverage,
            quantity: ord.quantity,
            entryPrice: ord.limitPrice,
            collateral: ord.collateral,
            openFee,
            takeProfit: ord.takeProfit,
            stopLoss: ord.stopLoss,
            openedAt: new Date().toISOString(),
          });
        } else {
          remainingPending.push(ord);
        }
      }

      if (!changed) return prev;
      return {
        walletBalance: Math.max(0, wallet),
        positions: [...openedPositions, ...remainingPositions],
        pendingOrders: remainingPending,
        closedTrades: [...newClosed, ...prev.closedTrades].slice(0, 100),
      };
    });
  }, [priceBySymbol]);

  const effectiveOrderPrice =
    orderType === 'LIMIT' ? Number(limitPriceInput) || 0 : markPrice;

  const preview = previewMarginOrder({
    side,
    mode,
    orderType,
    leverage,
    collateralInput: Number(collateralInput) || 0,
    price: effectiveOrderPrice,
    availableBalance: state.walletBalance,
  });

  const totalUnrealizedPnl = useMemo(
    () =>
      state.positions.reduce((acc, p) => {
        const mp = priceBySymbol[p.symbol] ?? p.entryPrice;
        return acc + calculateUnrealizedPnl(p.side, p.entryPrice, mp, p.quantity);
      }, 0),
    [state.positions, priceBySymbol],
  );

  const lockedMargin = useMemo(
    () =>
      state.positions.reduce((a, p) => a + p.collateral, 0) +
      state.pendingOrders.reduce((a, o) => a + o.collateral, 0),
    [state.positions, state.pendingOrders],
  );

  const totalEquity = state.walletBalance + lockedMargin + totalUnrealizedPnl;

  const handlePlaceOrder = () => {
    if (!preview.valid) {
      pushToast({ title: 'Order rejected', description: preview.error ?? 'Invalid order.', variant: 'error' });
      return;
    }

    const tp = tpInput.trim() ? Number(tpInput) : undefined;
    const sl = slInput.trim() ? Number(slInput) : undefined;
    if (tp !== undefined && (!Number.isFinite(tp) || tp <= 0)) {
      pushToast({ title: 'Invalid TP', description: 'Enter a valid positive Take-Profit price.', variant: 'error' });
      return;
    }
    if (sl !== undefined && (!Number.isFinite(sl) || sl <= 0)) {
      pushToast({ title: 'Invalid SL', description: 'Enter a valid positive Stop-Loss price.', variant: 'error' });
      return;
    }

    if (orderType === 'MARKET') {
      const pos: MarginPosition = {
        id: `pos-${Date.now()}`,
        symbol,
        side,
        mode,
        leverage,
        quantity: preview.quantity,
        entryPrice: markPrice,
        collateral: preview.initialMargin,
        openFee: preview.estimatedFee,
        takeProfit: tp,
        stopLoss: sl,
        openedAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        walletBalance: Math.max(0, prev.walletBalance - preview.totalRequired),
        positions: [pos, ...prev.positions],
      }));
      pushToast({
        title: `${side} ${symbol} Perp Opened`,
        description: `${leverage}x ${mode} · ${preview.quantity.toFixed(4)} @ $${markPrice.toLocaleString()}`,
        variant: 'success',
      });
    } else {
      const ord: MarginPendingOrder = {
        id: `ord-${Date.now()}`,
        symbol,
        side,
        mode,
        leverage,
        quantity: preview.quantity,
        limitPrice: effectiveOrderPrice,
        collateral: preview.initialMargin,
        takeProfit: tp,
        stopLoss: sl,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        walletBalance: Math.max(0, prev.walletBalance - preview.totalRequired),
        pendingOrders: [ord, ...prev.pendingOrders],
      }));
      pushToast({
        title: `Limit ${side} Placed`,
        description: `${symbol} @ $${effectiveOrderPrice.toLocaleString()} (${leverage}x)`,
        variant: 'success',
      });
    }

    setCollateralInput('');
    setTpInput('');
    setSlInput('');
  };

  const handleClosePosition = (pos: MarginPosition) => {
    const exitPrice = priceBySymbol[pos.symbol] ?? pos.entryPrice;
    const pnl = calculateUnrealizedPnl(pos.side, pos.entryPrice, exitPrice, pos.quantity);
    const closeFee = exitPrice * pos.quantity * TAKER_FEE_RATE;
    const returned = Math.max(0, pos.collateral + pnl - closeFee);

    setState((prev) => ({
      ...prev,
      walletBalance: prev.walletBalance + returned,
      positions: prev.positions.filter((p) => p.id !== pos.id),
      closedTrades: [
        {
          id: `cl-${Date.now()}`,
          symbol: pos.symbol,
          side: pos.side,
          mode: pos.mode,
          leverage: pos.leverage,
          quantity: pos.quantity,
          entryPrice: pos.entryPrice,
          exitPrice,
          realizedPnl: pnl - closeFee - pos.openFee,
          fees: pos.openFee + closeFee,
          reason: 'MANUAL_CLOSE' as const,
          closedAt: new Date().toISOString(),
        },
        ...prev.closedTrades,
      ].slice(0, 100),
    }));

    pushToast({
      title: `Closed ${pos.side} ${pos.symbol}`,
      description: `Realized PnL: ${pnl - closeFee - pos.openFee >= 0 ? '+' : ''}${(pnl - closeFee - pos.openFee).toFixed(2)} USDT`,
      variant: pnl >= 0 ? 'success' : 'info',
    });
  };

  const handleCancelOrder = (ord: MarginPendingOrder) => {
    const refund = ord.collateral + ord.quantity * ord.limitPrice * MAKER_FEE_RATE;
    setState((prev) => ({
      ...prev,
      walletBalance: prev.walletBalance + refund,
      pendingOrders: prev.pendingOrders.filter((o) => o.id !== ord.id),
    }));
    pushToast({ title: 'Order Cancelled', description: `Released ${refund.toFixed(2)} USDT margin.`, variant: 'info' });
  };

  const handleEnableSandbox = () => {
    setState((prev) => ({
      ...prev,
      walletBalance: prev.walletBalance + 10000,
    }));
    pushToast({
      title: 'Paper Margin Sandbox Loaded',
      description: '+10,000.00 simulated USDT added locally (no real value).',
      variant: 'info',
    });
  };

  const handleResetSandbox = () => {
    setState(EMPTY_STATE);
    pushToast({ title: 'Simulator Reset', description: 'All balances and positions reset to 0.00 USDT.', variant: 'info' });
  };

  return (
    <div className="space-y-4">
      {/* Honest Simulation Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2B3139] bg-[#161A1E] px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-[#848E9C]">
          <ShieldAlert className="h-4 w-4 shrink-0 text-[#F0B90B]" />
          <span>
            <strong className="font-mono text-[#EAECEF]">PERPETUALS &amp; MARGIN SIMULATOR</strong> — Real
            market mark prices &amp; funding rates. No real borrowing, lending, or custody.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleEnableSandbox}
            className="rounded-md border border-[#5E6673]/50 bg-[#2B3139] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#EAECEF] hover:border-[#EAECEF]"
          >
            + Load $10k Paper Margin
          </button>
          <button
            type="button"
            onClick={handleResetSandbox}
            className="inline-flex items-center gap-1 rounded-md border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1 font-mono text-[11px] text-[#848E9C] hover:text-[#EAECEF]"
          >
            <RefreshCw className="h-3 w-3" />
            Reset to $0
          </button>
        </div>
      </div>

      {/* Contract Ticker Bar (Bybit / Binance Futures Style) */}
      <GlassPanel className="flex flex-wrap items-center justify-between gap-4 px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-1">
            {PERP_SYMBOLS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSymbol(s);
                  setLimitPriceInput('');
                }}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
                  symbol === s
                    ? 'bg-[#2B3139] text-[#EAECEF]'
                    : 'text-[#5E6673] hover:text-[#EAECEF]'
                }`}
              >
                {s.replace('/', '')}
              </button>
            ))}
          </div>

          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-bold text-[#EAECEF]">
                {symbol.replace('/', '')} PERP
              </span>
              <span className="rounded border border-[#2B3139] bg-[#0B0E11] px-1.5 py-0.5 font-mono text-[10px] text-[#848E9C]">
                USDT-M
              </span>
            </div>
            <div className="font-mono text-[10px] text-[#5E6673]">Up to {MAX_LEVERAGE}x · Isolated / Cross</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-5 font-mono text-xs">
          <div>
            <div className="text-[10px] text-[#5E6673]">Mark Price</div>
            <div className={`font-semibold ${changePct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {markPrice > 0 ? `$${markPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}` : 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#5E6673]">24h Change</div>
            <div className={`font-semibold ${changePct >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {activeTicker ? `${changePct >= 0 ? '+' : ''}${changePct.toFixed(2)}%` : 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#5E6673]">Funding Rate (8h)</div>
            <div className="font-semibold text-[#EAECEF]">
              {fundingData ? `${(fundingData.rate * 100).toFixed(4)}%` : 'N/A'}
            </div>
          </div>
          <div>
            <div className="text-[10px] text-[#5E6673]">Sim Equity</div>
            <div className="font-semibold text-[#EAECEF]">${totalEquity.toFixed(2)}</div>
          </div>
          <div>
            <div className="text-[10px] text-[#5E6673]">Unrealized PnL</div>
            <div className={`font-semibold ${totalUnrealizedPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
              {totalUnrealizedPnl >= 0 ? '+' : ''}
              {totalUnrealizedPnl.toFixed(2)} USDT
            </div>
          </div>
        </div>
      </GlassPanel>

      {/* Main Grid: Chart + Order Ticket */}
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <CandlestickChart
            symbol={symbol}
            interval={interval}
            onIntervalChange={setIntervalValue}
            candles={candleSeries?.candles ?? []}
            isLoading={candlesLoading}
          />
        </div>

        {/* Bybit / Binance Futures Order Ticket */}
        <GlassPanel className="flex flex-col gap-3.5 p-4 xl:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="grid flex-1 grid-cols-2 gap-1 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-1">
              {(['ISOLATED', 'CROSS'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded py-1 font-mono text-[10px] font-semibold transition ${
                    mode === m ? 'bg-[#2B3139] text-[#EAECEF]' : 'text-[#5E6673] hover:text-[#EAECEF]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="rounded-lg border border-[#2B3139] bg-[#0B0E11] px-2.5 py-1.5 font-mono text-xs font-bold text-[#EAECEF]">
              {leverage}x
            </div>
          </div>

          {/* Leverage Slider */}
          <div className="space-y-1">
            <input
              type="range"
              min={1}
              max={MAX_LEVERAGE}
              step={1}
              value={leverage}
              onChange={(e) => setLeverage(Number(e.target.value))}
              className="w-full accent-[#EAECEF]"
              aria-label="Leverage"
            />
            <div className="flex justify-between font-mono text-[10px] text-[#5E6673]">
              {[1, 5, 10, 15, 20, 25].map((lev) => (
                <button
                  key={lev}
                  type="button"
                  onClick={() => setLeverage(lev)}
                  className={leverage === lev ? 'font-bold text-[#EAECEF]' : 'hover:text-[#EAECEF]'}
                >
                  {lev}x
                </button>
              ))}
            </div>
          </div>

          {/* Long / Short Switch */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setSide('LONG')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border font-mono text-xs font-bold transition ${
                side === 'LONG'
                  ? 'border-[#0ECB81]/60 bg-[#0ECB81]/15 text-[#0ECB81]'
                  : 'border-[#2B3139] bg-[#0B0E11] text-[#5E6673] hover:text-[#EAECEF]'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              Long / Buy
            </button>
            <button
              type="button"
              onClick={() => setSide('SHORT')}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border font-mono text-xs font-bold transition ${
                side === 'SHORT'
                  ? 'border-[#F6465D]/60 bg-[#F6465D]/15 text-[#F6465D]'
                  : 'border-[#2B3139] bg-[#0B0E11] text-[#5E6673] hover:text-[#EAECEF]'
              }`}
            >
              <TrendingDown className="h-3.5 w-3.5" />
              Short / Sell
            </button>
          </div>

          {/* Order Type */}
          <div className="flex gap-3 border-b border-[#2B3139] pb-2 font-mono text-xs">
            {(['MARKET', 'LIMIT'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setOrderType(t);
                  if (t === 'LIMIT' && !limitPriceInput && markPrice > 0) {
                    setLimitPriceInput(markPrice.toFixed(2));
                  }
                }}
                className={`font-semibold transition ${
                  orderType === t
                    ? 'text-[#EAECEF] underline underline-offset-8'
                    : 'text-[#5E6673] hover:text-[#EAECEF]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between font-mono text-[11px]">
            <span className="text-[#5E6673]">Available Margin</span>
            <span className="font-semibold text-[#EAECEF]">{state.walletBalance.toFixed(2)} USDT</span>
          </div>

          {orderType === 'LIMIT' && (
            <label className="space-y-1">
              <span className="font-mono text-[10px] uppercase text-[#5E6673]">Limit Price (USDT)</span>
              <input
                type="number"
                step="any"
                value={limitPriceInput}
                onChange={(e) => setLimitPriceInput(e.target.value)}
                placeholder={markPrice > 0 ? markPrice.toFixed(2) : '0.00'}
                className="glass-input h-9 w-full rounded-lg px-3 font-mono text-xs text-[#EAECEF]"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="font-mono text-[10px] uppercase text-[#5E6673]">Collateral Margin (USDT)</span>
            <input
              type="number"
              step="any"
              value={collateralInput}
              onChange={(e) => setCollateralInput(e.target.value)}
              placeholder="0.00"
              className="glass-input h-9 w-full rounded-lg px-3 font-mono text-xs text-[#EAECEF]"
            />
          </label>

          {/* % Quick Chips */}
          <div className="grid grid-cols-4 gap-1.5">
            {[25, 50, 75, 100].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  if (state.walletBalance <= 0) return;
                  const feeFactor = 1 + leverage * (orderType === 'MARKET' ? TAKER_FEE_RATE : MAKER_FEE_RATE);
                  const maxCol = state.walletBalance / feeFactor;
                  setCollateralInput(((maxCol * pct) / 100).toFixed(2));
                }}
                className="rounded border border-[#2B3139] bg-[#0B0E11] py-1 font-mono text-[10px] text-[#848E9C] hover:border-[#5E6673] hover:text-[#EAECEF]"
              >
                {pct}%
              </button>
            ))}
          </div>

          {/* Optional TP / SL */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="font-mono text-[10px] text-[#0ECB81]">Take Profit (opt)</span>
              <input
                type="number"
                step="any"
                value={tpInput}
                onChange={(e) => setTpInput(e.target.value)}
                placeholder="Price"
                className="glass-input h-8 w-full rounded-lg px-2.5 font-mono text-[11px] text-[#EAECEF]"
              />
            </label>
            <label className="space-y-1">
              <span className="font-mono text-[10px] text-[#F6465D]">Stop Loss (opt)</span>
              <input
                type="number"
                step="any"
                value={slInput}
                onChange={(e) => setSlInput(e.target.value)}
                placeholder="Price"
                className="glass-input h-8 w-full rounded-lg px-2.5 font-mono text-[11px] text-[#EAECEF]"
              />
            </label>
          </div>

          {/* Preview Breakdown */}
          <div className="space-y-1.5 rounded-lg border border-[#2B3139] bg-[#0B0E11] p-3 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-[#5E6673]">Position Size</span>
              <span className="text-[#EAECEF]">{preview.notional.toFixed(2)} USDT</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5E6673]">Est. Liquidation</span>
              <span className="text-[#F0B90B]">
                {preview.liquidationPrice > 0 ? `$${preview.liquidationPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : '--'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5E6673]">Est. Fee ({orderType === 'MARKET' ? '0.05%' : '0.02%'})</span>
              <span className="text-[#EAECEF]">{preview.estimatedFee.toFixed(2)} USDT</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#5E6673]">Maint. Margin</span>
              <span className="text-[#EAECEF]">{preview.maintenanceMargin.toFixed(2)} USDT</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handlePlaceOrder}
            disabled={state.walletBalance <= 0}
            className={`h-10 w-full rounded-lg font-mono text-xs font-bold transition disabled:cursor-not-allowed disabled:bg-[#2B3139] disabled:text-[#848E9C] ${
              side === 'LONG'
                ? 'bg-[#0ECB81] text-[#0B0E11] hover:bg-[#0ECB81]/90'
                : 'bg-[#F6465D] text-[#EAECEF] hover:bg-[#F6465D]/90'
            }`}
          >
            {state.walletBalance <= 0
              ? 'Load Paper Margin Above to Trade'
              : `Open ${side === 'LONG' ? 'Long' : 'Short'} ${symbol.split('/')[0]} (${leverage}x)`}
          </button>

          {!preview.valid && collateralInput && (
            <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#F6465D]">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span>{preview.error}</span>
            </div>
          )}
        </GlassPanel>
      </div>

      {/* Positions / Orders / History Panel */}
      <GlassPanel className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 border-b border-[#2B3139] px-4 py-2.5 font-mono text-xs">
          {[
            { id: 'positions', label: `Positions (${state.positions.length})` },
            { id: 'orders', label: `Open Limit Orders (${state.pendingOrders.length})` },
            { id: 'history', label: `Closed History (${state.closedTrades.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as typeof activeTab)}
              className={`py-1 font-semibold transition ${
                activeTab === tab.id
                  ? 'text-[#EAECEF] underline underline-offset-8'
                  : 'text-[#5E6673] hover:text-[#EAECEF]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          {activeTab === 'positions' && (
            state.positions.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-1 py-10 text-xs text-[#5E6673]">
                <Activity className="h-5 w-5" />
                <span>No open margin positions.</span>
              </div>
            ) : (
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#5E6673]">
                  <tr>
                    <th className="px-4 py-2.5">Contract</th>
                    <th className="px-4 py-2.5">Size</th>
                    <th className="px-4 py-2.5">Entry</th>
                    <th className="px-4 py-2.5">Mark</th>
                    <th className="px-4 py-2.5">Liq. Price</th>
                    <th className="px-4 py-2.5">Margin Ratio</th>
                    <th className="px-4 py-2.5">Unrealized PnL (ROE)</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70">
                  {state.positions.map((pos) => {
                    const mp = priceBySymbol[pos.symbol] ?? pos.entryPrice;
                    const pnl = calculateUnrealizedPnl(pos.side, pos.entryPrice, mp, pos.quantity);
                    const roe = calculateRoePercent(pnl, pos.collateral);
                    const liq = calculateLiquidationPrice(
                      pos.side,
                      pos.entryPrice,
                      pos.leverage,
                      pos.collateral,
                      pos.quantity,
                      pos.mode,
                      state.walletBalance + pos.collateral,
                    );
                    const ratio = calculateMarginRatio(pos.collateral, pnl, mp, pos.quantity);
                    return (
                      <tr key={pos.id} className="hover:bg-[#2B3139]/30">
                        <td className="whitespace-nowrap px-4 py-3">
                          <span className="font-bold text-[#EAECEF]">{pos.symbol}</span>
                          <span
                            className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              pos.side === 'LONG'
                                ? 'bg-[#0ECB81]/15 text-[#0ECB81]'
                                : 'bg-[#F6465D]/15 text-[#F6465D]'
                            }`}
                          >
                            {pos.side} {pos.leverage}x
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[#EAECEF]">{pos.quantity.toFixed(4)}</td>
                        <td className="px-4 py-3 text-[#848E9C]">${pos.entryPrice.toLocaleString()}</td>
                        <td className="px-4 py-3 text-[#EAECEF]">${mp.toLocaleString()}</td>
                        <td className="px-4 py-3 text-[#F0B90B]">${liq.toLocaleString(undefined, { maximumFractionDigits: 2 })}</td>
                        <td className="px-4 py-3 text-[#848E9C]">{ratio.toFixed(2)}%</td>
                        <td className={`px-4 py-3 font-semibold ${pnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                          {pnl >= 0 ? '+' : ''}
                          {pnl.toFixed(2)} ({roe >= 0 ? '+' : ''}
                          {roe.toFixed(1)}%)
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleClosePosition(pos)}
                            className="rounded border border-[#5E6673]/50 bg-[#2B3139] px-2.5 py-1 text-[10px] font-semibold text-[#EAECEF] hover:border-[#EAECEF]"
                          >
                            Close Market
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          )}

          {activeTab === 'orders' && (
            state.pendingOrders.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#5E6673]">No open limit orders.</div>
            ) : (
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#5E6673]">
                  <tr>
                    <th className="px-4 py-2.5">Contract</th>
                    <th className="px-4 py-2.5">Side</th>
                    <th className="px-4 py-2.5">Limit Price</th>
                    <th className="px-4 py-2.5">Qty</th>
                    <th className="px-4 py-2.5">Collateral</th>
                    <th className="px-4 py-2.5 text-right">Cancel</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70">
                  {state.pendingOrders.map((ord) => (
                    <tr key={ord.id}>
                      <td className="px-4 py-3 font-bold text-[#EAECEF]">{ord.symbol}</td>
                      <td className={`px-4 py-3 ${ord.side === 'LONG' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {ord.side} {ord.leverage}x
                      </td>
                      <td className="px-4 py-3 text-[#EAECEF]">${ord.limitPrice.toLocaleString()}</td>
                      <td className="px-4 py-3 text-[#848E9C]">{ord.quantity.toFixed(4)}</td>
                      <td className="px-4 py-3 text-[#EAECEF]">{ord.collateral.toFixed(2)} USDT</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(ord)}
                          className="inline-flex items-center gap-1 rounded border border-[#2B3139] px-2 py-1 text-[10px] text-[#848E9C] hover:border-[#F6465D] hover:text-[#F6465D]"
                        >
                          <X className="h-3 w-3" /> Cancel
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}

          {activeTab === 'history' && (
            state.closedTrades.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#5E6673]">No closed margin trades yet.</div>
            ) : (
              <table className="w-full text-left font-mono text-xs">
                <thead className="border-b border-[#2B3139] bg-[#0B0E11] text-[10px] uppercase text-[#5E6673]">
                  <tr>
                    <th className="px-4 py-2.5">Contract</th>
                    <th className="px-4 py-2.5">Side</th>
                    <th className="px-4 py-2.5">Entry / Exit</th>
                    <th className="px-4 py-2.5">Realized PnL</th>
                    <th className="px-4 py-2.5">Reason</th>
                    <th className="px-4 py-2.5 text-right">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2B3139]/70">
                  {state.closedTrades.map((tr) => (
                    <tr key={tr.id}>
                      <td className="px-4 py-3 font-bold text-[#EAECEF]">{tr.symbol}</td>
                      <td className={`px-4 py-3 ${tr.side === 'LONG' ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {tr.side} {tr.leverage}x
                      </td>
                      <td className="px-4 py-3 text-[#848E9C]">
                        ${tr.entryPrice.toLocaleString()} → ${tr.exitPrice.toLocaleString()}
                      </td>
                      <td className={`px-4 py-3 font-semibold ${tr.realizedPnl >= 0 ? 'text-[#0ECB81]' : 'text-[#F6465D]'}`}>
                        {tr.realizedPnl >= 0 ? '+' : ''}
                        {tr.realizedPnl.toFixed(2)} USDT
                      </td>
                      <td className="px-4 py-3 text-[#848E9C]">{tr.reason}</td>
                      <td className="px-4 py-3 text-right text-[#5E6673]">
                        {new Date(tr.closedAt).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )
          )}
        </div>
      </GlassPanel>
    </div>
  );
}
