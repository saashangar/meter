import {
  Body,
  Controller,
  Get,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Pay } from 'meter-core';
import { generateApiKey, hashApiKey } from '../../auth/api-key';
import { AdminOnly } from '../../auth/decorators';
import { CustomerRepository } from './customers.repository';
import { CreateCustomerDto } from './dto/index.dto';
import { CreatedCustomerView, CustomerView } from './dto/views.dto';

@ApiTags('Admin')
@AdminOnly()
@Controller('v1/admin/customers')
export class AdminController {
  constructor(private readonly customers: CustomerRepository) {}

  @Get()
  @ApiOperation({ summary: 'List customers' })
  @ApiOkResponse({ type: [CustomerView] })
  list(): Promise<CustomerView[]> {
    return this.customers.getAll();
  }

  @Post()
  @ApiOperation({ summary: 'Create a customer. The API key is shown once' })
  @ApiCreatedResponse({ type: CreatedCustomerView })
  async create(@Body() dto: CreateCustomerDto): Promise<CreatedCustomerView> {
    if (dto.plan && dto.pay) {
      throw new UnprocessableEntityException('Send plan or pay, not both');
    }
    const apiKey = generateApiKey();
    const customer = await this.customers.create(
      dto.name,
      dto.pay ? { pay: dto.pay as Pay } : { tier: dto.plan! },
      hashApiKey(apiKey),
      dto.agentId,
    );
    return { ...customer, apiKey };
  }
}
