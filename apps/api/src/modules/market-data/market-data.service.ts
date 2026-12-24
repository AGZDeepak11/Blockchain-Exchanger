import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CandleSeriesDto,
  MarketDataSource,
  MarketProviderId,
  MarketTickerDto,
  ReferenceSyncInput,
} from '@visionx/shared';
import WebSocket from 'ws';
import { ExchangeEventsService } from '../../common/events/exchange-events.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RedisService } from '../../common/redis/redis.service';
import { MatchingEngineService } from '../matching-engine/matching-engine.service';
import {
  DEFAULT_PAIR_CONFIGS,
  FetchLike,
  MarketProviderSnapshot,
  PairPrecisionConfig,
  SyntheticMarketEngine,
  deriveQuotePrecision,
  fetchBinanceCandles,
  fetchBinanceTickers,
  fetchBybitCandles,
  fetchBybitTickers,
  fetchCoinbaseCandles,
  fetchCoinbaseTickers,
  fetchKrakenCandles,
  fetchKrakenTickers,
  fetchOkxCandles,
  fetchOkxTickers,
  formatDecimalToPrecision,
  getProviderMeta,
  normalizeCandleInterval,
} from './market-data.providers';

const SYMBOL_TO_BINANCE: Record<string, string> = {
  'BTC/USDT': 'BTCUSDT',
  'ETH/USDT': 'ETHUSDT',
  'SOL/USDT': 'SOLUSDT',
};

const BINANCE_TO_SYMBOL: Record<string, string> = {
  BTCUSDT: 'BTC/USDT',
  ETHUSDT: 'ETH/USDT',
  SOLUSDT: 'SOL/USDT',
};

export interface ReferenceMeta {
  price: number;
  source: MarketDataSource;
  provider: MarketProviderId;
  isSynthetic: boolean;
}

