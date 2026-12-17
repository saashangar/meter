// Calls the running server, which writes to the compose Postgres.
const BASE = process.env.TEST_API_URL || 'http://127.0.0.1:8080/api/v1';

export const admin = { 'x-admin-key': process.env.ADMIN_API_KEY as string };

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
