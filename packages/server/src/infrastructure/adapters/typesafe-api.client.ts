import { JevApiError, type JevPort, type JevRequest, type JevResponse } from '../../factory/jev.port.js';

const BASE = 'https://api.typesafe.ai/v1';
const TIMEOUT_MS = 60_000;

/** Seconds, or an HTTP date, as a `retry-after` header gives it. */
export function retryAfterMs(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const s = Number(header);
  if (Number.isFinite(s)) return Math.max(0, s * 1000);
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/**
 * The TypeSafe HTTP API (Jev): `POST /v1/systemone` for decisions, `GET /v1/models` to list models and check a key.
 * An error carries the HTTP status and never the key; the body of a refusal is quoted, cut short.
 */
export class TypeSafeApiClient implements JevPort {
  constructor(private readonly fetchFn: typeof fetch = fetch, private readonly base = BASE) {}

  private async call(key: string, path: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.base}${path}`, { ...init, headers: { Authorization: `Bearer ${key}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new JevApiError(`Jev could not be reached (${err instanceof Error ? err.name : 'network'})`, 0);
    }
    if (!res.ok) {
      const said = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300);
      const what = res.status === 401 || res.status === 403 ? 'Jev refused the key' : res.status === 429 ? 'Jev is rate limited' : `Jev answered ${res.status}`;
      throw new JevApiError(said ? `${what}: ${said}` : what, res.status, retryAfterMs(res.headers.get('retry-after')));
    }
    try { return await res.json(); } catch { throw new JevApiError('Jev answered something that is not JSON', res.status); }
  }

  async decide(key: string, request: JevRequest, options: { long?: boolean } = {}): Promise<JevResponse> {
    const body = await this.call(key, '/systemone', {
      method: 'POST', body: JSON.stringify(request),
      headers: { 'Content-Type': 'application/json', ...(options.long ? { 'TypeSafe-Danger-Zone-Long-Context': 'true' } : {}) },
    }) as { model?: unknown; answers?: unknown; usage?: { input_tokens?: unknown } };
    if (!body || typeof body.answers !== 'object' || body.answers === null) throw new JevApiError('Jev answered without answers', 200);
    return { model: typeof body.model === 'string' ? body.model : request.model, answers: body.answers as Record<string, unknown>, inputTokens: Number(body.usage?.input_tokens) || 0 };
  }

  async models(key: string): Promise<string[]> {
    const body = await this.call(key, '/models', { method: 'GET' }) as { models?: { name?: unknown }[] };
    return (Array.isArray(body?.models) ? body.models : []).map((m) => (typeof m?.name === 'string' ? m.name : '')).filter(Boolean);
  }
}