@Injectable()
export class MarketDataService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketDataService.name);
  private readonly snapshots = new Map<string, MarketProviderSnapshot>();
  private readonly pairConfigs = new Map<string, PairPrecisionConfig>();
  private readonly internalLastPrices = new Map<string, string>();
  private readonly synthetic = new SyntheticMarketEngine();

  private sandboxLiquidityEnabled = true;
  private ws: WebSocket | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private syntheticTimer: NodeJS.Timeout | null = null;
  private unsubscribeTradeListener: (() => void) | null = null;
  private reconnectAttempt = 0;
  private destroyed = false;

  private readonly staleThresholdMs: number;
  private readonly clientSyncTtlMs = 60000;
  private externalProbeCooldownMs: number;
  private externalCooldownUntilMs = 0;
  private timeoutMs = 4500;
  private fetchFn: FetchLike = (input, init) => fetch(input, init);
  private nowFn: () => number = () => Date.now();
  private readonly lastAnchorShiftEmitMs = new Map<string, number>();

  private isSnapshotFresh(snap: MarketProviderSnapshot | undefined, nowMs: number): boolean {
    if (!snap || snap.isSynthetic) return false;
    const ttl = snap.sourceLabel.includes('LIVE BROWSER')
      ? this.clientSyncTtlMs
      : this.staleThresholdMs;
    return nowMs - snap.updatedAtMs <= ttl;
  }

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly events: ExchangeEventsService,
    @Optional() private readonly matchingEngine?: MatchingEngineService,
  ) {
    const rawStale = Number(this.configService.get<unknown>('MARKET_DATA_STALE_THRESHOLD_MS'));
    this.staleThresholdMs =
      Number.isFinite(rawStale) && rawStale > 0 ? rawStale : 15000;
    const isTest = this.configService.get<string>('NODE_ENV') === 'test';
    this.externalProbeCooldownMs = isTest ? 0 : 15000;
    for (const cfg of DEFAULT_PAIR_CONFIGS) {
      this.pairConfigs.set(cfg.symbol, cfg);
    }
  }

  configureProviders(opts: {
    fetchFn?: FetchLike;
    nowFn?: () => number;
    prng?: () => number;
    timeoutMs?: number;
    probeCooldownMs?: number;
  }): void {
    if (opts.fetchFn) this.fetchFn = opts.fetchFn;
    if (opts.nowFn) this.nowFn = opts.nowFn;
    if (opts.prng) this.synthetic.setPrng(opts.prng);
    if (opts.timeoutMs !== undefined) this.timeoutMs = opts.timeoutMs;
    if (opts.probeCooldownMs !== undefined) {
      this.externalProbeCooldownMs = opts.probeCooldownMs;
    }
  }

  setSandboxLiquidityEnabled(enabled: boolean): void {
    this.sandboxLiquidityEnabled = enabled;
  }

  isSandboxLiquidityEnabled(): boolean {
    return this.sandboxLiquidityEnabled;
  }

  async onModuleInit(): Promise<void> {
    this.unsubscribeTradeListener = this.events.on('market.trade', ({ symbol, payload }) => {
      const normalized = symbol.toUpperCase();
      const trade = payload as { price?: string } | undefined;
      if (trade?.price && Number(trade.price) > 0) {
        this.internalLastPrices.set(normalized, trade.price);
      }
    });

    await this.initializeSyntheticBaseline();

    if (this.configService.get<string>('NODE_ENV') === 'test') {
      return;
    }

    await this.refreshAllRestTickers();
    this.connectBinanceStream();
    this.pollTimer = setInterval(() => {
      void this.refreshAllRestTickers();
    }, 30000);
    this.syntheticTimer = setInterval(() => {
      void this.tickSyntheticMarket();
    }, 2500);
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.syntheticTimer) clearInterval(this.syntheticTimer);
    if (this.unsubscribeTradeListener) {
      this.unsubscribeTradeListener();
      this.unsubscribeTradeListener = null;
    }
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.close();
      this.ws = null;
    }
  }

  private async loadPairConfigs(): Promise<PairPrecisionConfig[]> {
    try {
      const rows = await this.prisma.tradingPair.findMany({
        orderBy: { symbol: 'asc' },
        select: { symbol: true, quotePrecision: true, tickSize: true },
      });

      if (rows && rows.length > 0) {
        const configs: PairPrecisionConfig[] = [];
        this.pairConfigs.clear();
        for (const r of rows) {
          const symbol = r.symbol.toUpperCase();
          const tickSize = r.tickSize ? r.tickSize.toFixed() : '0.01';
          const quotePrecision = deriveQuotePrecision(r.quotePrecision, tickSize);
          const cfg: PairPrecisionConfig = { symbol, quotePrecision, tickSize };
          this.pairConfigs.set(symbol, cfg);
          configs.push(cfg);
        }
        return configs;
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'DB unavailable';
      this.logger.warn(`Using default pair configs (DB lookup failed: ${msg})`);
    }

    return Array.from(this.pairConfigs.values());
  }

  private getPairConfig(symbol: string): PairPrecisionConfig {
    const normalized = symbol.toUpperCase();
    const existing = this.pairConfigs.get(normalized);
    if (existing) return existing;
    const fallback: PairPrecisionConfig = {
      symbol: normalized,
      quotePrecision: 2,
      tickSize: '0.01',
    };
    this.pairConfigs.set(normalized, fallback);
    return fallback;
  }

  private async loadLatestTradePrice(symbol: string): Promise<number | null> {
    try {
      const pair = await this.prisma.tradingPair.findUnique({
        where: { symbol: symbol.toUpperCase() },
        select: {
          trades: {
            orderBy: { executedAt: 'desc' },
            take: 1,
            select: { price: true },
          },
        },
      });
      const raw = pair?.trades?.[0]?.price?.toFixed();
      if (raw && Number(raw) > 0) {
        this.internalLastPrices.set(symbol.toUpperCase(), raw);
        return Number(raw);
      }
    } catch {
      // DB offline fallback
    }
    return null;
  }

  private async initializeSyntheticBaseline(): Promise<void> {
    const configs = await this.loadPairConfigs();
    const now = this.nowFn();

    for (const cfg of configs) {
      const seedPrice = await this.loadLatestTradePrice(cfg.symbol);
      if (!this.synthetic.hasPair(cfg.symbol)) {
        this.synthetic.ensurePairInitialized(cfg, now, seedPrice);
      }
      if (!this.snapshots.has(cfg.symbol)) {
        this.snapshots.set(cfg.symbol, this.synthetic.getSnapshot(cfg, now));
      }
    }
  }

  private ensureSnapshot(symbol: string): {
    config: PairPrecisionConfig;
    snapshot: MarketProviderSnapshot;
  } {
    const normalized = symbol.toUpperCase();
    const config = this.getPairConfig(normalized);
    const now = this.nowFn();
    let snap = this.snapshots.get(normalized);

    if (!snap || (!snap.isSynthetic && !this.isSnapshotFresh(snap, now))) {
      snap = this.synthetic.getSnapshot(config, now);
      this.snapshots.set(normalized, snap);
    }

    return { config, snapshot: snap };
  }

  async refreshAllRestTickers(): Promise<void> {
    const configs = await this.loadPairConfigs();
    if (configs.length === 0) return;

    const now = this.nowFn();
    const liveSnapshots = new Map<string, MarketProviderSnapshot>();
    let remaining = [...configs];

    // 1. BINANCE_PUBLIC
    try {
      const binance = await fetchBinanceTickers(remaining, this.fetchFn, now, this.timeoutMs);
      for (const [sym, snap] of binance.entries()) {
        liveSnapshots.set(sym, snap);
      }
      remaining = remaining.filter((c) => !liveSnapshots.has(c.symbol));
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      this.logger.warn(`Binance REST ticker fetch failed: ${msg}`);
    }

    // 2. COINBASE fallback
    if (remaining.length > 0) {
      try {
        const coinbase = await fetchCoinbaseTickers(remaining, this.fetchFn, now, this.timeoutMs);
        for (const [sym, snap] of coinbase.entries()) {
          liveSnapshots.set(sym, snap);
        }
        remaining = remaining.filter((c) => !liveSnapshots.has(c.symbol));
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(`Coinbase REST ticker fallback failed: ${msg}`);
      }
    }

    // 3. KRAKEN fallback
    if (remaining.length > 0) {
      try {
        const kraken = await fetchKrakenTickers(remaining, this.fetchFn, now, this.timeoutMs);
        for (const [sym, snap] of kraken.entries()) {
          liveSnapshots.set(sym, snap);
        }
        remaining = remaining.filter((c) => !liveSnapshots.has(c.symbol));
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(`Kraken REST ticker fallback failed: ${msg}`);
      }
    }

    // 4. OKX fallback
    if (remaining.length > 0) {
      try {
        const okx = await fetchOkxTickers(remaining, this.fetchFn, now, this.timeoutMs);
        for (const [sym, snap] of okx.entries()) {
          liveSnapshots.set(sym, snap);
        }
        remaining = remaining.filter((c) => !liveSnapshots.has(c.symbol));
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(`OKX REST ticker fallback failed: ${msg}`);
      }
    }

    // 5. BYBIT fallback
    if (remaining.length > 0) {
      try {
        const bybit = await fetchBybitTickers(remaining, this.fetchFn, now, this.timeoutMs);
        for (const [sym, snap] of bybit.entries()) {
          liveSnapshots.set(sym, snap);
        }
        remaining = remaining.filter((c) => !liveSnapshots.has(c.symbol));
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        this.logger.warn(`Bybit REST ticker fallback failed: ${msg}`);
      }
    }

    if (liveSnapshots.size > 0) {
      this.externalCooldownUntilMs = 0;
    } else {
      this.externalCooldownUntilMs = now + this.externalProbeCooldownMs;
    }

    // 4. Commit live or SYNTHETIC fallback per pair
    for (const cfg of configs) {
      let activeSnap = liveSnapshots.get(cfg.symbol);
      if (!activeSnap) {
        const prev = this.snapshots.get(cfg.symbol);
        if (prev && this.isSnapshotFresh(prev, now)) {
          activeSnap = prev;
        } else {
          activeSnap = this.synthetic.getSnapshot(cfg, now);
        }
      }

      this.snapshots.set(cfg.symbol, activeSnap);
      await this.cacheSnapshotSafely(cfg.symbol, activeSnap);
      const dto = this.buildTickerDtoSync(cfg, activeSnap, now);
      this.events.emit('market.ticker', { symbol: cfg.symbol, payload: dto });
    }
  }

  async tickSyntheticMarket(): Promise<void> {
    const configs = Array.from(this.pairConfigs.values());
    const now = this.nowFn();

    for (const cfg of configs) {
      const current = this.snapshots.get(cfg.symbol);
      if (this.isSnapshotFresh(current, now)) {
        continue;
      }

      const snap = this.synthetic.stepPair(cfg, now);
      this.snapshots.set(cfg.symbol, snap);
      await this.cacheSnapshotSafely(cfg.symbol, snap);
      const dto = this.buildTickerDtoSync(cfg, snap, now);
      this.events.emit('market.ticker', { symbol: cfg.symbol, payload: dto });
    }
  }

  private async cacheSnapshotSafely(
    symbol: string,
    snap: MarketProviderSnapshot,
  ): Promise<void> {
    try {
      await this.redis.setTransient(`ticker:${symbol}`, JSON.stringify(snap), 120);
    } catch {
      // Redis optional transient cache
    }
  }

  private connectBinanceStream(): void {
    if (this.destroyed) return;

    const streams = Object.values(SYMBOL_TO_BINANCE)
      .map((s) => `${s.toLowerCase()}@ticker`)
      .join('/');

    const wsHosts = [
      'wss://data-api.binance.vision/stream?streams=',
      'wss://stream.binance.com:9443/stream?streams=',
    ];
    const wsUrl = `${wsHosts[this.reconnectAttempt % wsHosts.length]}${streams}`;

    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.on('open', () => {
        this.reconnectAttempt = 0;
        this.logger.log('Connected to Binance public reference WebSocket stream');
      });

      socket.on('message', (rawData) => {
        try {
          const parsed = JSON.parse(rawData.toString()) as {
            data?: {
              s: string;
              c: string;
              o: string;
              h: string;
              l: string;
              p: string;
              P: string;
              v: string;
              q: string;
            };
          };
          const d = parsed.data;
          if (!d) return;
          const pairSymbol = BINANCE_TO_SYMBOL[d.s];
          if (!pairSymbol) return;
          const lastNum = Number(d.c);
          if (!Number.isFinite(lastNum) || lastNum <= 0) return;

          const config = this.getPairConfig(pairSymbol);
          const p = config.quotePrecision;
          const now = this.nowFn();
          const meta = getProviderMeta('BINANCE_PUBLIC');

          const snap: MarketProviderSnapshot = {
            symbol: pairSymbol,
            provider: 'BINANCE_PUBLIC',
            source: meta.source,
            sourceLabel: meta.sourceLabel,
            isSynthetic: false,
            lastPrice: formatDecimalToPrecision(d.c, p),
            openPrice24h: formatDecimalToPrecision(d.o, p),
            high24h: formatDecimalToPrecision(d.h, p),
            low24h: formatDecimalToPrecision(d.l, p),
            priceChange24h: formatDecimalToPrecision(d.p, p),
            priceChangePercent24h: formatDecimalToPrecision(d.P, 2),
            volume24h: formatDecimalToPrecision(d.v, 4, '0.0000'),
            quoteVolume24h: formatDecimalToPrecision(d.q, p),
            updatedAtMs: now,
          };

          this.externalCooldownUntilMs = 0;
          this.snapshots.set(pairSymbol, snap);
          const dto = this.buildTickerDtoSync(config, snap, now);
          this.events.emit('market.ticker', { symbol: pairSymbol, payload: dto });
        } catch {
          // Ignore malformed frame
        }
      });

      socket.on('error', () => {
        // Error handled by close reconnect
      });

      socket.on('close', () => {
        this.ws = null;
        if (this.destroyed) return;
        const delayMs = Math.min(30000, 1000 * Math.pow(2, this.reconnectAttempt));
        this.reconnectAttempt += 1;
        this.reconnectTimer = setTimeout(() => this.connectBinanceStream(), delayMs);
      });
    } catch {
      const delayMs = Math.min(30000, 1000 * Math.pow(2, this.reconnectAttempt));
      this.reconnectAttempt += 1;
      this.reconnectTimer = setTimeout(() => this.connectBinanceStream(), delayMs);
    }
  }

  private buildTickerDtoSync(
    config: PairPrecisionConfig,
    snap: MarketProviderSnapshot,
    nowMs = this.nowFn(),
  ): MarketTickerDto {
    const book = this.matchingEngine?.getBookSnapshot(config.symbol, 1);
    const bestBidRaw = book?.bids[0]?.price;
    const bestAskRaw = book?.asks[0]?.price;
    const bestBid = bestBidRaw
      ? formatDecimalToPrecision(bestBidRaw, config.quotePrecision)
      : null;
    const bestAsk = bestAskRaw
      ? formatDecimalToPrecision(bestAskRaw, config.quotePrecision)
      : null;

    const rawInternalLast = this.internalLastPrices.get(config.symbol) ?? null;
    const internalLastPrice = rawInternalLast
      ? formatDecimalToPrecision(rawInternalLast, config.quotePrecision)
      : null;

    const isStale = !snap.isSynthetic && nowMs - snap.updatedAtMs > this.staleThresholdMs;

    return {
      symbol: config.symbol,
      source: snap.source,
      sourceLabel: snap.sourceLabel,
      provider: snap.provider,
      isSynthetic: snap.isSynthetic,
      lastPrice: snap.lastPrice,
      openPrice24h: snap.openPrice24h,
      high24h: snap.high24h,
      low24h: snap.low24h,
      priceChange24h: snap.priceChange24h,
      priceChangePercent24h: snap.priceChangePercent24h,
      volume24h: snap.volume24h,
      quoteVolume24h: snap.quoteVolume24h,
      bestBid,
      bestAsk,
      internalLastPrice,
      isStale,
      updatedAt: new Date(snap.updatedAtMs).toISOString(),
    };
  }

  async getAllTickers(): Promise<MarketTickerDto[]> {
    const configs = await this.loadPairConfigs();
    const now = this.nowFn();
    const result: MarketTickerDto[] = [];

    for (const cfg of configs) {
      let snap = this.snapshots.get(cfg.symbol);
      if (!snap) {
        try {
          const cached = await this.redis.getTransient(`ticker:${cfg.symbol}`);
          if (cached) {
            const parsed = JSON.parse(cached) as MarketProviderSnapshot;
            if (parsed && Number(parsed.lastPrice) > 0) {
              snap = parsed;
              this.snapshots.set(cfg.symbol, snap);
            }
          }
        } catch {
          // Ignore cache error
        }
      }

      if (!snap || (!snap.isSynthetic && !this.isSnapshotFresh(snap, now))) {
        snap = this.synthetic.getSnapshot(cfg, now);
        this.snapshots.set(cfg.symbol, snap);
      }

      result.push(this.buildTickerDtoSync(cfg, snap, now));
    }

    return result;
  }

  async getTicker(symbol: string): Promise<MarketTickerDto> {
    await this.loadPairConfigs();
    const normalized = symbol.trim().toUpperCase();
    if (!this.internalLastPrices.has(normalized)) {
      await this.loadLatestTradePrice(normalized);
    }
    const { config, snapshot } = this.ensureSnapshot(normalized);
    return this.buildTickerDtoSync(config, snapshot, this.nowFn());
  }

  getReferencePriceNumber(symbol: string): number {
    const { snapshot } = this.ensureSnapshot(symbol);
    const val = Number(snapshot.lastPrice);
    if (Number.isFinite(val) && val > 0) {
      return val;
    }
    const config = this.getPairConfig(symbol);
    const fallback = this.synthetic.getSnapshot(config, this.nowFn());
    this.snapshots.set(config.symbol, fallback);
    return Number(fallback.lastPrice);
  }

  getReferenceMeta(symbol: string): ReferenceMeta {
    const { snapshot } = this.ensureSnapshot(symbol);
    const price = Number(snapshot.lastPrice);
    return {
      price: Number.isFinite(price) && price > 0 ? price : this.getReferencePriceNumber(symbol),
      source: snapshot.source,
      provider: snapshot.provider,
      isSynthetic: snapshot.isSynthetic,
    };
  }

  async getCandles(
    symbol: string,
    interval = '15m',
    limit = 150,
  ): Promise<CandleSeriesDto> {
    const normalized = symbol.trim().toUpperCase();
    const safeInterval = normalizeCandleInterval(interval);
    const safeLimit = Math.min(
      Math.max(Number.isFinite(limit) ? Math.floor(limit) : 150, 10),
      500,
    );

    const config = this.getPairConfig(normalized);
    const now = this.nowFn();

    if (now >= this.externalCooldownUntilMs) {
      try {
        const binance = await fetchBinanceCandles(
          normalized,
          safeInterval,
          safeLimit,
          this.fetchFn,
          this.timeoutMs,
        );
        if (binance && binance.candles.length > 0) {
          this.externalCooldownUntilMs = 0;
          return {
            symbol: normalized,
            interval: safeInterval,
            source: binance.source,
            sourceLabel: binance.sourceLabel,
            provider: binance.provider,
            isSynthetic: false,
            candles: binance.candles,
          };
        }
      } catch {
        // Fall through to Coinbase
      }

      try {
        const coinbase = await fetchCoinbaseCandles(
          normalized,
          safeInterval,
          safeLimit,
          this.fetchFn,
          this.timeoutMs,
        );
        if (coinbase && coinbase.candles.length > 0) {
          this.externalCooldownUntilMs = 0;
          return {
            symbol: normalized,
            interval: safeInterval,
            source: coinbase.source,
            sourceLabel: coinbase.sourceLabel,
            provider: coinbase.provider,
            isSynthetic: false,
            candles: coinbase.candles,
          };
        }
      } catch {
        // Fall through to Kraken
      }

      try {
        const kraken = await fetchKrakenCandles(
          normalized,
          safeInterval,
          safeLimit,
          this.fetchFn,
          this.timeoutMs,
        );
        if (kraken && kraken.candles.length > 0) {
          this.externalCooldownUntilMs = 0;
          return {
            symbol: normalized,
            interval: safeInterval,
            source: kraken.source,
            sourceLabel: kraken.sourceLabel,
            provider: kraken.provider,
            isSynthetic: false,
            candles: kraken.candles,
          };
        }
      } catch {
        // Fall through to OKX
      }

      try {
        const okx = await fetchOkxCandles(
          normalized,
          safeInterval,
          safeLimit,
          this.fetchFn,
          this.timeoutMs,
        );
        if (okx && okx.candles.length > 0) {
          this.externalCooldownUntilMs = 0;
          return {
            symbol: normalized,
            interval: safeInterval,
            source: okx.source,
            sourceLabel: okx.sourceLabel,
            provider: okx.provider,
            isSynthetic: false,
            candles: okx.candles,
          };
        }
      } catch {
        // Fall through to Bybit
      }

      try {
        const bybit = await fetchBybitCandles(
          normalized,
          safeInterval,
          safeLimit,
          this.fetchFn,
          this.timeoutMs,
        );
        if (bybit && bybit.candles.length > 0) {
          this.externalCooldownUntilMs = 0;
          return {
            symbol: normalized,
            interval: safeInterval,
            source: bybit.source,
            sourceLabel: bybit.sourceLabel,
            provider: bybit.provider,
            isSynthetic: false,
            candles: bybit.candles,
          };
        }
      } catch {
        // Fall through to Synthetic
      }

      this.externalCooldownUntilMs = now + this.externalProbeCooldownMs;
    }

    const synth = this.synthetic.getCandles(config, safeInterval, safeLimit, now);
    return {
      symbol: normalized,
      interval: safeInterval,
      source: synth.source,
      sourceLabel: synth.sourceLabel,
      provider: synth.provider,
      isSynthetic: true,
      candles: synth.candles,
    };
  }

  /**
   * Dev-gated reference price sync from an authenticated/live browser stream when
   * the backend process cannot reach external exchanges directly.
   */
  async applyClientReferenceAnchor(
    input: ReferenceSyncInput,
  ): Promise<{ synced: boolean; ticker: MarketTickerDto }> {
    const symbol = input.symbol.trim().toUpperCase();
    const allowSync =
      this.configService.get<string>('ALLOW_CLIENT_REFERENCE_ANCHOR') === 'true' &&
      this.configService.get<string>('NODE_ENV') !== 'production';

    if (!allowSync) {
      return { synced: false, ticker: await this.getTicker(symbol) };
    }

    await this.loadPairConfigs();
    const config = this.getPairConfig(symbol);
    const p = config.quotePrecision;
    const now = this.nowFn();
    const prev = this.snapshots.get(symbol);
    const prevPriceNum = prev ? Number(prev.lastPrice) : 0;

    const lastNum = input.lastPrice;
    const openNum = input.openPrice24h && input.openPrice24h > 0 ? input.openPrice24h : lastNum;
    const highNum = input.high24h && input.high24h > 0 ? Math.max(input.high24h, lastNum) : lastNum;
    const lowNum = input.low24h && input.low24h > 0 ? Math.min(input.low24h, lastNum) : lastNum;
    const volNum = input.volume24h ?? 0;
    const quoteVolNum = input.quoteVolume24h ?? volNum * lastNum;
    const changeNum = lastNum - openNum;
    const changePctNum = openNum > 0 ? (changeNum / openNum) * 100 : 0;

    const snap: MarketProviderSnapshot = {
      symbol,
      provider: input.provider,
      source: MarketDataSource.EXTERNAL_REFERENCE,
      sourceLabel: `EXTERNAL_REFERENCE (${input.provider} · LIVE BROWSER)`,
      isSynthetic: false,
      lastPrice: formatDecimalToPrecision(lastNum, p),
      openPrice24h: formatDecimalToPrecision(openNum, p),
      high24h: formatDecimalToPrecision(highNum, p),
      low24h: formatDecimalToPrecision(lowNum, p),
      priceChange24h: formatDecimalToPrecision(changeNum, p),
      priceChangePercent24h: formatDecimalToPrecision(changePctNum, 2),
      volume24h: formatDecimalToPrecision(volNum, 4, '0.0000'),
      quoteVolume24h: formatDecimalToPrecision(quoteVolNum, p),
      updatedAtMs: now,
    };

    this.snapshots.set(symbol, snap);
    this.synthetic.alignAnchor(config, now, lastNum);
    await this.cacheSnapshotSafely(symbol, snap);
    const dto = this.buildTickerDtoSync(config, snap, now);
    this.events.emit('market.ticker', { symbol, payload: dto });

    const shiftRatio =
      prevPriceNum > 0 ? Math.abs(lastNum - prevPriceNum) / prevPriceNum : 1;
    const lastEmit = this.lastAnchorShiftEmitMs.get(symbol) ?? 0;
    if (shiftRatio >= 0.0025 && now - lastEmit >= 5000) {
      this.lastAnchorShiftEmitMs.set(symbol, now);
      this.events.emit('market.anchor_shifted', { symbol, price: lastNum });
    }

    return { synced: true, ticker: dto };
  }

  /**
   * Server-side cached DeFiLlama verified pools proxy (5-minute TTL).
   * Compresses ~12 MB raw 18k-pool upstream response into a ~25 KB Top-150 JSON slice.
   */
  async getLiquidityPools(): Promise<{
    source: 'DEFILLAMA_YIELDS';
    cached: boolean;
    updatedAt: string;
    pools: Array<Record<string, unknown>>;
  }> {
    const cacheKey = 'markets:defillama-pools:v1';
    const hit = await this.redis.getTransient(cacheKey);
    if (hit) {
      try {
        const parsed = JSON.parse(hit) as {
          updatedAt: string;
          pools: Array<Record<string, unknown>>;
        };
        if (Array.isArray(parsed.pools)) {
          return {
            source: 'DEFILLAMA_YIELDS',
            cached: true,
            updatedAt: parsed.updatedAt,
            pools: parsed.pools,
          };
        }
      } catch {
        // corrupt cache entry, refetch below
      }
    }

    const MAJOR_PROJECTS = new Set([
      'uniswap-v3',
      'aave-v3',
      'lido',
      'curve-dex',
      'pancakeswap-amm-v3',
      'compound-v3',
      'raydium-amm',
      'aerodrome-slipstream',
      'pendle',
      'sky-lending',
      'spark',
      'morpho-blue',
      'jito',
    ]);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await this.fetchFn('https://yields.llama.fi/pools', {
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = (await res.json()) as {
        data?: Array<{
          pool: string;
          chain: string;
          project: string;
          symbol: string;
          tvlUsd: number;
          apy: number;
          apyBase: number | null;
          apyReward: number | null;
          apyMean30d: number | null;
          stablecoin: boolean;
          ilRisk: string;
          exposure: string;
          volumeUsd1d: number | null;
        }>;
      };
      const rows = Array.isArray(payload.data) ? payload.data : [];
      const pools = rows
        .filter(
          (p) =>
            p &&
            Number.isFinite(p.tvlUsd) &&
            p.tvlUsd >= 5_000_000 &&
            Number.isFinite(p.apy) &&
            p.apy >= 0 &&
            p.apy <= 500,
        )
        .sort((a, b) => {
          const aMajor = MAJOR_PROJECTS.has(a.project) ? 1 : 0;
          const bMajor = MAJOR_PROJECTS.has(b.project) ? 1 : 0;
          if (aMajor !== bMajor) return bMajor - aMajor;
          return b.tvlUsd - a.tvlUsd;
        })
        .slice(0, 150)
        .map((p) => ({
          pool: p.pool,
          chain: p.chain,
          project: p.project,
          symbol: p.symbol,
          tvlUsd: p.tvlUsd,
          apy: p.apy,
          apyBase: p.apyBase ?? null,
          apyReward: p.apyReward ?? null,
          apyMean30d: p.apyMean30d ?? null,
          stablecoin: Boolean(p.stablecoin),
          ilRisk: String(p.ilRisk ?? 'unknown'),
          exposure: String(p.exposure ?? 'single'),
          volumeUsd1d: p.volumeUsd1d ?? null,
        }));

      const updatedAt = new Date().toISOString();
      await this.redis.setTransient(cacheKey, JSON.stringify({ updatedAt, pools }), 300);
      return {
        source: 'DEFILLAMA_YIELDS',
        cached: false,
        updatedAt,
        pools,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Upstream timeout';
      this.logger.warn(`DeFiLlama yields proxy failed: ${msg}`);
      throw new ServiceUnavailableException({
        code: 'YIELDS_FEED_UNAVAILABLE',
        message: 'Verified on-chain yields feed is temporarily unavailable.',
      });
    } finally {
      clearTimeout(timer);
    }
  }
}
