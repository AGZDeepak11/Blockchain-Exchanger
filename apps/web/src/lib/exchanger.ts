import {
  ConversionReceiptDto,
  ExecuteExchangeInput,
  ExchangerAssetDto,
  ExchangerHistoryItemDto,
  ExchangerNetworkDto,
  ExchangerQuoteDto,
  MarketTickerDto,
  OrderBookLevelDto,
  OrderBookSnapshotDto,
  OrderSide,
  TradingPairDto,
  quantizeDown,
} from '@visionx/shared';
import { apiRequest, formatPriceWithPrecision } from './exchange-api';

export interface MarketExecutionEstimate {
  ok: boolean;
  reason?: string;
  fillableQty: number;
  requestedQty: number;
  isPartialDepth: boolean;
  bestLevelPrice: number | null;
  avgFillPrice: number | null;
  estimatedNotional: number;
  priceImpactPct: number;
}

export type CoinNetworkOption = ExchangerNetworkDto;
export type ExchangerAssetMeta = ExchangerAssetDto;
export type ConversionQuoteResult = ExchangerQuoteDto;

export interface ExchangerCrossRouteItem {
  from: string;
  to: string;
  rate: string;
  label: string;
  networksHint: string;
}

export const EXCHANGER_SLIPPAGE_OPTIONS = [0.5, 1.0, 2.0] as const;

export const EXCHANGER_CHAIN_FILTERS = [
  'ALL',
  'Ethereum / L2',
  'Bitcoin',
  'Solana',
  'Multi-Chain',
] as const;

export const EXCHANGER_ASSETS: ExchangerAssetMeta[] = [
  {
    symbol: 'USDT',
    name: 'Tether USD',
    networks: [
      {
        id: 'ERC20',
        label: 'Ethereum (ERC-20)',
        shortName: 'ERC-20',
        chainFamily: 'Ethereum / L2',
        confirmTime: '~15s',
      },
      {
        id: 'TRC20',
        label: 'Tron (TRC-20)',
        shortName: 'TRC-20',
        chainFamily: 'Multi-Chain',
        confirmTime: '~3s',
      },
      {
        id: 'SOL',
        label: 'Solana (SPL)',
        shortName: 'SPL',
        chainFamily: 'Solana',
        confirmTime: '~1s',
      },
      {
        id: 'BEP20',
        label: 'BNB Smart Chain (BEP-20)',
        shortName: 'BEP-20',
        chainFamily: 'Multi-Chain',
        confirmTime: '~3s',
      },
    ],
  },
  {
    symbol: 'BTC',
    name: 'Bitcoin',
    networks: [
      {
        id: 'BTC-SEGWIT',
        label: 'Bitcoin Native SegWit',
        shortName: 'SegWit',
        chainFamily: 'Bitcoin',
        confirmTime: '~10m (sim)',
      },
      {
        id: 'BTC-LIGHTNING',
        label: 'Lightning Network',
        shortName: 'Lightning',
        chainFamily: 'Bitcoin',
        confirmTime: 'Instant',
      },
    ],
  },
  {
    symbol: 'ETH',
    name: 'Ethereum',
    networks: [
      {
        id: 'ERC20',
        label: 'Ethereum Mainnet',
        shortName: 'ERC-20',
        chainFamily: 'Ethereum / L2',
        confirmTime: '~15s',
      },
      {
        id: 'ARBITRUM',
        label: 'Arbitrum One',
        shortName: 'Arbitrum',
        chainFamily: 'Ethereum / L2',
        confirmTime: '~2s',
      },
      {
        id: 'BASE',
        label: 'Base Mainnet',
        shortName: 'Base',
        chainFamily: 'Ethereum / L2',
        confirmTime: '~2s',
      },
    ],
  },
  {
    symbol: 'SOL',
    name: 'Solana',
    networks: [
      {
        id: 'SOL-MAINNET',
        label: 'Solana Mainnet-Beta',
        shortName: 'SPL',
        chainFamily: 'Solana',
        confirmTime: '~400ms',
      },
    ],
  },
];

function walkLevelsByQty(levels: OrderBookLevelDto[], qty: number) {
  let rem = qty;
  let filled = 0;
  let quoteTotal = 0;
  for (const level of levels) {
    if (rem <= 0) break;
    const p = Number(level.price);
    const q = Number(level.quantity);
    if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(q) || q <= 0) continue;
    const take = Math.min(q, rem);
    filled += take;
    quoteTotal += take * p;
    rem -= take;
  }
  return { filled, quoteTotal };
}

