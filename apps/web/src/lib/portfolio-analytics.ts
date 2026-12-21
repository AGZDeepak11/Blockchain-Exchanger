import {
  CandleDto,
  MarketTickerDto,
  PortfolioAllocationDto,
  PortfolioSummaryDto,
} from '@visionx/shared';

export interface LivePortfolioAssetRow extends PortfolioAllocationDto {
  livePriceUsdt: string;
  priceChange24hPct: number;
  liveUsdtValueNum: number;
  liveAvailableValueNum: number;
  liveLockedValueNum: number;
  liveAllocationPercent: number;
  liveUnrealizedPnlNum: number;
  liveUnrealizedPnlPct: number;
}

export interface LivePortfolioMetrics {
  totalValueUsdt: number;
  availableValueUsdt: number;
  lockedValueUsdt: number;
  realizedPnlUsdt: number;
  unrealizedPnlUsdt: number;
  dayChangeUsdt: number;
  dayChangePct: number;
  tradingVolume30dUsdt: number;
  tradeCount: number;
  isLiveStreamed: boolean;
  feedLabel: string;
  allocations: LivePortfolioAssetRow[];
}

export interface PortfolioEquityPoint {
  time: number;
  valueUsdt: number;
}

export function computeLivePortfolioMetrics(
  portfolio: PortfolioSummaryDto | undefined,
  tickers: MarketTickerDto[],
): LivePortfolioMetrics {
  if (!portfolio) {
    return {
      totalValueUsdt: 0,
      availableValueUsdt: 0,
      lockedValueUsdt: 0,
      realizedPnlUsdt: 0,
      unrealizedPnlUsdt: 0,
      dayChangeUsdt: 0,
      dayChangePct: 0,
      tradingVolume30dUsdt: 0,
      tradeCount: 0,
      isLiveStreamed: false,
      feedLabel: 'Loading...',
      allocations: [],
    };
  }

  const tickerByAsset = new Map<string, MarketTickerDto>();
  for (const t of tickers) {
    const base = t.symbol.split('/')[0]?.toUpperCase();
    if (base && Number(t.lastPrice) > 0) {
      tickerByAsset.set(base, t);
    }
  }

  let totalValueUsdt = 0;
  let availableValueUsdt = 0;
  let lockedValueUsdt = 0;
  let totalOpen24hValueUsdt = 0;
  let liveStreamCount = 0;
  const activeProviders = new Set<string>();

  const preliminary = portfolio.allocations.map((a) => {
    const sym = a.assetSymbol.toUpperCase();
    const totalBal = Number(a.totalBalance) || 0;
    const availBal = Number(a.availableBalance) || 0;
    const lockedBal = Number(a.lockedBalance) || 0;

    if (sym === 'USDT') {
      const availVal = availBal;
      const lockedVal = lockedBal;
      const totalVal = totalBal;
      availableValueUsdt += availVal;
      lockedValueUsdt += lockedVal;
      totalValueUsdt += totalVal;
      totalOpen24hValueUsdt += totalVal;

      return {
        row: a,
        livePriceStr: '1.00',
        livePriceNum: 1,
        pct24h: 0,
        availVal,
        lockedVal,
        totalVal,
        unrealizedNum: 0,
        unrealizedPct: 0,
      };
    }

    const liveTicker = tickerByAsset.get(sym);
    const livePriceNum = liveTicker
      ? Number(liveTicker.lastPrice)
      : Number(a.referencePriceUsdt) || 0;
    const livePriceStr = liveTicker ? liveTicker.lastPrice : a.referencePriceUsdt;

    if (liveTicker) {
      if (!liveTicker.isSynthetic) {
        liveStreamCount += 1;
      }
      if (liveTicker.provider) {
        activeProviders.add(liveTicker.provider);
      }
    }

    const open24h =
      liveTicker && Number(liveTicker.openPrice24h) > 0
        ? Number(liveTicker.openPrice24h)
        : livePriceNum;
    const pct24h = liveTicker ? Number(liveTicker.priceChangePercent24h) || 0 : 0;

    const availVal = availBal * livePriceNum;
    const lockedVal = lockedBal * livePriceNum;
    const totalVal = totalBal * livePriceNum;

    availableValueUsdt += availVal;
    lockedValueUsdt += lockedVal;
    totalValueUsdt += totalVal;
    totalOpen24hValueUsdt += totalBal * open24h;

    const costBasisNum = Number(a.costBasisUsdt) || 0;
    // Scale backend unrealized PnL when live ticker shifted relative to backend snapshot price
    const backendRef = Number(a.referencePriceUsdt) || 0;
    const backendUnrealized = Number(a.unrealizedPnlUsdt) || 0;
    let unrealizedNum = backendUnrealized;
    if (backendRef > 0 && livePriceNum > 0 && Math.abs(livePriceNum - backendRef) > 1e-8) {
      const trackedValueApprox = costBasisNum + backendUnrealized;
      const impliedTrackedQty = trackedValueApprox / backendRef;
      if (impliedTrackedQty > 0) {
        unrealizedNum = impliedTrackedQty * livePriceNum - costBasisNum;
      }
    }
    const unrealizedPct = costBasisNum > 0 ? (unrealizedNum / costBasisNum) * 100 : 0;

    return {
      row: a,
      livePriceStr,
      livePriceNum,
      pct24h,
      availVal,
      lockedVal,
      totalVal,
      unrealizedNum,
      unrealizedPct,
    };
  });

  const unrealizedPnlUsdt = preliminary.reduce((acc, item) => acc + item.unrealizedNum, 0);
  const dayChangeUsdt = totalValueUsdt - totalOpen24hValueUsdt;
  const dayChangePct = totalOpen24hValueUsdt > 0 ? (dayChangeUsdt / totalOpen24hValueUsdt) * 100 : 0;

  const allocations: LivePortfolioAssetRow[] = preliminary.map((item) => {
    const pct = totalValueUsdt > 0 ? (item.totalVal / totalValueUsdt) * 100 : 0;
    return {
      ...item.row,
      livePriceUsdt: item.livePriceStr,
      priceChange24hPct: item.pct24h,
      usdtValue: item.totalVal.toFixed(2),
      allocationPercent: pct.toFixed(2),
      unrealizedPnlUsdt: item.unrealizedNum.toFixed(2),
      liveUsdtValueNum: item.totalVal,
      liveAvailableValueNum: item.availVal,
      liveLockedValueNum: item.lockedVal,
      liveAllocationPercent: pct,
      liveUnrealizedPnlNum: item.unrealizedNum,
      liveUnrealizedPnlPct: item.unrealizedPct,
    };
  });

  const providersList = Array.from(activeProviders).filter((p) => p !== 'SYNTHETIC');
  const feedLabel =
    liveStreamCount > 0 && providersList.length > 0
      ? `LIVE STREAM (${providersList.join(', ')}) + SQL Ledger`
      : portfolio.valuationSource;

  return {
    totalValueUsdt,
    availableValueUsdt,
    lockedValueUsdt,
    realizedPnlUsdt: Number(portfolio.realizedPnlUsdt) || 0,
    unrealizedPnlUsdt,
    dayChangeUsdt,
    dayChangePct,
    tradingVolume30dUsdt: Number(portfolio.tradingVolume30dUsdt) || 0,
    tradeCount: portfolio.tradeCount,
    isLiveStreamed: liveStreamCount > 0,
    feedLabel,
    allocations,
  };
}

