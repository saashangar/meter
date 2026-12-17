import { applyDecorators, createParamDecorator, SetMetadata } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { ApiSecurity } from '@nestjs/swagger';

export const IS_PUBLIC = 'auth:public';
export const IS_ADMIN = 'auth:admin';

/** No key needed. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Needs the admin key from the environment, not a customer key. */
export const AdminOnly = () =>
  applyDecorators(SetMetadata(IS_ADMIN, true), ApiSecurity('admin-key'));

/** Id of the customer that owns the API key on this request. */
export const CustomerId = createParamDecorator(
  (_: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest().customerId,
);