/**
 * Estimates VWAP fill price and order book depth impact for a Spot MARKET order.
 */
export function estimateMarketOrderExecution(params: {
  side: OrderSide;
  quantity: string | number;
  book?: OrderBookSnapshotDto;
}): MarketExecutionEstimate {
  const reqQty = typeof params.quantity === 'number' ? params.quantity : Number(params.quantity);
  if (!Number.isFinite(reqQty) || reqQty <= 0) {
    return {
      ok: false,
      reason: 'Enter quantity to preview execution',
      fillableQty: 0,
      requestedQty: 0,
      isPartialDepth: false,
      bestLevelPrice: null,
      avgFillPrice: null,
      estimatedNotional: 0,
      priceImpactPct: 0,
    };
  }

  const levels =
    params.side === OrderSide.BUY ? (params.book?.asks ?? []) : (params.book?.bids ?? []);
  if (levels.length === 0) {
    return {
      ok: false,
      reason: 'No resting opposite-side book liquidity',
      fillableQty: 0,
      requestedQty: reqQty,
      isPartialDepth: true,
      bestLevelPrice: null,
      avgFillPrice: null,
      estimatedNotional: 0,
      priceImpactPct: 0,
    };
  }

  const bestPrice = Number(levels[0].price);
  const walk = walkLevelsByQty(levels, reqQty);
  if (walk.filled <= 0) {
    return {
      ok: false,
      reason: 'No executable liquidity on book',
      fillableQty: 0,
      requestedQty: reqQty,
      isPartialDepth: true,
      bestLevelPrice: bestPrice,
      avgFillPrice: null,
      estimatedNotional: 0,
      priceImpactPct: 0,
    };
  }

  const avgFillPrice = walk.quoteTotal / walk.filled;
  const priceImpactPct =
    bestPrice > 0 ? Math.abs((avgFillPrice - bestPrice) / bestPrice) * 100 : 0;

  return {
    ok: true,
    fillableQty: walk.filled,
    requestedQty: reqQty,
    isPartialDepth: walk.filled + 1e-10 < reqQty,
    bestLevelPrice: bestPrice,
    avgFillPrice,
    estimatedNotional: walk.quoteTotal,
    priceImpactPct,
  };
}

function walkAskLevelsByQuote(asks: OrderBookLevelDto[], quoteBudget: number, stepSize: string) {
  let remQuote = quoteBudget;
  let rawBase = 0;
  let usedQuote = 0;
  for (const level of asks) {
    if (remQuote <= 0) break;
    const p = Number(level.price);
    const q = Number(level.quantity);
    if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(q) || q <= 0) continue;
    const maxQuote = p * q;
    if (maxQuote <= remQuote) {
      rawBase += q;
      usedQuote += maxQuote;
      remQuote -= maxQuote;
    } else {
      rawBase += remQuote / p;
      usedQuote += remQuote;
      remQuote = 0;
      break;
    }
  }
  const quantized = Number(quantizeDown(rawBase.toFixed(12), stepSize));
  const fillableQty = Number.isFinite(quantized) && quantized > 0 ? quantized : 0;
  return { fillableQty, usedQuote };
}

export function getDefaultNetworkForAsset(symbol: string): CoinNetworkOption {
  const asset = EXCHANGER_ASSETS.find((a) => a.symbol === symbol.toUpperCase());
  return (
    asset?.networks[0] ?? {
      id: 'LEDGER',
      label: 'Exchanger Ledger',
      shortName: 'Ledger',
      chainFamily: 'Multi-Chain',
      confirmTime: 'Instant',
    }
  );
}

export function findExchangerNetwork(symbol: string, networkId?: string): CoinNetworkOption {
  const asset = EXCHANGER_ASSETS.find((a) => a.symbol === symbol.trim().toUpperCase());
  if (!asset) return getDefaultNetworkForAsset(symbol);
  if (!networkId) return asset.networks[0] ?? getDefaultNetworkForAsset(symbol);
  const needle = networkId.trim().toUpperCase();
  return (
    asset.networks.find(
      (n) => n.id.toUpperCase() === needle || n.shortName.toUpperCase() === needle,
    ) ??
    asset.networks[0] ??
    getDefaultNetworkForAsset(symbol)
  );
}

