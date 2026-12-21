import { Global, Module } from '@nestjs/common';
import { MatchingEngineService } from './matching-engine.service';

@Global()
@Module({
  providers: [MatchingEngineService],
  exports: [MatchingEngineService],
})
export class MatchingEngineModule {}
