import { Module } from '@nestjs/common';
import { HuntsController } from './hunts.controller.js';
import { HuntsService } from './hunts.service.js';
import { HuntAuthoringService } from './services/hunt-authoring.service.js';
import { HuntPlayService } from './services/hunt-play.service.js';
import { HuntReportingService } from './services/hunt-reporting.service.js';
import { HuntRouteService } from './services/hunt-route.service.js';
import { HuntGateService } from './services/hunt-gate.service.js';
import { HuntScoringService } from './services/hunt-scoring.service.js';
import { PhotoStorageService } from './services/photo-storage.service.js';

@Module({
  controllers: [HuntsController],
  providers: [
    HuntsService,
    HuntAuthoringService,
    HuntPlayService,
    HuntReportingService,
    HuntRouteService,
    HuntGateService,
    HuntScoringService,
    PhotoStorageService,
  ],
  exports: [HuntsService],
})
export class HuntsModule {}