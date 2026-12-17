import type { APIRequestContext, Page } from '@playwright/test';

const key = process.env.ADMIN_API_KEY;
if (!key) throw new Error('Missing required environment variable ADMIN_API_KEY');
export const adminKey = key;

/** Open the dashboard already signed in, as the sign-in screen would leave it. */
export async function signedIn(page: Page) {
  await page.addInitScript((k) => sessionStorage.setItem('meter-admin-key', k), adminKey);
}

export const thisMonth = () => new Date().toISOString().slice(0, 7);

/** The seeded demo customer's row in Needs you, read from the API. */
export async function needOf(request: APIRequestContext, name: string) {
  const res = await request.get(`/api/v1/admin/needs?month=${thisMonth()}`, { headers: { 'x-admin-key': adminKey } });
  const body = await res.json();
  return body.data.needs.find((n: { customerName: string }) => n.customerName === name);
}
