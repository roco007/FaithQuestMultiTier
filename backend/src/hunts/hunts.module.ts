import { Module } from '@nestjs/common';
import { HuntsController } from './hunts.controller.js';
import { HuntsService } from './hunts.service.js';
import { HuntRouteService } from './services/hunt-route.service.js';
import { HuntGateService } from './services/hunt-gate.service.js';
import { HuntScoringService } from './services/hunt-scoring.service.js';
import { PhotoStorageService } from './services/photo-storage.service.js';

@Module({
  controllers: [HuntsController],
  providers: [
    HuntsService,
    HuntRouteService,
    HuntGateService,
    HuntScoringService,
    PhotoStorageService,
  ],
  exports: [HuntsService],
})
export class HuntsModule {}