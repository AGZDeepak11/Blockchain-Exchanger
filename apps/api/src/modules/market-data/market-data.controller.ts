import { Body, Controller, Get, Header, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  CandleSeriesDto,
  MarketTickerDto,
  ReferenceSyncInput,
  ReferenceSyncSchema,
} from '@visionx/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { MarketDataService } from './market-data.service';

@ApiTags('Market Data (Multi-Provider & Synthetic Fallback)')
@Controller('markets')
export class MarketDataController {
  constructor(private readonly marketDataService: MarketDataService) {}

  @Get('tickers')
  @Header('Cache-Control', 'public, max-age=5, stale-while-revalidate=10')
  @ApiOperation({
    summary:
      'Get reference tickers (Binance -> Coinbase -> Kraken -> OKX -> Bybit -> Synthetic) and internal best bid/ask for all pairs',
  })
  getAllTickers(): Promise<MarketTickerDto[]> {
    return this.marketDataService.getAllTickers();
  }

  @Get('tickers/:base/:quote')
  @Header('Cache-Control', 'public, max-age=5, stale-while-revalidate=10')
  @ApiOperation({ summary: 'Get ticker for a specific trading pair' })
  getPairTicker(
    @Param('base') base: string,
    @Param('quote') quote: string,
  ): Promise<MarketTickerDto> {
    return this.marketDataService.getTicker(`${base.toUpperCase()}/${quote.toUpperCase()}`);
  }

  @Get('candles/:base/:quote')
  @Header('Cache-Control', 'public, max-age=10, stale-while-revalidate=20')
  @ApiOperation({
    summary:
      'Get OHLCV candlesticks (Binance -> Coinbase -> Kraken -> OKX -> Bybit -> Synthetic fallback) for chart display',
  })
  @ApiQuery({ name: 'interval', required: false, example: '15m' })
  @ApiQuery({ name: 'limit', required: false, example: 150 })
  getCandles(
    @Param('base') base: string,
    @Param('quote') quote: string,
    @Query('interval') interval = '15m',
    @Query('limit') limit = '150',
  ): Promise<CandleSeriesDto> {
    const parsedLimit = Number(limit);
    return this.marketDataService.getCandles(
      `${base.toUpperCase()}/${quote.toUpperCase()}`,
      interval,
      Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 150,
    );
  }

  @Get('liquidity-pools')
  @Header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120')
  @ApiOperation({
    summary: 'Get server-cached Top 150 verified DeFiLlama liquidity pools (>= $5M TVL)',
  })
  getLiquidityPools() {
    return this.marketDataService.getLiquidityPools();
  }

  @Post('reference-sync')
  @ApiOperation({
    summary:
      'Dev-gated external reference anchor sync from live browser market feed when backend outbound TCP is sandboxed',
  })
  syncReferenceAnchor(
    @Body(new ZodValidationPipe(ReferenceSyncSchema)) body: ReferenceSyncInput,
  ): Promise<{ synced: boolean; ticker: MarketTickerDto }> {
    return this.marketDataService.applyClientReferenceAnchor(body);
  }
}
