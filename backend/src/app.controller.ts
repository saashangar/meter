import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from './auth/decorators';
import { HealthCheckResponse } from './modules/usage/dto/index.dto';
import { UsageService } from './modules/usage/usage.service';

@ApiTags('Health')
@Public()
@Controller('v1/healthcheck')
export class AppController {
  constructor(private readonly usageService: UsageService) {}
  @Get()
  @ApiOperation({ summary: 'Check health of services' })
  @ApiOkResponse({ type: HealthCheckResponse })
  async healthCheck(): Promise<HealthCheckResponse> {
    return await this.usageService.healthCheck();
  }
}
