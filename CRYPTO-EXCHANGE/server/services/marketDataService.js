import { env } from '../config/environment.js';
import { emitMarketUpdate, emitTickerUpdate } from '../sockets/socketHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { normalizeTradingPair } from '../utils/decimal.js';
import { logger } from '../utils/logger.js';

export const SUPPORTED_PAIRS = [
  {
    symbol: 'BTC/USDT',
    baseAsset: 'BTC',
    quoteAsset: 'USDT',
    name: 'Bitcoin',
    binanceSymbol: 'BTCUSDT',
    coingeckoId: 'bitcoin',
    stepSize: '0.00001',
    tickSize: '0.01',
    minOrderQty: '0.00001',
  },
  {
    symbol: 'ETH/USDT',
    baseAsset: 'ETH',
    quoteAsset: 'USDT',
    name: 'Ethereum',
    binanceSymbol: 'ETHUSDT',
    coingeckoId: 'ethereum',
    stepSize: '0.0001',
    tickSize: '0.01',
    minOrderQty: '0.001',
  },
  {
    symbol: 'SOL/USDT',
    baseAsset: 'SOL',
    quoteAsset: 'USDT',
    name: 'Solana',
    binanceSymbol: 'SOLUSDT',
    coingeckoId: 'solana',
    stepSize: '0.01',
    tickSize: '0.01',
    minOrderQty: '0.01',
  },
  {
    symbol: 'BNB/USDT',
    baseAsset: 'BNB',
    quoteAsset: 'USDT',
    name: 'BNB',
    binanceSymbol: 'BNBUSDT',
    coingeckoId: 'binancecoin',
    stepSize: '0.001',
    tickSize: '0.01',
    minOrderQty: '0.01',
  },
  {
    symbol: 'XRP/USDT',
    baseAsset: 'XRP',
    quoteAsset: 'USDT',
    name: 'XRP',
    binanceSymbol: 'XRPUSDT',
    coingeckoId: 'ripple',
    stepSize: '1',
    tickSize: '0.0001',
    minOrderQty: '1',
  },
  {
    symbol: 'ADA/USDT',
    baseAsset: 'ADA',
    quoteAsset: 'USDT',
    name: 'Cardano',
    binanceSymbol: 'ADAUSDT',
    coingeckoId: 'cardano',
    stepSize: '1',
    tickSize: '0.0001',
    minOrderQty: '1',
  },
  {
    symbol: 'DOGE/USDT',
    baseAsset: 'DOGE',
    quoteAsset: 'USDT',
    name: 'Dogecoin',
    binanceSymbol: 'DOGEUSDT',
    coingeckoId: 'dogecoin',
    stepSize: '1',
    tickSize: '0.00001',
    minOrderQty: '10',
  },
];

const INTERVAL_MS = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

const CACHE_TTL_MS = 10_000;
const CANDLE_CACHE_TTL_MS = 25_000;

class MarketDataService {
  constructor() {
    this.tickersCache = new Map();
    this.lastTickerFetchAt = 0;
    this.refreshPromise = null;
    this.candleCache = new Map();
    this.providerStatus = {
      provider: 'unavailable',
      connected: false,
      isStale: false,
      isFallback: false,
      lastSuccessAt: null,
      lastError: null,
      latencyMs: null,
    };
    this.pollTimer = null;
    this.liquiditySyncHook = null;

    // Seed metadata structure with null market fields until an external provider responds
    for (const pair of SUPPORTED_PAIRS) {
      this.tickersCache.set(pair.symbol, {
        symbol: pair.symbol,
        baseAsset: pair.baseAsset,
        quoteAsset: pair.quoteAsset,
        name: pair.name,
        price: null,
        change24hPct: null,
        high24h: null,
        low24h: null,
        volume24h: null,
        quoteVolume24h: null,
        marketCap: null,
        stepSize: pair.stepSize,
        tickSize: pair.tickSize,
        minOrderQty: pair.minOrderQty,
        dataClassification: 'EXTERNAL_MARKET_PRICE',
        source: 'unavailable',
        isStale: false,
        isFallback: false,
        updatedAt: null,
      });
    }
  }

  registerHooks({ onLiquidityPrice }) {
    this.liquiditySyncHook = onLiquidityPrice;
  }

  resolvePairConfig(rawSymbol) {
    const clean = normalizeTradingPair(rawSymbol);
    if (!clean) return null;
    return (
      SUPPORTED_PAIRS.find((p) => p.symbol === clean || p.binanceSymbol === clean) || null
    );
  }

