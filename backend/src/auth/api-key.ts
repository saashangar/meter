import { createHash, randomBytes, timingSafeEqual } from 'crypto';

// Keys are long random strings, so a fast hash is enough to store them.
export const hashApiKey = (key: string) =>
  createHash('sha256').update(key).digest('hex');

export const generateApiKey = () => `mk_${randomBytes(24).toString('hex')}`;

export const sameKey = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(hashApiKey(a)), Buffer.from(hashApiKey(b)));

export const LOCAL_ADMIN_KEY = 'local-admin-key';
export const LOCAL_HOOK_SECRET = 'local-hook-secret';

/** Refuse to run in production with missing or published local keys. */
export function assertSafeKeys(env = process.env) {
  if (!env.ADMIN_API_KEY) throw new Error('Set ADMIN_API_KEY');
  if (!env.HOOK_SECRET) throw new Error('Set HOOK_SECRET');
  if (!env.HOOK_PRIVATE_HOSTS)
    throw new Error('Set HOOK_PRIVATE_HOSTS (host names, or none)');
  if (env.NODE_ENV !== 'production') return;
  if (env.ADMIN_API_KEY === LOCAL_ADMIN_KEY) {
    throw new Error('Set ADMIN_API_KEY to a private value in production');
  }
  if (env.HOOK_SECRET === LOCAL_HOOK_SECRET || env.HOOK_SECRET.length < 24) {
    throw new Error(
      'Set HOOK_SECRET to a private value of 24 characters or more in production',
    );
  }
  if (env.SEED_DEMO !== 'false') {
    throw new Error('Set SEED_DEMO=false in production');
  }
}
