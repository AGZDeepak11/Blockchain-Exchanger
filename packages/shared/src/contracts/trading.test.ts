import { describe, expect, it } from 'vitest';
import {
  AdminMarketFeedPairDto,
  AdminMarketTelemetryDto,
  CandleSeriesDto,
  ConvertAssetsSchema,
  CreateOrderSchema,
  MarketDataSource,
  MarketProviderId,
  MarketTickerDto,
  OrderBookSnapshotDto,
  OrderSide,
  OrderType,
  TimeInForce,
} from '../index.js';

describe('Trading Contracts & Provenance Types', () => {
  it('exposes SYNTHETIC source and all MarketProviderId values', () => {
    const providers: MarketProviderId[] = [
      'BINANCE_VISION',
      'BINANCE_PUBLIC',
      'COINBASE',
      'KRAKEN',
      'OKX',
      'BYBIT',
      'SYNTHETIC',
    ];

    expect(MarketDataSource.EXTERNAL_REFERENCE).toBe('EXTERNAL_REFERENCE');
    expect(MarketDataSource.VISIONX_INTERNAL).toBe('VISIONX_INTERNAL');
    expect(MarketDataSource.SYNTHETIC).toBe('SYNTHETIC');
    expect(providers).toHaveLength(7);
  });

  it('supports backwards-compatible and provenance-enriched MarketTickerDto payloads', () => {
    const legacyTicker: MarketTickerDto = {
      symbol: 'BTC/USDT',
      source: MarketDataSource.EXTERNAL_REFERENCE,
      sourceLabel: 'EXTERNAL_REFERENCE (BINANCE_PUBLIC)',
      lastPrice: '48820.00',
      openPrice24h: '48100.00',
      high24h: '49200.00',
      low24h: '47950.00',
      priceChange24h: '720.00',
      priceChangePercent24h: '1.50',
      volume24h: '1250.45',
      quoteVolume24h: '61046969.00',
      bestBid: '48810.00',
      bestAsk: '48830.00',
      internalLastPrice: '48819.96',
      isStale: false,
      updatedAt: '2026-12-14T05:30:00.000Z',
    };

    const syntheticTicker: MarketTickerDto = {
      ...legacyTicker,
      source: MarketDataSource.SYNTHETIC,
      sourceLabel: 'SYNTHETIC (VISIONX Simulated Feed)',
      provider: 'SYNTHETIC',
      isSynthetic: true,
    };

    expect(legacyTicker.provider).toBeUndefined();
    expect(syntheticTicker.provider).toBe('SYNTHETIC');
    expect(syntheticTicker.isSynthetic).toBe(true);
  });

  it('supports CandleSeriesDto with live or synthetic provenance', () => {
    const series: CandleSeriesDto = {
      symbol: 'ETH/USDT',
      interval: '15m',
      source: MarketDataSource.SYNTHETIC,
      sourceLabel: 'SYNTHETIC (VISIONX Simulated Feed)',
      provider: 'SYNTHETIC',
      isSynthetic: true,
      candles: [
        {
          time: 1734153600,
          open: 2675.5,
          high: 2684.0,
          low: 2672.1,
          close: 2680.0,
          volume: 42.75,
        },
      ],
    };

    expect(series.candles).toHaveLength(1);
    expect(series.source).toBe(MarketDataSource.SYNTHETIC);
    expect(series.provider).toBe('SYNTHETIC');
  });

  it('supports OrderBookSnapshotDto backwards compatibility and liquidity provenance fields', () => {
    const legacyBook: OrderBookSnapshotDto = {
      symbol: 'SOL/USDT',
      source: MarketDataSource.VISIONX_INTERNAL,
      sequence: 10,
      bids: [{ price: '148.40', quantity: '10.00', total: '1484.00', orderCount: 1 }],
      asks: [{ price: '148.60', quantity: '10.00', total: '1486.00', orderCount: 1 }],
      spread: '0.20',
      updatedAt: '2026-12-14T05:30:00.000Z',
    };

    const enrichedBook: OrderBookSnapshotDto = {
      ...legacyBook,
      sourceLabel: 'VISIONX INTERNAL BOOK · SANDBOX LIQUIDITY (SYNTHETIC REF)',
      liquidityProvider: 'SYNTHETIC',
      isFallbackLiquidity: true,
    };

    const userOnlyBook: OrderBookSnapshotDto = {
      ...legacyBook,
      sourceLabel: 'VISIONX INTERNAL BOOK · USER ORDERS ONLY',
      liquidityProvider: 'USER_ONLY',
      isFallbackLiquidity: false,
    };

    expect(legacyBook.liquidityProvider).toBeUndefined();
    expect(enrichedBook.isFallbackLiquidity).toBe(true);
    expect(userOnlyBook.liquidityProvider).toBe('USER_ONLY');
  });

  it('models AdminMarketFeedPairDto and AdminMarketTelemetryDto', () => {
    const pair: AdminMarketFeedPairDto = {
      symbol: 'BTC/USDT',
      source: MarketDataSource.EXTERNAL_REFERENCE,
      provider: 'COINBASE',
      sourceLabel: 'EXTERNAL_REFERENCE (COINBASE)',
      lastPrice: '48820.00',
      priceChangePercent24h: '1.25',
      bestBid: '48790.71',
      bestAsk: '48849.29',
      spread: '58.58',
      internalLastPrice: '48819.96',
      isStale: false,
      updatedAt: '2026-12-14T05:30:00.000Z',
    };

    const telemetry: AdminMarketTelemetryDto = {
      activeProvider: 'MIXED',
      fallbackActive: true,
      pairs: [pair],
      updatedAt: '2026-12-14T05:30:00.000Z',
    };

    expect(telemetry.activeProvider).toBe('MIXED');
    expect(telemetry.fallbackActive).toBe(true);
    expect(telemetry.pairs[0]?.provider).toBe('COINBASE');
  });

  it('validates CreateOrderSchema for MARKET and LIMIT orders', () => {
    const marketOrder = CreateOrderSchema.parse({
      symbol: 'BTC/USDT',
      side: OrderSide.BUY,
      type: OrderType.MARKET,
      timeInForce: TimeInForce.IOC,
      quantity: '0.01',
    });

    expect(marketOrder.type).toBe(OrderType.MARKET);
    expect(marketOrder.timeInForce).toBe(TimeInForce.IOC);

    const invalidLimit = CreateOrderSchema.safeParse({
      symbol: 'BTC/USDT',
      side: OrderSide.SELL,
      type: OrderType.LIMIT,
      quantity: '0.01',
    });

    expect(invalidLimit.success).toBe(false);
  });

  it('validates CreateOrderSchema for STOP_LIMIT orders', () => {
    const validStopLimit = CreateOrderSchema.parse({
      symbol: 'BTC/USDT',
      side: OrderSide.BUY,
      type: OrderType.STOP_LIMIT,
      stopPrice: '65000',
      price: '65100',
      quantity: '0.01',
    });
    expect(validStopLimit.type).toBe(OrderType.STOP_LIMIT);
    expect(validStopLimit.stopPrice).toBe('65000');

    const missingStop = CreateOrderSchema.safeParse({
      symbol: 'BTC/USDT',
      side: OrderSide.BUY,
      type: OrderType.STOP_LIMIT,
      price: '65100',
      quantity: '0.01',
    });
    expect(missingStop.success).toBe(false);

    const missingLimit = CreateOrderSchema.safeParse({
      symbol: 'BTC/USDT',
      side: OrderSide.SELL,
      type: OrderType.STOP_LIMIT,
      stopPrice: '62000',
      quantity: '0.01',
    });
    expect(missingLimit.success).toBe(false);
  });

  it('validates ConvertAssetsSchema for direct and cross-asset swaps', () => {
    const validSwap = ConvertAssetsSchema.parse({
      fromAsset: 'btc',
      toAsset: 'eth',
      amount: '0.25',
      minToAmount: '7.5',
    });
    expect(validSwap.fromAsset).toBe('btc');
    expect(validSwap.toAsset).toBe('eth');

    const sameAsset = ConvertAssetsSchema.safeParse({
      fromAsset: 'BTC',
      toAsset: 'btc',
      amount: '0.1',
    });
    expect(sameAsset.success).toBe(false);
  });
});
