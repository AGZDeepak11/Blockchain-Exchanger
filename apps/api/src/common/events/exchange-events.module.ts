import { EventEmitter } from 'node:events';
import { Global, Injectable, Module } from '@nestjs/common';

export interface ExchangeEventMap {
  'market.ticker': { symbol: string; payload: unknown };
  'market.orderbook': { symbol: string; payload: unknown };
  'market.trade': { symbol: string; payload: unknown };
  'market.anchor_shifted': { symbol: string; price: number };
  'user.order': { userId: string; payload: unknown };
  'user.balance': { userId: string; payload: unknown };
  'user.notification': { userId: string; payload: unknown };
}

@Injectable()
export class ExchangeEventsService {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit<K extends keyof ExchangeEventMap>(event: K, data: ExchangeEventMap[K]): void {
    this.emitter.emit(event, data);
  }

  on<K extends keyof ExchangeEventMap>(
    event: K,
    listener: (data: ExchangeEventMap[K]) => void,
  ): () => void {
    this.emitter.on(event, listener);
    return () => {
      this.emitter.off(event, listener);
    };
  }
}

@Global()
@Module({
  providers: [ExchangeEventsService],
  exports: [ExchangeEventsService],
})
export class ExchangeEventsModule {}
