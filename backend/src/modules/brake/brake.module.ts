import { Module } from '@nestjs/common';
import { HooksModule } from '../hooks/hooks.module';
import { BrakeController, CheckController } from './brake.controller';
import { BrakeRepository } from './brake.repository';
import { BrakeService } from './brake.service';
import { LeversService } from './levers.service';

@Module({
  imports: [HooksModule],
  controllers: [CheckController, BrakeController],
  providers: [BrakeRepository, BrakeService, LeversService],
  exports: [BrakeService, BrakeRepository, LeversService],
})
export class BrakeModule {}
