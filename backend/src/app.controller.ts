import { Controller, Get } from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { Public } from './auth/decorators';
import { UsageService } from './modules/usage/usage.service';

@Public()
@Controller('v1/healthcheck')
export class AppController {
  constructor(private readonly usageService: UsageService) {}
  @Get()
  @ApiOperation({ summary: 'Check health of services' })
  async healthCheck() {
    return await this.usageService.healthCheck();
  }
}
