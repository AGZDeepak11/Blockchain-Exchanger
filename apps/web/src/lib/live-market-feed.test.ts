import { describe, expect, it } from 'vitest';
import {
  mergeLivePriceIntoCandles,
  parseBinanceKlines,
  parseBinanceTickerItem,
  parseCoinbaseCandles,
  parseKrakenWsOhlcItem,
  parseKrakenWsTickerItem,
  toKrakenWsSymbol,
} from './live-market-feed';

describe('useLiveExternalMarket parsers & live candle merge', () => {
  it('parses Binance Vision 24h ticker payloads with existing internal book values preserved', () => {
    const dto = parseBinanceTickerItem(
      {
        symbol: 'BTCUSDT',
        lastPrice: '99250.40',
        openPrice: '97500.00',
        highPrice: '99800.00',
        lowPrice: '97000.00',
        priceChange: '1750.40',
        priceChangePercent: '1.80',
        volume: '14250.5',
        quoteVolume: '1405000000',
      },
      {
        symbol: 'BTC/USDT',
        source: 'SYNTHETIC' as never,
        sourceLabel: 'SYNTHETIC',
        lastPrice: '48820.00',
        openPrice24h: '48000.00',
        high24h: '49000.00',
        low24h: '47900.00',
        priceChange24h: '820.00',
        priceChangePercent24h: '1.71',
        volume24h: '100',
        quoteVolume24h: '4882000',
        bestBid: '99240.00',
        bestAsk: '99260.00',
        internalLastPrice: '99250.00',
        isStale: false,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      '2026-12-14T10:00:00.000Z',
    );

    expect(dto).not.toBeNull();
    expect(dto?.provider).toBe('BINANCE_VISION');
    expect(dto?.isSynthetic).toBe(false);
    expect(dto?.lastPrice).toBe('99250.40');
    expect(dto?.bestBid).toBe('99240.00');
    expect(dto?.internalLastPrice).toBe('99250.00');
  });

  it('parses Binance and Coinbase candles (including 4h aggregation) and merges live ticks', () => {
    const klines = parseBinanceKlines([
      [1764980100000, '99100', '99300', '99050', '99200', '12.5'],
      [1764979200000, '98900', '99150', '98850', '99100', '10.2'],
    ]);
    expect(klines).toHaveLength(2);
    expect(klines[0].time).toBe(1764979200);
    expect(klines[1].close).toBe(99200);

    const cb4h = parseCoinbaseCandles(
      [
        [1764982800, 99000, 99400, 99100, 99350, 5],
        [1764979200, 98800, 99200, 98900, 99100, 4],
      ],
      '4h',
    );
    expect(cb4h).toHaveLength(1);
    expect(cb4h[0].high).toBe(99400);
    expect(cb4h[0].volume).toBe(9);

    const updatedSameBar = mergeLivePriceIntoCandles(
      klines,
      '15m',
      99500,
      1764980100 * 1000 + 30_000,
    );
    expect(updatedSameBar).toHaveLength(2);
    expect(updatedSameBar[1].high).toBe(99500);
    expect(updatedSameBar[1].close).toBe(99500);

    const rolledNewBar = mergeLivePriceIntoCandles(
      klines,
      '15m',
      99600,
      (1764980100 + 900) * 1000,
    );
    expect(rolledNewBar).toHaveLength(3);
    expect(rolledNewBar[2].open).toBe(99200);
    expect(rolledNewBar[2].close).toBe(99600);
  });

  it('parses Kraken WebSocket v2 ticker frames cleanly and maps WS symbols', () => {
    expect(toKrakenWsSymbol('BTC/USDT')).toBe('BTC/USD');
    expect(toKrakenWsSymbol('SOL/USDT')).toBe('SOL/USD');

    const dto = parseKrakenWsTickerItem(
      {
        symbol: 'BTC/USD',
        last: 47250.5,
        high: 48000,
        low: 46100,
        change: 450.5,
        change_pct: 0.96,
        volume: 1234.56,
        vwap: 47000,
      },
      {
        symbol: 'BTC/USDT',
        source: 'SYNTHETIC' as never,
        sourceLabel: 'SYNTHETIC',
        lastPrice: '46800.00',
        openPrice24h: '46800.00',
        high24h: '47000.00',
        low24h: '46000.00',
        priceChange24h: '0.00',
        priceChangePercent24h: '0.00',
        volume24h: '10',
        quoteVolume24h: '468000',
        bestBid: '47220.00',
        bestAsk: '47280.00',
        internalLastPrice: '47240.00',
        isStale: false,
        updatedAt: '2026-12-14T00:00:00.000Z',
      },
      '2026-12-15T10:00:00.000Z',
    );

    expect(dto).not.toBeNull();
    expect(dto?.provider).toBe('KRAKEN');
    expect(dto?.isSynthetic).toBe(false);
    expect(dto?.lastPrice).toBe('47250.50');
    expect(dto?.priceChangePercent24h).toBe('0.96');
    expect(dto?.bestBid).toBe('47220.00');
    expect(dto?.internalLastPrice).toBe('47240.00');

    const bar = parseKrakenWsOhlcItem({
      interval_begin: '2026-12-15T10:15:00.000000000Z',
      open: '1375.0',
      high: '1382.5',
      low: '1372.1',
      close: '1379.4',
      volume: '245.12',
    });
    expect(bar).toEqual({
      time: Math.floor(Date.parse('2026-12-15T10:15:00.000Z') / 1000),
      open: 1375,
      high: 1382.5,
      low: 1372.1,
      close: 1379.4,
      volume: 245.12,
    });
  });
});