export function filterExchangerAssets(
  query: string,
  chainFilter = 'ALL',
): ExchangerAssetMeta[] {
  const q = query.trim().toLowerCase();

  return EXCHANGER_ASSETS.map((asset) => {
    const assetMatch =
      q === '' ||
      asset.symbol.toLowerCase().includes(q) ||
      asset.name.toLowerCase().includes(q);

    const matchingNetworks = asset.networks.filter((net) => {
      const chainOk = chainFilter === 'ALL' || net.chainFamily === chainFilter;
      if (!chainOk) return false;
      if (assetMatch) return true;
      return (
        net.id.toLowerCase().includes(q) ||
        net.label.toLowerCase().includes(q) ||
        net.shortName.toLowerCase().includes(q) ||
        net.chainFamily.toLowerCase().includes(q)
      );
    });

    if (matchingNetworks.length === 0) return null;
    return {
      ...asset,
      networks: matchingNetworks,
    };
  }).filter((item): item is ExchangerAssetMeta => item !== null);
}

/**
 * Computes an instant asset conversion preview (direct or 2-leg via USDT)
 * using live Exchanger order books (or falling back to live reference tickers).
 */
export function computeConversionQuote(params: {
  fromAsset: string;
  toAsset: string;
  amount: string | number;
  slippagePct: number;
  pairs: TradingPairDto[];
  booksBySymbol: Record<string, OrderBookSnapshotDto | undefined>;
  tickers: MarketTickerDto[];
  takerFeeRate?: number;
}): ConversionQuoteResult {
  const fromAsset = params.fromAsset.toUpperCase();
  const toAsset = params.toAsset.toUpperCase();
  const amt = typeof params.amount === 'number' ? params.amount : Number(params.amount);

  if (fromAsset === toAsset) {
    return {
      ok: false,
      error: 'Choose two different assets to convert',
      fromAsset,
      toAsset,
      fromAmount: 0,
      estimatedReceive: 0,
      minReceive: 0,
      effectiveRate: 0,
      inverseRate: 0,
      routePath: [fromAsset],
      priceImpactPct: 0,
      feeDisplay: '—',
      isCrossPair: false,
    };
  }

  if (!Number.isFinite(amt) || amt <= 0) {
    return {
      ok: false,
      error: 'Enter an amount to preview quote',
      fromAsset,
      toAsset,
      fromAmount: 0,
      estimatedReceive: 0,
      minReceive: 0,
      effectiveRate: 0,
      inverseRate: 0,
      routePath:
        fromAsset === 'USDT' || toAsset === 'USDT'
          ? [fromAsset, toAsset]
          : [fromAsset, 'USDT', toAsset],
      priceImpactPct: 0,
      feeDisplay: '—',
      isCrossPair: fromAsset !== 'USDT' && toAsset !== 'USDT',
    };
  }

  const getTickerPrice = (sym: string): number => {
    const t = params.tickers.find((x) => x.symbol === sym);
    const n = Number(t?.lastPrice ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  const getPair = (sym: string) => params.pairs.find((p) => p.symbol === sym);
  const feeRateFallback = params.takerFeeRate ?? 0.0015;
  const slipFactor = Math.max(0, 1 - params.slippagePct / 100);

  if (fromAsset === 'USDT') {
    const sym = `${toAsset}/USDT`;
    const pair = getPair(sym);
    const feeRate = Number(pair?.takerFeeRate ?? feeRateFallback);
    const stepSize = pair?.stepSize ?? '0.00001';
    const minOrderQty = Number(pair?.minOrderQty ?? 0.00001);
    const book = params.booksBySymbol[sym];

    let grossBase = 0;
    let impactPct = 0;
    if (book && book.asks.length > 0) {
      const walk = walkAskLevelsByQuote(book.asks, amt, stepSize);
      if (walk.usedQuote + 0.01 < amt) {
        return {
          ok: false,
          error: `Insufficient ${sym} ask liquidity (max fillable: $${walk.usedQuote.toFixed(2)} USDT)`,
          fromAsset,
          toAsset,
          fromAmount: amt,
          estimatedReceive: 0,
          minReceive: 0,
          effectiveRate: 0,
          inverseRate: 0,
          routePath: [fromAsset, toAsset],
          priceImpactPct: 0,
          feeDisplay: '—',
          isCrossPair: false,
        };
      }
      grossBase = walk.fillableQty;
      const bestAsk = Number(book.asks[0].price);
      const avg = grossBase > 0 ? walk.usedQuote / grossBase : bestAsk;
      impactPct = bestAsk > 0 ? Math.abs((avg - bestAsk) / bestAsk) * 100 : 0;
    } else {
      const px = getTickerPrice(sym);
      if (px > 0) {
        grossBase = Number(quantizeDown((amt / px).toFixed(12), stepSize));
      }
    }

    if (grossBase <= 0 || grossBase < minOrderQty) {
      return {
        ok: false,
        error: `Amount below ${sym} minimum (${minOrderQty} ${toAsset}) or asks empty`,
        fromAsset,
        toAsset,
        fromAmount: amt,
        estimatedReceive: 0,
        minReceive: 0,
        effectiveRate: 0,
        inverseRate: 0,
        routePath: [fromAsset, toAsset],
        priceImpactPct: impactPct,
        feeDisplay: '—',
        isCrossPair: false,
      };
    }

    const feeBase = grossBase * feeRate;
    const netReceive = Math.max(0, grossBase - feeBase);
    const effectiveRate = netReceive / amt;
    return {
      ok: true,
      fromAsset,
      toAsset,
      fromAmount: amt,
      estimatedReceive: netReceive,
      minReceive: netReceive * slipFactor,
      effectiveRate,
      inverseRate: effectiveRate > 0 ? 1 / effectiveRate : 0,
      routePath: [fromAsset, toAsset],
      priceImpactPct: impactPct,
      feeDisplay: `${feeBase.toFixed(6)} ${toAsset} (${(feeRate * 100).toFixed(2)}%)`,
      isCrossPair: false,
    };
  }

  if (toAsset === 'USDT') {
    const sym = `${fromAsset}/USDT`;
    const pair = getPair(sym);
    const feeRate = Number(pair?.takerFeeRate ?? feeRateFallback);
    const stepSize = pair?.stepSize ?? '0.00001';
    const minOrderQty = Number(pair?.minOrderQty ?? 0.00001);
    const sellQty = Number(quantizeDown(amt.toFixed(12), stepSize));
    const book = params.booksBySymbol[sym];

    let grossQuote = 0;
    let impactPct = 0;
    if (book && book.bids.length > 0 && sellQty > 0) {
      const walk = walkLevelsByQty(book.bids, sellQty);
      if (walk.filled + 1e-10 < sellQty) {
        return {
          ok: false,
          error: `Insufficient ${sym} bid liquidity (max fillable: ${walk.filled.toFixed(4)} ${fromAsset})`,
          fromAsset,
          toAsset,
          fromAmount: sellQty,
          estimatedReceive: 0,
          minReceive: 0,
          effectiveRate: 0,
          inverseRate: 0,
          routePath: [fromAsset, toAsset],
          priceImpactPct: 0,
          feeDisplay: '—',
          isCrossPair: false,
        };
      }
      grossQuote = walk.quoteTotal;
      const bestBid = Number(book.bids[0].price);
      const avg = walk.filled > 0 ? walk.quoteTotal / walk.filled : bestBid;
      impactPct = bestBid > 0 ? Math.abs((avg - bestBid) / bestBid) * 100 : 0;
    } else {
      const px = getTickerPrice(sym);
      if (px > 0 && sellQty > 0) grossQuote = sellQty * px;
    }

    if (sellQty < minOrderQty || grossQuote <= 0) {
      return {
        ok: false,
        error: `Amount below ${sym} minimum (${minOrderQty} ${fromAsset}) or bids empty`,
        fromAsset,
        toAsset,
        fromAmount: amt,
        estimatedReceive: 0,
        minReceive: 0,
        effectiveRate: 0,
        inverseRate: 0,
        routePath: [fromAsset, toAsset],
        priceImpactPct: impactPct,
        feeDisplay: '—',
        isCrossPair: false,
      };
    }

    const feeUsdt = grossQuote * feeRate;
    const netReceive = Math.max(0, grossQuote - feeUsdt);
    const effectiveRate = netReceive / sellQty;
    return {
      ok: true,
      fromAsset,
      toAsset,
      fromAmount: sellQty,
      estimatedReceive: netReceive,
      minReceive: netReceive * slipFactor,
      effectiveRate,
      inverseRate: effectiveRate > 0 ? 1 / effectiveRate : 0,
      routePath: [fromAsset, toAsset],
      priceImpactPct: impactPct,
      feeDisplay: `$${feeUsdt.toFixed(2)} USDT (${(feeRate * 100).toFixed(2)}%)`,
      isCrossPair: false,
    };
  }

  // 2-leg cross-asset route: FROM -> USDT -> TO
  const sym1 = `${fromAsset}/USDT`;
  const sym2 = `${toAsset}/USDT`;
  const pair1 = getPair(sym1);
  const pair2 = getPair(sym2);
  const feeRate1 = Number(pair1?.takerFeeRate ?? feeRateFallback);
  const feeRate2 = Number(pair2?.takerFeeRate ?? feeRateFallback);
  const sellQty = Number(quantizeDown(amt.toFixed(12), pair1?.stepSize ?? '0.00001'));
  const minQty1 = Number(pair1?.minOrderQty ?? 0.00001);
  const minQty2 = Number(pair2?.minOrderQty ?? 0.00001);

  const book1 = params.booksBySymbol[sym1];
  const book2 = params.booksBySymbol[sym2];

  let grossUsdt = 0;
  let impact1 = 0;
  if (book1 && book1.bids.length > 0 && sellQty > 0) {
    const w1 = walkLevelsByQty(book1.bids, sellQty);
    grossUsdt = w1.quoteTotal;
    const bestBid = Number(book1.bids[0].price);
    const avg = w1.filled > 0 ? w1.quoteTotal / w1.filled : bestBid;
    impact1 = bestBid > 0 ? Math.abs((avg - bestBid) / bestBid) * 100 : 0;
  } else {
    const px1 = getTickerPrice(sym1);
    if (px1 > 0 && sellQty > 0) grossUsdt = sellQty * px1;
  }

  const fee1Usdt = grossUsdt * feeRate1;
  const netUsdt = Math.max(0, grossUsdt - fee1Usdt);

  let grossTo = 0;
  let impact2 = 0;
  if (book2 && book2.asks.length > 0 && netUsdt > 0) {
    const w2 = walkAskLevelsByQuote(book2.asks, netUsdt, pair2?.stepSize ?? '0.00001');
    grossTo = w2.fillableQty;
    const bestAsk = Number(book2.asks[0].price);
    const avg = grossTo > 0 ? w2.usedQuote / grossTo : bestAsk;
    impact2 = bestAsk > 0 ? Math.abs((avg - bestAsk) / bestAsk) * 100 : 0;
  } else {
    const px2 = getTickerPrice(sym2);
    if (px2 > 0 && netUsdt > 0) {
      grossTo = Number(quantizeDown((netUsdt / px2).toFixed(12), pair2?.stepSize ?? '0.00001'));
    }
  }

  if (sellQty < minQty1 || grossTo < minQty2 || grossTo <= 0) {
    return {
      ok: false,
      error: `Insufficient depth or below minimum swap size (${minQty1} ${fromAsset} → ${minQty2} ${toAsset})`,
      fromAsset,
      toAsset,
      fromAmount: sellQty,
      estimatedReceive: 0,
      minReceive: 0,
      effectiveRate: 0,
      inverseRate: 0,
      routePath: [fromAsset, 'USDT', toAsset],
      priceImpactPct: impact1 + impact2,
      feeDisplay: '—',
      isCrossPair: true,
    };
  }

  const fee2To = grossTo * feeRate2;
  const netFinalTo = Math.max(0, grossTo - fee2To);
  const effectiveRate = netFinalTo / sellQty;

  return {
    ok: true,
    fromAsset,
    toAsset,
    fromAmount: sellQty,
    estimatedReceive: netFinalTo,
    minReceive: netFinalTo * slipFactor,
    effectiveRate,
    inverseRate: effectiveRate > 0 ? 1 / effectiveRate : 0,
    routePath: [fromAsset, 'USDT', toAsset],
    priceImpactPct: impact1 + impact2,
    feeDisplay: `$${fee1Usdt.toFixed(2)} USDT + ${fee2To.toFixed(6)} ${toAsset}`,
    isCrossPair: true,
  };
}

export function buildExchangerCrossRoutes(
  tickers: MarketTickerDto[],
  searchQuery = '',
): ExchangerCrossRouteItem[] {
  const btcPx = Number(tickers.find((t) => t.symbol === 'BTC/USDT')?.lastPrice ?? 0);
  const ethPx = Number(tickers.find((t) => t.symbol === 'ETH/USDT')?.lastPrice ?? 0);
  const solPx = Number(tickers.find((t) => t.symbol === 'SOL/USDT')?.lastPrice ?? 0);

  const all: ExchangerCrossRouteItem[] = [
    {
      from: 'BTC',
      to: 'ETH',
      rate: btcPx > 0 && ethPx > 0 ? (btcPx / ethPx).toFixed(4) : '—',
      label: '1 BTC',
      networksHint: 'SegWit · ERC-20 / Arbitrum',
    },
    {
      from: 'BTC',
      to: 'SOL',
      rate: btcPx > 0 && solPx > 0 ? (btcPx / solPx).toFixed(2) : '—',
      label: '1 BTC',
      networksHint: 'SegWit / Lightning · SPL',
    },
    {
      from: 'ETH',
      to: 'SOL',
      rate: ethPx > 0 && solPx > 0 ? (ethPx / solPx).toFixed(3) : '—',
      label: '1 ETH',
      networksHint: 'ERC-20 / Arbitrum / Base · SPL',
    },
    {
      from: 'USDT',
      to: 'BTC',
      rate: btcPx > 0 ? `$${formatPriceWithPrecision(btcPx, 2)}` : '—',
      label: '1 BTC',
      networksHint: 'ERC-20 / TRC-20 / BEP-20 · SegWit',
    },
    {
      from: 'USDT',
      to: 'ETH',
      rate: ethPx > 0 ? `$${formatPriceWithPrecision(ethPx, 2)}` : '—',
      label: '1 ETH',
      networksHint: 'ERC-20 / TRC-20 · Arbitrum / Base',
    },
    {
      from: 'USDT',
      to: 'SOL',
      rate: solPx > 0 ? `$${formatPriceWithPrecision(solPx, 2)}` : '—',
      label: '1 SOL',
      networksHint: 'ERC-20 / TRC-20 / SPL · Solana',
    },
  ];

  const q = searchQuery.trim().toLowerCase();
  if (!q) return all;
  return all.filter(
    (item) =>
      item.from.toLowerCase().includes(q) ||
      item.to.toLowerCase().includes(q) ||
      item.networksHint.toLowerCase().includes(q),
  );
}

export function buildExchangerSwapPayload(params: {
  fromAsset: string;
  toAsset: string;
  amount: string;
  fromNetworkId?: string;
  toNetworkId?: string;
  slippagePct: number;
  quote: ConversionQuoteResult;
  idempotencyKey?: string;
}): ExecuteExchangeInput {
  return {
    fromAsset: params.fromAsset.trim().toUpperCase(),
    toAsset: params.toAsset.trim().toUpperCase(),
    amount: params.amount.trim(),
    fromNetwork: params.fromNetworkId,
    toNetwork: params.toNetworkId,
    slippagePct: params.slippagePct,
    minToAmount:
      params.quote.ok && params.quote.minReceive > 0
        ? quantizeDown(params.quote.minReceive.toFixed(8), '0.00000001')
        : undefined,
    idempotencyKey: params.idempotencyKey ?? `exch-${crypto.randomUUID()}`,
  };
}

export function formatExchangerAmount(value: number, assetSymbol: string): string {
  if (!Number.isFinite(value) || value <= 0) return '0.00';
  return assetSymbol.toUpperCase() === 'USDT' ? value.toFixed(2) : value.toFixed(6);
}

export function formatExchangerRateDisplay(quote: ConversionQuoteResult): string {
  if (!quote.ok) return '—';
  const prec = quote.toAsset === 'USDT' ? 2 : 6;
  return `1 ${quote.fromAsset} ≈ ${quote.effectiveRate.toFixed(prec)} ${quote.toAsset}`;
}

export const exchangerApi = {
  getAssets: (query?: string, chainFilter?: string) => {
    const params = new URLSearchParams();
    if (query?.trim()) params.set('q', query.trim());
    if (chainFilter && chainFilter !== 'ALL') params.set('chain', chainFilter);
    const qs = params.toString();
    return apiRequest<ExchangerAssetDto[]>(`/exchanger/assets${qs ? `?${qs}` : ''}`);
  },
  getQuote: (params: {
    fromAsset: string;
    toAsset: string;
    amount: string;
    slippagePct?: number;
  }) => {
    const qs = new URLSearchParams({
      fromAsset: params.fromAsset,
      toAsset: params.toAsset,
      amount: params.amount,
      slippagePct: String(params.slippagePct ?? 0.5),
    });
    return apiRequest<ExchangerQuoteDto>(`/exchanger/quote?${qs.toString()}`);
  },
  executeExchange: (payload: ExecuteExchangeInput) =>
    apiRequest<ConversionReceiptDto>('/exchanger/exchange', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  getHistory: (limit = 10) =>
    apiRequest<ExchangerHistoryItemDto[]>(`/exchanger/history?limit=${limit}`, { auth: true }),
};
