import { Module } from '@nestjs/common';
import { CostModule } from '../cost/cost.module';
import { ConsoleController } from './console.controller';
import { ConsoleRepository } from './console.repository';

@Module({
  imports: [CostModule],
  controllers: [ConsoleController],
  providers: [ConsoleRepository],
})
export class ConsoleModule {}