  getProviderStatus() {
    return {
      ...this.providerStatus,
      hasApiKeyConfigured: Boolean(env.marketDataApiKey),
      cachedPairs: this.tickersCache.size,
    };
  }

  async fetchJsonWithTimeout(url, timeoutMs = 4500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();
    try {
      const headers = { Accept: 'application/json' };
      if (env.marketDataApiKey && url.includes('coingecko')) {
        headers['x-cg-demo-api-key'] = env.marketDataApiKey;
      }
      const res = await fetch(url, { signal: controller.signal, headers });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      return { data, latencyMs: Date.now() - start };
    } finally {
      clearTimeout(timer);
    }
  }

  async refreshTickers(force = false) {
    const now = Date.now();
    if (!force && this.lastTickerFetchAt > 0 && now - this.lastTickerFetchAt < CACHE_TTL_MS) {
      return Array.from(this.tickersCache.values());
    }

    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = this.#executeRefresh(now).finally(() => {
      this.refreshPromise = null;
    });
    return this.refreshPromise;
  }

  async #executeRefresh(now) {
    const binanceSymbols = JSON.stringify(SUPPORTED_PAIRS.map((p) => p.binanceSymbol));

    try {
      const { data, latencyMs } = await this.fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/ticker/24hr?symbols=${encodeURIComponent(binanceSymbols)}`,
      );

      if (!Array.isArray(data) || data.length === 0) {
        throw new Error('Binance returned empty ticker dataset');
      }

      for (const item of data) {
        const pair = SUPPORTED_PAIRS.find((p) => p.binanceSymbol === item.symbol);
        if (!pair) continue;
        const priceNum = Number(item.lastPrice);
        if (!Number.isFinite(priceNum) || priceNum <= 0) continue;
        const prev = this.tickersCache.get(pair.symbol);
        const ticker = {
          ...prev,
          price: priceNum,
          change24hPct: Number(item.priceChangePercent),
          high24h: Number(item.highPrice),
          low24h: Number(item.lowPrice),
          volume24h: Number(item.volume),
          quoteVolume24h: Number(item.quoteVolume),
          dataClassification: 'EXTERNAL_MARKET_PRICE',
          source: 'binance_public',
          isStale: false,
          isFallback: false,
          updatedAt: new Date().toISOString(),
        };
        this.tickersCache.set(pair.symbol, ticker);
        emitTickerUpdate(ticker);
      }

      this.lastTickerFetchAt = now;
      this.providerStatus = {
        provider: 'binance_public',
        connected: true,
        isStale: false,
        isFallback: false,
        lastSuccessAt: new Date().toISOString(),
        lastError: null,
        latencyMs,
      };

      void this.enrichMarketCaps();
    } catch (binanceErr) {
      try {
        const ids = SUPPORTED_PAIRS.map((p) => p.coingeckoId).join(',');
        const { data, latencyMs } = await this.fetchJsonWithTimeout(
          `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids)}&price_change_percentage=24h`,
        );

        if (!Array.isArray(data) || data.length === 0) {
          throw new Error('CoinGecko returned empty market dataset');
        }

        for (const coin of data) {
          const pair = SUPPORTED_PAIRS.find((p) => p.coingeckoId === coin.id);
          if (!pair) continue;
          const priceNum = Number(coin.current_price);
          if (!Number.isFinite(priceNum) || priceNum <= 0) continue;
          const prev = this.tickersCache.get(pair.symbol);
          const ticker = {
            ...prev,
            price: priceNum,
            change24hPct: Number(coin.price_change_percentage_24h || 0),
            high24h: Number(coin.high_24h || priceNum),
            low24h: Number(coin.low_24h || priceNum),
            volume24h: Number(coin.total_volume || 0) / Math.max(1, priceNum),
            quoteVolume24h: Number(coin.total_volume || 0),
            marketCap: Number(coin.market_cap || 0) || null,
            dataClassification: 'EXTERNAL_MARKET_PRICE',
            source: 'coingecko_public',
            isStale: false,
            isFallback: false,
            updatedAt: new Date().toISOString(),
          };
          this.tickersCache.set(pair.symbol, ticker);
          emitTickerUpdate(ticker);
        }

        this.lastTickerFetchAt = now;
        this.providerStatus = {
          provider: 'coingecko_public',
          connected: true,
          isStale: false,
          isFallback: false,
          lastSuccessAt: new Date().toISOString(),
          lastError: null,
          latencyMs,
        };
      } catch (cgErr) {
        let hasStaleData = false;
        for (const pair of SUPPORTED_PAIRS) {
          const prev = this.tickersCache.get(pair.symbol);
          if (prev && prev.price !== null) {
            hasStaleData = true;
            this.tickersCache.set(pair.symbol, {
              ...prev,
              isStale: true,
              isFallback: false,
            });
          } else {
            this.tickersCache.set(pair.symbol, {
              ...prev,
              price: null,
              change24hPct: null,
              high24h: null,
              low24h: null,
              volume24h: null,
              quoteVolume24h: null,
              source: 'unavailable',
              isStale: false,
              isFallback: false,
            });
          }
        }

        this.lastTickerFetchAt = now;
        this.providerStatus = {
          provider: hasStaleData ? 'cached_stale' : 'unavailable',
          connected: false,
          isStale: hasStaleData,
          isFallback: false,
          lastSuccessAt: this.providerStatus.lastSuccessAt,
          lastError: `Binance (${binanceErr.message}) & CoinGecko (${cgErr.message}) unreachable`,
          latencyMs: null,
        };
      }
    }

    const list = Array.from(this.tickersCache.values());
    emitMarketUpdate(list);

    if (this.liquiditySyncHook) {
      await this.liquiditySyncHook(list).catch((e) =>
        logger.debug('Liquidity sync hook error', { error: e.message }),
      );
    }

    return list;
  }

  async enrichMarketCaps() {
    try {
      const ids = SUPPORTED_PAIRS.map((p) => p.coingeckoId).join(',');
      const { data } = await this.fetchJsonWithTimeout(
        `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${encodeURIComponent(ids)}`,
        3500,
      );
      if (Array.isArray(data)) {
        for (const coin of data) {
          const pair = SUPPORTED_PAIRS.find((p) => p.coingeckoId === coin.id);
          if (!pair) continue;
          const prev = this.tickersCache.get(pair.symbol);
          if (prev) {
            prev.marketCap = Number(coin.market_cap || 0) || null;
          }
        }
      }
    } catch {
      // Optional market-cap enrichment failed; preserve current market data cleanly
    }
  }

  async getAllMarkets() {
    return this.refreshTickers(false);
  }

  async getTicker(symbol) {
    const pair = this.resolvePairConfig(symbol);
    if (!pair) return null;
    await this.refreshTickers(false);
    return this.tickersCache.get(pair.symbol) || null;
  }

  async getCandles(symbol, interval = '1m', limit = 120) {
    const pair = this.resolvePairConfig(symbol);
    if (!pair) {
      throw new ApiError(400, `Unsupported trading pair: ${symbol}`, 'INVALID_TRADING_PAIR');
    }
    const safeInterval = INTERVAL_MS[interval] ? interval : '1m';
    const safeLimit = Math.max(20, Math.min(300, Number(limit) || 120));
    const cacheKey = `${pair.symbol}:${safeInterval}:${safeLimit}`;
    const cached = this.candleCache.get(cacheKey);

    if (cached && Date.now() - cached.cachedAt < CANDLE_CACHE_TTL_MS) {
      return cached.payload;
    }

    try {
      const { data } = await this.fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/klines?symbol=${pair.binanceSymbol}&interval=${safeInterval}&limit=${safeLimit}`,
      );
      if (Array.isArray(data) && data.length > 0) {
        const candles = data.map((k) => ({
          time: Math.floor(Number(k[0]) / 1000),
          open: Number(k[1]),
          high: Number(k[2]),
          low: Number(k[3]),
          close: Number(k[4]),
          volume: Number(k[5]),
        }));
        const payload = {
          tradingPair: pair.symbol,
          interval: safeInterval,
          source: 'binance_public',
          isStale: false,
          unavailable: false,
          isFallback: false,
          candles,
        };
        this.candleCache.set(cacheKey, { cachedAt: Date.now(), payload });
        return payload;
      }
    } catch {
      // Return last cached verified candles marked Stale if present, else explicit unavailable
    }

    if (cached?.payload?.candles?.length > 0) {
      return {
        ...cached.payload,
        isStale: true,
        unavailable: false,
      };
    }

    return {
      tradingPair: pair.symbol,
      interval: safeInterval,
      source: 'unavailable',
      isStale: false,
      unavailable: true,
      isFallback: false,
      candles: [],
    };
  }

  startFeed() {
    if (this.pollTimer) return;
    void this.refreshTickers(true);
    this.pollTimer = setInterval(() => {
      void this.refreshTickers(true);
    }, 10_000);
    if (this.pollTimer.unref) this.pollTimer.unref();
  }

  stopFeed() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}

export const marketDataService = new MarketDataService();
