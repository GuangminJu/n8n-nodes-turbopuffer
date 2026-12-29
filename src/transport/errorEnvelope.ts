import { ApiKey } from '../domain/credentials';
import { isPlainObject } from '../domain/result';

export interface DecodedErrorEnvelope {
  readonly message: string;
  readonly helpUrl?: string;
  readonly responseBody?: unknown;
}

export class TurbopufferApiError extends Error {
  readonly statusCode: number;
  readonly helpUrl?: string;
  readonly retryable: boolean;
  readonly responseBody?: unknown;

  constructor(params: {
    statusCode: number;
    message: string;
    helpUrl?: string;
    retryable: boolean;
    responseBody?: unknown;
  }) {
    const suffix = params.helpUrl ? ` (see ${params.helpUrl})` : '';
    super(`Turbopuffer API error (${params.statusCode}): ${params.message}${suffix}`);
    this.name = 'TurbopufferApiError';
    this.statusCode = params.statusCode;
    this.helpUrl = params.helpUrl;
    this.retryable = params.retryable;
    this.responseBody = params.responseBody;
  }
}

function redactUnknown(value: unknown, apiKey: ApiKey): unknown {
  if (typeof value === 'string') {
    return apiKey.redact(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactUnknown(item, apiKey));
  }
  if (isPlainObject(value)) {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      result[k] = redactUnknown(v, apiKey);
    }
    return result;
  }
  return value;
}

export function decodeErrorEnvelope(
  rawText: string,
  statusCode: number,
  apiKey: ApiKey,
): DecodedErrorEnvelope {
  const safeRaw = apiKey.redact(rawText.trim());
  if (safeRaw.length === 0) {
    return { message: `HTTP ${statusCode} with empty error body` };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    const redactedBody = redactUnknown(parsed, apiKey);
    if (isPlainObject(redactedBody)) {
      const errorField =
        typeof redactedBody.error === 'string' && redactedBody.error.trim().length > 0
          ? redactedBody.error.trim()
          : typeof redactedBody.message === 'string' && redactedBody.message.trim().length > 0
            ? redactedBody.message.trim()
            : safeRaw;
      const helpUrl =
        typeof redactedBody.help_url === 'string' && redactedBody.help_url.trim().length > 0
          ? redactedBody.help_url.trim()
          : undefined;
      return {
        message: errorField,
        ...(helpUrl !== undefined ? { helpUrl } : {}),
        responseBody: redactedBody,
      };
    }
    return { message: safeRaw, responseBody: redactedBody };
  } catch {
    return { message: safeRaw };
  }
}

export function isRetryableStatus(statusCode: number, headers: Headers): boolean {
  const explicit = headers.get('x-should-retry');
  if (explicit === 'true') return true;
  if (explicit === 'false') return false;
  return statusCode === 408 || statusCode === 409 || statusCode === 429 || statusCode >= 500;
}

const MAX_RETRY_DELAY_MS = 8_000;

export function computeRetryDelayMs(attempt: number, headers?: Headers): number {
  const retryAfterMs = headers?.get('retry-after-ms');
  if (retryAfterMs !== null && retryAfterMs !== undefined) {
    const parsedMs = Number.parseFloat(retryAfterMs);
    if (Number.isFinite(parsedMs) && parsedMs >= 0) {
      return Math.min(Math.floor(parsedMs), MAX_RETRY_DELAY_MS);
    }
  }

  const retryAfter = headers?.get('retry-after');
  if (retryAfter !== null && retryAfter !== undefined) {
    const seconds = Number.parseFloat(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(Math.floor(seconds * 1000), MAX_RETRY_DELAY_MS);
    }
    const targetDateMs = Date.parse(retryAfter);
    if (Number.isFinite(targetDateMs)) {
      return Math.min(Math.max(0, targetDateMs - Date.now()), MAX_RETRY_DELAY_MS);
    }
  }

  return Math.min(250 * 2 ** attempt, MAX_RETRY_DELAY_MS);
}
