// Calls a running backend, which writes to its Postgres. TEST_API_URL ends in /api/v1.
function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable ${name}`);
  return value;
}

const BASE = required('TEST_API_URL');

export const admin = { 'x-admin-key': required('ADMIN_API_KEY') };

export async function call(
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: unknown,
) {
  const response = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json')
    ? JSON.parse(text)
    : undefined;
  return { status: response.status, data: json?.data, text };
}

export async function newCustomer(plan = 'BASIC') {
  const { data } = await call('POST', '/admin/customers', admin, {
    name: `test ${Date.now()} ${Math.random().toString(36).slice(2)}`,
    plan,
  });
  return { id: data.id as string, key: { 'x-api-key': data.apiKey as string } };
}
