import { Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { ExchangeEventsService } from '../../common/events/exchange-events.module';

@WebSocketGateway({
  cors: {
    origin: true,
    credentials: true,
  },
  namespace: '/ws',
})
export class RealtimeGateway
  implements OnGatewayConnection, OnModuleInit, OnModuleDestroy
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly unsubscribers: Array<() => void> = [];
  private sequence = 0;

  constructor(
    private readonly events: ExchangeEventsService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  private nextSeq(): number {
    this.sequence += 1;
    return this.sequence;
  }

  onModuleInit(): void {
    this.unsubscribers.push(
      this.events.on('market.ticker', ({ symbol, payload }) => {
        this.server?.to('public:tickers').emit('market:ticker', {
          seq: this.nextSeq(),
          symbol,
          data: payload,
        });
      }),
      this.events.on('market.orderbook', ({ symbol, payload }) => {
        this.server?.to(`orderbook:${symbol}`).emit('market:orderbook', {
          seq: this.nextSeq(),
          symbol,
          data: payload,
        });
      }),
      this.events.on('market.trade', ({ symbol, payload }) => {
        this.server?.to(`trades:${symbol}`).emit('market:trade', {
          seq: this.nextSeq(),
          symbol,
          data: payload,
        });
      }),
      this.events.on('user.order', ({ userId, payload }) => {
        this.server?.to(`user:${userId}`).emit('user:order', {
          seq: this.nextSeq(),
          data: payload,
        });
      }),
      this.events.on('user.balance', ({ userId, payload }) => {
        this.server?.to(`user:${userId}`).emit('user:balance', {
          seq: this.nextSeq(),
          data: payload,
        });
      }),
      this.events.on('user.notification', ({ userId, payload }) => {
        this.server?.to(`user:${userId}`).emit('user:notification', {
          seq: this.nextSeq(),
          data: payload,
        });
      }),
    );
  }

  onModuleDestroy(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    await client.join('public:tickers');

    const token =
      (client.handshake.auth?.token as string | undefined) ??
      client.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');

    if (token) {
      try {
        const payload = await this.jwtService.verifyAsync<{ sub: string }>(token, {
          secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
        });
        client.data.userId = payload.sub;
        await client.join(`user:${payload.sub}`);
      } catch {
        this.logger.debug(`Unauthenticated WebSocket connection ${client.id}`);
      }
    }
  }

  @SubscribeMessage('subscribe:pair')
  async handleSubscribePair(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { symbol?: string },
  ) {
    const symbol = body?.symbol?.toUpperCase();
    if (!symbol) return { ok: false };
    await client.join(`orderbook:${symbol}`);
    await client.join(`trades:${symbol}`);
    return { ok: true, symbol };
  }

  @SubscribeMessage('unsubscribe:pair')
  async handleUnsubscribePair(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { symbol?: string },
  ) {
    const symbol = body?.symbol?.toUpperCase();
    if (!symbol) return { ok: false };
    await client.leave(`orderbook:${symbol}`);
    await client.leave(`trades:${symbol}`);
    return { ok: true, symbol };
  }
}

@Module({
  providers: [RealtimeGateway],
  exports: [RealtimeGateway],
})
export class RealtimeModule {}
