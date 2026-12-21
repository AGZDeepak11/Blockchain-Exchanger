import { BadRequestException, Body, Controller, Get, Injectable, Module, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  ConversionReceiptDto,
  ExecuteExchangeInput,
  ExecuteExchangeSchema,
  ExchangerAssetDto,
  ExchangerHistoryItemDto,
  ExchangerNetworkDto,
  ExchangerQuoteDto,
  ExchangerQuoteQuery,
  ExchangerQuoteQuerySchema,
  MarketTickerDto,
  OrderBookLevelDto,
  OrderBookSnapshotDto,
  quantizeDown,
} from '@visionx/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../audit/audit.module';
import { CurrentUser, RequestUser } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/auth.guards';
import { MarketDataService } from '../market-data/market-data.service';
import { MatchingEngineService } from '../matching-engine/matching-engine.service';
import { OrdersModule } from '../orders/orders.module';
import { OrdersService } from '../orders/orders.service';

export interface ExchangerPairSpec {
  symbol: string;
  stepSize: string;
  minOrderQty: string;
  takerFeeRate: string;
}

export const EXCHANGER_SUPPORTED_ASSETS: ExchangerAssetDto[] = [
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

export function filterExchangerAssetCatalog(
  query = '',
  chainFilter = 'ALL',
): ExchangerAssetDto[] {
  const q = query.trim().toLowerCase();

  return EXCHANGER_SUPPORTED_ASSETS.map((asset) => {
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
  }).filter((item): item is ExchangerAssetDto => item !== null);
}

export function resolveExchangerNetwork(
  symbol: string,
  networkId?: string,
): ExchangerNetworkDto | null {
  const asset = EXCHANGER_SUPPORTED_ASSETS.find((a) => a.symbol === symbol.trim().toUpperCase());
  if (!asset) return null;
  if (!networkId) return asset.networks[0] ?? null;

  const normalized = networkId.trim().toUpperCase();
  return (
    asset.networks.find(
      (n) =>
        n.id.toUpperCase() === normalized ||
        n.shortName.toUpperCase() === normalized,
    ) ?? null
  );
}

function walkBidLevelsByQty(bids: OrderBookLevelDto[], qty: number) {
  let rem = qty;
  let filled = 0;
  let quoteTotal = 0;
  for (const level of bids) {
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

/**
 * Computes a server-side swap quote across direct or 2-leg USDT order-book routes.
 */
export function computeServerExchangeQuote(params: {
  fromAsset: string;
  toAsset: string;
  amount: string;
  slippagePct: number;
  pairs: ExchangerPairSpec[];
  booksBySymbol: Record<string, OrderBookSnapshotDto | undefined>;
  tickers: MarketTickerDto[];
  takerFeeRate?: number;
}): ExchangerQuoteDto {
  const fromAsset = params.fromAsset.trim().toUpperCase();
  const toAsset = params.toAsset.trim().toUpperCase();
  const amt = Number(params.amount);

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
      const walk = walkBidLevelsByQty(book.bids, sellQty);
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
    const w1 = walkBidLevelsByQty(book1.bids, sellQty);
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

@Injectable()
export class ExchangerService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ordersService: OrdersService,
    private readonly matchingEngine: MatchingEngineService,
    private readonly marketData: MarketDataService,
    private readonly audit: AuditService,
  ) {}

  listAssets(query?: string, chainFilter?: string): ExchangerAssetDto[] {
    return filterExchangerAssetCatalog(query ?? '', chainFilter ?? 'ALL');
  }

  async getQuote(query: ExchangerQuoteQuery): Promise<ExchangerQuoteDto> {
    const activePairs = await this.prisma.tradingPair.findMany({
      where: { status: 'ACTIVE' },
    });

    const pairSpecs: ExchangerPairSpec[] = activePairs.map((pair) => ({
      symbol: pair.symbol,
      stepSize: pair.stepSize.toFixed(),
      minOrderQty: pair.minOrderQty.toFixed(),
      takerFeeRate: pair.takerFeeRate.toFixed(),
    }));

    const booksBySymbol: Record<string, OrderBookSnapshotDto | undefined> = {};
    for (const pair of activePairs) {
      booksBySymbol[pair.symbol] = this.matchingEngine.getOrCreateBook(pair.symbol).getSnapshot(20);
    }

    const tickers = await this.marketData.getAllTickers();

    return computeServerExchangeQuote({
      fromAsset: query.fromAsset,
      toAsset: query.toAsset,
      amount: query.amount,
      slippagePct: query.slippagePct ?? 0.5,
      pairs: pairSpecs,
      booksBySymbol,
      tickers,
    });
  }

  async executeExchange(
    userId: string,
    input: ExecuteExchangeInput,
  ): Promise<ConversionReceiptDto> {
    const fromAsset = input.fromAsset.trim().toUpperCase();
    const toAsset = input.toAsset.trim().toUpperCase();

    const fromNet = resolveExchangerNetwork(fromAsset, input.fromNetwork);
    if (!fromNet) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_SOURCE_ASSET_OR_NETWORK',
        message: `Unsupported source asset (${fromAsset}) or network (${input.fromNetwork ?? 'default'})`,
      });
    }

    const toNet = resolveExchangerNetwork(toAsset, input.toNetwork);
    if (!toNet) {
      throw new BadRequestException({
        code: 'UNSUPPORTED_TARGET_ASSET_OR_NETWORK',
        message: `Unsupported target asset (${toAsset}) or network (${input.toNetwork ?? 'default'})`,
      });
    }

    const receipt = await this.ordersService.convertAssets(userId, {
      fromAsset,
      toAsset,
      amount: input.amount,
      minToAmount: input.minToAmount,
      idempotencyKey: input.idempotencyKey,
    });

    await this.audit.record({
      actorId: userId,
      action: 'EXCHANGER_SETTLEMENT',
      targetType: 'EXCHANGER',
      targetId: receipt.idempotencyKey,
      details: {
        fromAsset: receipt.fromAsset,
        toAsset: receipt.toAsset,
        fromAmountSpent: receipt.fromAmountSpent,
        toAmountReceived: receipt.toAmountReceived,
        effectiveRate: receipt.effectiveRate,
        routePath: receipt.routePath,
        fromNetwork: fromNet.label,
        toNetwork: toNet.label,
        slippagePct: input.slippagePct ?? null,
      },
    });

    return receipt;
  }

  async getHistory(userId: string, limit = 15): Promise<ExchangerHistoryItemDto[]> {
    const safeLimit = Math.min(Math.max(Number(limit) || 15, 1), 50);

    const settlements = await this.audit.listLogs({
      action: 'EXCHANGER_SETTLEMENT',
      actorId: userId,
      limit: safeLimit,
    });

    const rows =
      settlements.length > 0
        ? settlements
        : await this.audit.listLogs({
            action: 'ASSET_CONVERSION',
            actorId: userId,
            limit: safeLimit,
          });

    return rows.map((row) => {
      const details = (row.details ?? {}) as Record<string, unknown>;
      const fromAmountSpent = String(details.fromAmountSpent ?? '0');
      const toAmountReceived = String(details.toAmountReceived ?? '0');
      const fallbackRate =
        Number(fromAmountSpent) > 0 && Number(toAmountReceived) > 0
          ? (Number(toAmountReceived) / Number(fromAmountSpent)).toFixed(8)
          : '0';

      return {
        id: row.id,
        fromAsset: String(details.fromAsset ?? ''),
        toAsset: String(details.toAsset ?? ''),
        fromAmountSpent,
        toAmountReceived,
        effectiveRate: String(details.effectiveRate ?? fallbackRate),
        routePath: Array.isArray(details.routePath)
          ? details.routePath.map((step) => String(step))
          : [],
        fromNetwork: typeof details.fromNetwork === 'string' ? details.fromNetwork : null,
        toNetwork: typeof details.toNetwork === 'string' ? details.toNetwork : null,
        executedAt: row.createdAt,
      };
    });
  }
}

