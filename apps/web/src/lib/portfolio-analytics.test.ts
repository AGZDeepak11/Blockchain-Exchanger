import { MarketDataSource, MarketTickerDto, PortfolioSummaryDto } from '@visionx/shared';
import { describe, expect, it } from 'vitest';
import { buildPortfolioEquitySeries, computeLivePortfolioMetrics } from './portfolio-analytics';

const MOCK_PORTFOLIO: PortfolioSummaryDto = {
  isSimulated: true,
  valuationSource: 'SYNTHETIC',
  valuationTimestamp: '2026-12-15T10:00:00.000Z',
  totalValueUsdt: '6500.00',
  availableValueUsdt: '6500.00',
  lockedValueUsdt: '0.00',
  realizedPnlUsdt: '120.50',
  unrealizedPnlUsdt: '0.00',
  tradingVolume30dUsdt: '4500.00',
  tradeCount: 3,
  allocations: [
    {
      assetSymbol: 'BTC',
      assetName: 'Bitcoin',
      totalBalance: '0.1',
      availableBalance: '0.1',
      lockedBalance: '0',
      referencePriceUsdt: '45000.00',
      usdtValue: '4500.00',
      allocationPercent: '69.23',
      costBasisUsdt: '4400.00',
      unrealizedPnlUsdt: '100.00',
    },
    {
      assetSymbol: 'USDT',
      assetName: 'Tether USD',
      totalBalance: '2000',
      availableBalance: '2000',
      lockedBalance: '0',
      referencePriceUsdt: '1.00',
      usdtValue: '2000.00',
      allocationPercent: '30.77',
      costBasisUsdt: '0.00',
      unrealizedPnlUsdt: '0.00',
    },
  ],
};

describe('portfolio-analytics real-time mark-to-market', () => {
  it('recomputes live portfolio total value, 24h delta, and unrealized PnL from streaming tickers', () => {
    const tickers: MarketTickerDto[] = [
      {
        symbol: 'BTC/USDT',
        source: MarketDataSource.EXTERNAL_REFERENCE,
        sourceLabel: 'EXTERNAL_REFERENCE (KRAKEN · LIVE WS)',
        provider: 'KRAKEN',
        isSynthetic: false,
        lastPrice: '46000.00',
        openPrice24h: '44000.00',
        high24h: '46500.00',
        low24h: '43800.00',
        priceChange24h: '2000.00',
        priceChangePercent24h: '4.55',
        volume24h: '1000',
        quoteVolume24h: '45000000',
        bestBid: null,
        bestAsk: null,
        internalLastPrice: null,
        isStale: false,
        updatedAt: '2026-12-15T10:01:00.000Z',
      },
    ];

    const live = computeLivePortfolioMetrics(MOCK_PORTFOLIO, tickers);
    expect(live.isLiveStreamed).toBe(true);
    expect(live.totalValueUsdt).toBeCloseTo(6600, 2); // 0.1 * 46000 + 2000
    expect(live.dayChangeUsdt).toBeCloseTo(200, 2); // 0.1 * (46000 - 44000)
    expect(live.unrealizedPnlUsdt).toBeCloseTo(200, 2); // 0.1 * 46000 - 4400 cost basis
    expect(live.feedLabel).toContain('KRAKEN');

    const btcRow = live.allocations.find((a) => a.assetSymbol === 'BTC');
    expect(btcRow?.liveAllocationPercent).toBeCloseTo((4600 / 6600) * 100, 2);
  });

  it('builds a chronological portfolio equity series from holdings and historical candles', () => {
    const live = computeLivePortfolioMetrics(MOCK_PORTFOLIO, []);
    const series = buildPortfolioEquitySeries(live.allocations, {
      BTC: [
        { time: 1000, open: 44000, high: 44500, low: 43800, close: 44200, volume: 10 },
        { time: 2000, open: 44200, high: 45100, low: 44100, close: 45000, volume: 12 },
      ],
    });

    expect(series).toHaveLength(2);
    expect(series[0].valueUsdt).toBeCloseTo(6420, 2);
    expect(series[1].valueUsdt).toBeCloseTo(6500, 2);
  });
});