/**
 * Projects current spot balances across historical hourly/interval candle closes
 * to produce a real mark-to-market 24h holdings value curve.
 */
export function buildPortfolioEquitySeries(
  allocations: LivePortfolioAssetRow[],
  candlesByAsset: Record<string, CandleDto[] | undefined>,
  maxPoints = 64,
): PortfolioEquityPoint[] {
  const usdtRow = allocations.find((a) => a.assetSymbol === 'USDT');
  const usdtQty = Number(usdtRow?.totalBalance ?? 0) || 0;

  const cryptoRows = allocations.filter(
    (a) => a.assetSymbol !== 'USDT' && (Number(a.totalBalance) || 0) > 0,
  );

  // Use timestamps from the asset with the richest candle series (falling back cleanly)
  let baseTimes: number[] = [];
  for (const row of cryptoRows) {
    const c = candlesByAsset[row.assetSymbol];
    if (c && c.length > baseTimes.length) {
      baseTimes = c.map((bar) => bar.time);
    }
  }

  if (baseTimes.length < 2) {
    return [];
  }

  const slicedTimes = baseTimes.slice(-maxPoints);
  const priceLookupByAsset = new Map<string, Map<number, number>>();

  for (const row of cryptoRows) {
    const series = candlesByAsset[row.assetSymbol] ?? [];
    const map = new Map<number, number>();
    for (const bar of series) {
      map.set(bar.time, bar.close);
    }
    priceLookupByAsset.set(row.assetSymbol, map);
  }

  return slicedTimes.map((t, idx) => {
    let total = usdtQty;
    for (const row of cryptoRows) {
      const qty = Number(row.totalBalance) || 0;
      const map = priceLookupByAsset.get(row.assetSymbol);
      let price = map?.get(t);
      if (price === undefined) {
        const series = candlesByAsset[row.assetSymbol] ?? [];
        if (series.length > 0) {
          // Nearest prior or fallback to live price on final index
          if (idx === slicedTimes.length - 1) {
            price = Number(row.livePriceUsdt) || series[series.length - 1].close;
          } else {
            const match = [...series].reverse().find((b) => b.time <= t);
            price = match ? match.close : Number(row.livePriceUsdt) || 0;
          }
        } else {
          price = Number(row.livePriceUsdt) || 0;
        }
      }
      if (idx === slicedTimes.length - 1 && Number(row.livePriceUsdt) > 0) {
        price = Number(row.livePriceUsdt);
      }
      total += qty * price;
    }
    return {
      time: t,
      valueUsdt: total,
    };
  });
}
