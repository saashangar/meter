import { Module } from '@nestjs/common';
import { BrakeModule } from '../brake/brake.module';
import { CostModule } from '../cost/cost.module';
import { HooksModule } from '../hooks/hooks.module';
import { ConsoleController } from './console.controller';
import { ConsoleRepository } from './console.repository';

@Module({
  imports: [CostModule, BrakeModule, HooksModule],
  controllers: [ConsoleController],
  providers: [ConsoleRepository],
})
export class ConsoleModule {}
