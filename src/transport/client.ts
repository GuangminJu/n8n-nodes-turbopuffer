import { TurbopufferConfig } from '../domain/credentials';
import { TurbopufferHttpRequest } from '../requests/httpRequest';
import {
  TurbopufferApiError,
  computeRetryDelayMs,
  decodeErrorEnvelope,
  isRetryableStatus,
} from './errorEnvelope';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export type SleepLike = (ms: number) => Promise<void>;

export interface TurbopufferClientDeps {
  readonly fetch?: FetchLike;
  readonly sleep?: SleepLike;
}

const USER_AGENT = 'n8n-nodes-turbopuffer/0.1.0';

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export class TurbopufferClient {
  readonly #config: TurbopufferConfig;
  readonly #fetch: FetchLike;
  readonly #sleep: SleepLike;

  constructor(config: TurbopufferConfig, deps: TurbopufferClientDeps = {}) {
    this.#config = config;
    this.#fetch = deps.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.#sleep = deps.sleep ?? defaultSleep;
  }

  buildUrl(request: TurbopufferHttpRequest): string {
    const normalizedPath = request.path.startsWith('/') ? request.path : `/${request.path}`;
    const url = new URL(`${this.#config.baseUrl.toString()}${normalizedPath}`);
    if (request.query) {
      for (const [key, value] of Object.entries(request.query)) {
        url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }

  async send<T = Record<string, unknown>>(request: TurbopufferHttpRequest): Promise<T> {
    const url = this.buildUrl(request);
    const serializedBody = request.body !== undefined ? JSON.stringify(request.body) : undefined;

    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = {
        Authorization: this.#config.apiKey.toAuthorizationHeader(),
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      };
      if (serializedBody !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      const init: RequestInit = {
        method: request.method,
        headers,
        signal: AbortSignal.timeout(this.#config.timeoutMs),
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      };

      let response: Response;
      try {
        response = await this.#fetch(url, init);
      } catch (cause) {
        if (attempt < this.#config.maxRetries) {
          await this.#sleep(computeRetryDelayMs(attempt));
          continue;
        }
        const rawDetail = cause instanceof Error ? cause.message : String(cause);
        const safeDetail = this.#config.apiKey.redact(rawDetail);
        throw new Error(`Turbopuffer network error (${request.method} ${request.path}): ${safeDetail}`);
      }

      if (!response.ok) {
        const retryable = isRetryableStatus(response.status, response.headers);
        if (retryable && attempt < this.#config.maxRetries) {
          try {
            await response.body?.cancel();
          } catch {
            // Ignore stream cancellation errors before retry.
          }
          await this.#sleep(computeRetryDelayMs(attempt, response.headers));
          continue;
        }

        const rawErrorText = await response.text().catch(() => '');
        const decoded = decodeErrorEnvelope(rawErrorText, response.status, this.#config.apiKey);
        throw new TurbopufferApiError({
          statusCode: response.status,
          message: decoded.message,
          ...(decoded.helpUrl !== undefined ? { helpUrl: decoded.helpUrl } : {}),
          retryable,
          ...(decoded.responseBody !== undefined ? { responseBody: decoded.responseBody } : {}),
        });
      }

      const text = await response.text();
      if (text.trim().length === 0) {
        return { status: 'OK' } as T;
      }

      try {
        return JSON.parse(text) as T;
      } catch (cause) {
        const detail = cause instanceof Error ? cause.message : String(cause);
        throw new Error(
          `Turbopuffer returned invalid JSON (${request.method} ${request.path}): ${this.#config.apiKey.redact(detail)}`,
        );
      }
    }
  }
}
