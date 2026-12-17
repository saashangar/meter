import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminOnly } from '../../auth/decorators';
import {
  AgentView,
  CreateAgentDto,
  CreatePlanDto,
  PlanView,
} from '../usage/dto/views.dto';
import { AgentsRepository } from './agents.repository';

@ApiTags('Agents')
@AdminOnly()
@Controller('v1/admin/agents')
export class AgentsController {
  constructor(private readonly agents: AgentsRepository) {}

  @Get()
  @ApiOperation({ summary: 'List agents' })
  @ApiOkResponse({ type: [AgentView] })
  list(): Promise<AgentView[]> {
    return this.agents.list();
  }

  @Post()
  @ApiOperation({ summary: 'Add an agent' })
  @ApiCreatedResponse({ type: AgentView })
  create(@Body() dto: CreateAgentDto): Promise<AgentView> {
    return this.agents.create(dto);
  }

  @Get(':agentId/plans')
  @ApiOperation({ summary: "List an agent's plans" })
  @ApiOkResponse({ type: [PlanView] })
  plans(@Param('agentId', ParseUUIDPipe) agentId: string): Promise<PlanView[]> {
    return this.agents.plans(agentId);
  }

  @Post(':agentId/plans')
  @ApiOperation({
    summary: 'Add a plan to an agent',
    description:
      'Monthly (a fee), pay as you go (a rate) or both (a fee with included units and a rate).',
  })
  @ApiCreatedResponse({ type: PlanView })
  createPlan(
    @Param('agentId', ParseUUIDPipe) agentId: string,
    @Body() dto: CreatePlanDto,
  ): Promise<PlanView> {
    return this.agents.createPlan(agentId, dto);
  }
}
