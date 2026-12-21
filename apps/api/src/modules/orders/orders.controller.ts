import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  ConvertAssetsInput,
  ConvertAssetsSchema,
  CreateOrderInput,
  CreateOrderSchema,
} from '@visionx/shared';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { CurrentUser, RequestUser } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/auth.guards';
import { OrdersService } from './orders.service';

@ApiTags('Orders & Order Book')
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Get('book/:base/:quote')
  @ApiOperation({ summary: 'Get VISIONX internal live order book snapshot' })
  getBook(
    @Param('base') base: string,
    @Param('quote') quote: string,
    @Query('depth') depth?: string,
  ) {
    return this.ordersService.getOrderBook(
      `${base.toUpperCase()}/${quote.toUpperCase()}`,
      Number(depth) || 20,
    );
  }

  @Get('trades/:base/:quote')
  @ApiOperation({ summary: 'Get recent executed trades from VISIONX matching engine' })
  getPublicTrades(
    @Param('base') base: string,
    @Param('quote') quote: string,
    @Query('limit') limit?: string,
  ) {
    return this.ordersService.getRecentPublicTrades(
      `${base.toUpperCase()}/${quote.toUpperCase()}`,
      Number(limit) || 50,
    );
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Place a spot Market or Limit order' })
  placeOrder(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(CreateOrderSchema)) body: CreateOrderInput,
  ) {
    return this.ordersService.placeOrder(user.userId, body);
  }

  @Post('convert')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Atomically convert one asset into another via live order book routing',
  })
  convertAssets(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(ConvertAssetsSchema)) body: ConvertAssetsInput,
  ) {
    return this.ordersService.convertAssets(user.userId, body);
  }

  @Delete()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiQuery({ name: 'symbol', required: false })
  @ApiOperation({ summary: 'Cancel all open orders (optionally filtered by trading pair)' })
  cancelAllOpenOrders(
    @CurrentUser() user: RequestUser,
    @Query('symbol') symbol?: string,
  ) {
    return this.ordersService.cancelAllOpenOrders(user.userId, symbol);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Cancel an open or partially filled order and release locked funds' })
  cancelOrder(@CurrentUser() user: RequestUser, @Param('id') id: string) {
    return this.ordersService.cancelOrder(user.userId, id);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiQuery({ name: 'scope', required: false, enum: ['open', 'history', 'all'] })
  @ApiQuery({ name: 'symbol', required: false })
  @ApiOperation({ summary: 'List authenticated user open orders or order history' })
  listOrders(
    @CurrentUser() user: RequestUser,
    @Query('scope') scope?: 'open' | 'history' | 'all',
    @Query('symbol') symbol?: string,
  ) {
    return this.ordersService.listUserOrders(user.userId, { scope, symbol });
  }

  @Get('my-trades')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiQuery({ name: 'symbol', required: false })
  @ApiOperation({ summary: 'List authenticated user executed trade fills' })
  listMyTrades(@CurrentUser() user: RequestUser, @Query('symbol') symbol?: string) {
    return this.ordersService.listUserTrades(user.userId, symbol);
  }
}
