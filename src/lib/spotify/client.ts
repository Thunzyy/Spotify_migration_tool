export const API_BASE = 'https://api.spotify.com/v1/';

export type Query = Record<string, string | number | undefined>;

export class SpotifyApiError extends Error {
  status: number;
  body?: unknown;

  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = 'SpotifyApiError';
    this.status = status;
    this.body = body;
  }
}

export type TokenProvider = (opts?: { forceRefresh?: boolean }) => Promise<string>;

export interface SpotifyClient {
  get<T>(path: string, query?: Query): Promise<T>;
  put<T = void>(path: string, opts?: { query?: Query; body?: unknown }): Promise<T>;
  post<T>(path: string, opts?: { query?: Query; body?: unknown }): Promise<T>;
}

export interface CreateClientOptions {
  getToken: TokenProvider;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Shared cooldown deadline, including after reload. */
  waitUntil?: () => number;
  /** Called before waiting out a 429, with the wait Spotify asked for. */
  onRateLimit?: (waitMs: number) => void;
  /** A cancellable background job can outlive a long series of 429s. */
  waitForCapacity?: boolean;
  /** Shared by every client: until when a spent quota blocks all calls (epoch ms). */
  gate?: QuotaGate;
  now?: () => number;
}

export type QuotaGate = { until(): number; block(untilMs: number): void };

const QUOTA_BODY = { error: { status: 429, message: 'Quota exceeded', reason: 'QUOTA_EXCEEDED' } };

const MAX_RATE_LIMIT_TRIES = 10;
const SERVER_ERROR_BACKOFF_MS = [500, 1000, 2000];

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function buildUrl(path: string, query?: Query): string {
  const base = /^https?:\/\//i.test(path) ? path : API_BASE + path.replace(/^\/+/, '');
  if (!query) return base;
  const params = Object.entries(query)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  if (!params.length) return base;
  return base + (base.includes('?') ? '&' : '?') + params.join('&');
}

function parseBody(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function errorMessage(status: number, body: unknown): string {
  if (body && typeof body === 'object') {
    const b = body as { error?: unknown; error_description?: unknown; message?: unknown };
    if (b.error && typeof b.error === 'object') {
      const m = (b.error as { message?: unknown }).message;
      if (typeof m === 'string' && m) return m;
    }
    if (typeof b.error_description === 'string' && b.error_description) return b.error_description;
    if (typeof b.message === 'string' && b.message) return b.message;
    if (typeof b.error === 'string' && b.error) return b.error;
  }
  if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 200);
  return `HTTP ${status}`;
}

const MAX_GUESSED_WAIT_MS = 30_000;

export function isQuotaExceeded(body: unknown): boolean {
  const error = (body as { error?: { reason?: unknown } } | null)?.error;
  return !!error && typeof error === 'object' && error.reason === 'QUOTA_EXCEEDED';
}

function parseRetryAfter(raw: string | null, now: number): number | undefined {
  if (!raw?.trim()) return;
  const seconds = Number(raw);
  if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : undefined;
  const at = Date.parse(raw);
  if (Number.isFinite(at) && at > now) return at - now;
}

/** Spotify's wait, or, when the browser hides the header, a doubling guess (2 s, 4 s ... 30 s). */
function retryAfterMs(res: Response, tries: number, now: number): number {
  const raw = res.headers.get('Retry-After');
  const delay = parseRetryAfter(raw, now);
  if (delay !== undefined) return Math.max(1000, delay);
  return Math.min(MAX_GUESSED_WAIT_MS, 1000 * 2 ** tries);
}

export function createSpotifyClient(opts: CreateClientOptions): SpotifyClient {
  const fetchImpl = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;

  async function request<T>(method: string, path: string, query?: Query, body?: unknown): Promise<T> {
    const url = buildUrl(path, query);
    let rateLimitTries = 0;
    let serverRetries = 0;
    // A POST that failed may still have been applied (new playlist, added tracks): never resend it blindly.
    const canResend = method !== 'POST';
    let refreshed = false;
    let forceRefresh = false;

    for (;;) {
      // Other requests and a reloaded tab share the same Spotify cooldown.
      const remaining = (opts.waitUntil?.() ?? 0) - now();
      if (remaining > 0) {
        await sleep(remaining);
        continue;
      }
      // Spotify said when the quota comes back: sending anything before only wastes it.
      if (opts.gate && opts.gate.until() > now()) throw new SpotifyApiError(429, 'Quota exceeded', QUOTA_BODY);
      const token = await opts.getToken(forceRefresh ? { forceRefresh: true } : undefined);
      forceRefresh = false;
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (body !== undefined) headers['Content-Type'] = 'application/json';

      let res: Response;
      try {
        res = await fetchImpl(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      } catch (err) {
        // Network failure: same backoff as server errors, then give up.
        if (canResend && serverRetries < SERVER_ERROR_BACKOFF_MS.length) {
          await sleep(SERVER_ERROR_BACKOFF_MS[serverRetries++]);
          continue;
        }
        throw err;
      }

      if (res.status === 429) {
        const limitBody = parseBody(await safeText(res));
        // A spent Development Mode quota lasts far longer than a burst limit: Spotify asks not to retry.
        if (isQuotaExceeded(limitBody)) {
          const delay = parseRetryAfter(res.headers.get('Retry-After'), now());
          if (delay && opts.gate) opts.gate.block(now() + delay);
          throw new SpotifyApiError(429, 'Quota exceeded', limitBody);
        }
        rateLimitTries++;
        if (!opts.waitForCapacity && rateLimitTries >= MAX_RATE_LIMIT_TRIES) {
          throw new SpotifyApiError(429, 'Rate limited', limitBody);
        }
        const wait = Math.max(retryAfterMs(res, rateLimitTries, now()), rateLimitTries >= MAX_RATE_LIMIT_TRIES ? 60000 : 0);
        opts.onRateLimit?.(wait);
        await sleep(wait);
        continue;
      }

      if (res.status >= 500) {
        if (canResend && serverRetries < SERVER_ERROR_BACKOFF_MS.length) {
          await sleep(SERVER_ERROR_BACKOFF_MS[serverRetries++]);
          continue;
        }
        const errBody = parseBody(await safeText(res));
        throw new SpotifyApiError(res.status, errorMessage(res.status, errBody), errBody);
      }

      if (res.status === 401 && !refreshed) {
        refreshed = true;
        forceRefresh = true;
        continue;
      }

      const parsed = parseBody(await safeText(res));
      if (!res.ok) throw new SpotifyApiError(res.status, errorMessage(res.status, parsed), parsed);
      return parsed as T;
    }
  }

  return {
    get: <T>(path: string, query?: Query) => request<T>('GET', path, query),
    put: <T = void>(path: string, o?: { query?: Query; body?: unknown }) =>
      request<T>('PUT', path, o?.query, o?.body),
    post: <T>(path: string, o?: { query?: Query; body?: unknown }) =>
      request<T>('POST', path, o?.query, o?.body),
  };
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}
