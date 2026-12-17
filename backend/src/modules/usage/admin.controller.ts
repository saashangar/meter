import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { generateApiKey, hashApiKey } from '../../auth/api-key';
import { AdminOnly } from '../../auth/decorators';
import { CustomerRepository } from './customers.repository';
import { CreateCustomerDto } from './dto/index.dto';

@ApiTags('Admin')
@AdminOnly()
@Controller('v1/admin/customers')
export class AdminController {
  constructor(private readonly customers: CustomerRepository) {}

  @Get()
  @ApiOperation({ summary: 'List customers' })
  list() {
    return this.customers.getAll();
  }

  @Post()
  @ApiOperation({ summary: 'Create a customer. The API key is shown once' })
  async create(@Body() dto: CreateCustomerDto) {
    const apiKey = generateApiKey();
    const customer = await this.customers.create(
      dto.name,
      dto.plan,
      hashApiKey(apiKey),
    );
    return { ...customer, apiKey };
  }
}
