/**
 * The fetch every generated call goes through. The API wraps each JSON body
 * as { success, data }; generated calls resolve to { data, status, headers }
 * with that `data` unwrapped. A non-2xx status throws.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
  }
}

export async function meterFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  // one header set, case-insensitive: two spellings of content-type would join
  // into "application/json, application/json", which no body parser accepts
  const headers = new Headers(init.headers);
  if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  const response = await fetch(url, { ...init, headers });
  const body: unknown = response.headers.get('content-type')?.includes('json')
    ? await response.json()
    : await response.text();
  if (!response.ok) throw new ApiError(response.status, body);
  const data = body && typeof body === 'object' && 'data' in body ? body.data : body;
  return { data, status: response.status, headers: response.headers } as T;
}