@ApiTags('Asset Exchanger')
@Controller('exchanger')
export class ExchangerController {
  constructor(private readonly exchangerService: ExchangerService) {}

  @Get('assets')
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'chain', required: false })
  @ApiOperation({ summary: 'List searchable coins and supported networks for the Asset Exchanger' })
  listAssets(@Query('q') q?: string, @Query('chain') chain?: string) {
    return this.exchangerService.listAssets(q, chain);
  }

  @Get('quote')
  @ApiOperation({ summary: 'Calculate a live order-book swap quote and min receive estimate' })
  getQuote(
    @Query(new ZodValidationPipe(ExchangerQuoteQuerySchema)) query: ExchangerQuoteQuery,
  ) {
    return this.exchangerService.getQuote(query);
  }

  @Post('exchange')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Execute an atomic coin/network exchange across Exchanger order books' })
  executeExchange(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(ExecuteExchangeSchema)) body: ExecuteExchangeInput,
  ) {
    return this.exchangerService.executeExchange(user.userId, body);
  }

  @Get('history')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiQuery({ name: 'limit', required: false })
  @ApiOperation({ summary: 'Fetch persisted exchanger swap settlements for the current user' })
  getHistory(@CurrentUser() user: RequestUser, @Query('limit') limit?: string) {
    return this.exchangerService.getHistory(user.userId, Number(limit) || 15);
  }
}

@Module({
  imports: [OrdersModule],
  controllers: [ExchangerController],
  providers: [ExchangerService],
  exports: [ExchangerService],
})
export class ExchangerModule {}
