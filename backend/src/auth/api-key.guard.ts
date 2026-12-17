import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CustomerRepository } from '../modules/usage/customers.repository';
import { requireEnv } from '../env';
import { hashApiKey, sameKey } from './api-key';
import { IS_ADMIN, IS_PUBLIC } from './decorators';

/** Applied to every route, so a new route is protected unless marked. */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly customers: CustomerRepository,
  ) {}

  async canActivate(context: ExecutionContext) {
    const flag = (key: string) =>
      this.reflector.getAllAndOverride<boolean>(key, [
        context.getHandler(),
        context.getClass(),
      ]);
    if (flag(IS_PUBLIC)) return true;

    const request = context.switchToHttp().getRequest();

    if (flag(IS_ADMIN)) {
      const key = request.headers['x-admin-key'];
      const expected = requireEnv('ADMIN_API_KEY');
      if (typeof key === 'string' && sameKey(key, expected)) {
        return true;
      }
      throw new UnauthorizedException('Missing or invalid admin key');
    }

    const key = request.headers['x-api-key'];
    const customer =
      typeof key === 'string' && key
        ? await this.customers.findByApiKeyHash(hashApiKey(key))
        : undefined;
    if (!customer) {
      throw new UnauthorizedException('Missing or invalid API key');
    }
    request.customerId = customer.id;
    return true;
  }
}
