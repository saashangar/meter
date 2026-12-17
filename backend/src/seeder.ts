// src/seeder.ts
import { CommandFactory } from 'nest-commander';
import { assertSafeKeys } from './auth/api-key';
import { SeederModule } from './modules/seed/seeder.module';

async function bootstrap() {
  assertSafeKeys();
  await CommandFactory.run(SeederModule, ['warn', 'error']);
}

void bootstrap();
