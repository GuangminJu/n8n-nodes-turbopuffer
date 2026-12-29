import { BoundaryError, Result, boundaryError, ok } from './result';

export const KNOWN_REGIONS = [
  'aws-ap-south-1',
  'aws-ap-southeast-1',
  'aws-ap-southeast-2',
  'aws-ca-central-1',
  'aws-eu-central-1',
  'aws-eu-west-1',
  'aws-eu-west-2',
  'aws-sa-east-1',
  'aws-us-east-1',
  'aws-us-east-2',
  'aws-us-west-2',
  'gcp-asia-northeast3',
  'gcp-asia-southeast1',
  'gcp-europe-west1',
  'gcp-europe-west3',
  'gcp-northamerica-northeast2',
  'gcp-us-central1',
  'gcp-us-east1',
  'gcp-us-east4',
  'gcp-us-west1',
] as const;

export type KnownRegion = (typeof KNOWN_REGIONS)[number];

const REGION_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_MAX_RETRIES = 4;

/**
 * Opaque secret wrapper backed by a private JS field (#value).
 * Never exposes the raw API key through serialization, string coercion, or util.inspect.
 */
export class ApiKey {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
  }

  static parse(raw: unknown): Result<ApiKey, BoundaryError> {
    if (typeof raw !== 'string') {
      return boundaryError('MissingApiKey', 'apiKey', 'Turbopuffer API key is required.');
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return boundaryError('MissingApiKey', 'apiKey', 'Turbopuffer API key cannot be empty.');
    }
    if (/[\r\n\0]/.test(trimmed)) {
      return boundaryError(
        'MissingApiKey',
        'apiKey',
        'Turbopuffer API key must not contain control characters.',
      );
    }
    return ok(new ApiKey(trimmed));
  }

  toAuthorizationHeader(): string {
    return `Bearer ${this.#value}`;
  }

  redact(text: string): string {
    if (text.length === 0 || !text.includes(this.#value)) {
      return text;
    }
    return text.split(this.#value).join('[REDACTED]');
  }

  toString(): string {
    return '[REDACTED]';
  }

  toJSON(): string {
    return '[REDACTED]';
  }

  valueOf(): string {
    return '[REDACTED]';
  }

  [Symbol.for('nodejs.util.inspect.custom')](): string {
    return 'ApiKey([REDACTED])';
  }
}

export class Region {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
  }

  static parse(raw: unknown, field = 'region'): Result<Region, BoundaryError> {
    if (typeof raw !== 'string') {
      return boundaryError('InvalidRegion', field, 'Turbopuffer region is required.');
    }
    const normalized = raw.trim().toLowerCase();
    if (!REGION_PATTERN.test(normalized)) {
      return boundaryError(
        'InvalidRegion',
        field,
        `Invalid Turbopuffer region "${raw.trim()}". Expected a region slug such as "aws-us-east-1" or "gcp-us-central1".`,
      );
    }
    return ok(new Region(normalized));
  }

  toString(): string {
    return this.#value;
  }
}

export class BaseUrl {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
  }

  static fromRegion(region: Region): BaseUrl {
    return new BaseUrl(`https://${region.toString()}.turbopuffer.com`);
  }

  static parse(raw: unknown): Result<BaseUrl, BoundaryError> {
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      return boundaryError('InvalidBaseUrl', 'baseUrl', 'Base URL must be a non-empty URL string.');
    }
    const trimmed = raw.trim();
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return boundaryError(
        'InvalidBaseUrl',
        'baseUrl',
        `Invalid base URL "${trimmed}". Expected an https:// URL such as https://aws-us-east-1.turbopuffer.com.`,
      );
    }

    if (parsed.username !== '' || parsed.password !== '') {
      return boundaryError(
        'InvalidBaseUrl',
        'baseUrl',
        'Base URL must not embed credentials; pass the API key in the apiKey field.',
      );
    }
    if (parsed.search !== '' || parsed.hash !== '') {
      return boundaryError(
        'InvalidBaseUrl',
        'baseUrl',
        'Base URL must not include query parameters or fragments.',
      );
    }
    if (parsed.protocol !== 'https:') {
      const isLoopbackHttp = parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname);
      if (!isLoopbackHttp) {
        return boundaryError(
          'InvalidBaseUrl',
          'baseUrl',
          'Base URL must use https:// (plain http:// is allowed only for loopback addresses).',
        );
      }
    }

    const normalized = parsed.toString().replace(/\/+$/, '');
    return ok(new BaseUrl(normalized));
  }

  toString(): string {
    return this.#value;
  }
}

export interface RawTurbopufferCredentials {
  readonly apiKey?: unknown;
  readonly region?: unknown;
  readonly customRegion?: unknown;
  readonly baseUrl?: unknown;
  readonly timeoutMs?: unknown;
  readonly maxRetries?: unknown;
}

export interface TurbopufferConfig {
  readonly apiKey: ApiKey;
  readonly baseUrl: BaseUrl;
  readonly timeoutMs: number;
  readonly maxRetries: number;
}

export function parseTurbopufferConfig(
  raw: RawTurbopufferCredentials,
): Result<TurbopufferConfig, BoundaryError> {
  const apiKeyResult = ApiKey.parse(raw.apiKey);
  if (!apiKeyResult.ok) {
    return apiKeyResult;
  }

  const resolvedRegionInput =
    typeof raw.region === 'string' && raw.region.trim().toLowerCase() === 'custom'
      ? raw.customRegion
      : raw.region;

  let baseUrlResult: Result<BaseUrl, BoundaryError>;
  const rawBaseUrl = typeof raw.baseUrl === 'string' ? raw.baseUrl.trim() : '';

  if (rawBaseUrl.length > 0) {
    if (rawBaseUrl.includes('{region}')) {
      const regionResult = Region.parse(
        resolvedRegionInput,
        raw.region === 'custom' ? 'customRegion' : 'region',
      );
      if (!regionResult.ok) {
        return regionResult;
      }
      baseUrlResult = BaseUrl.parse(rawBaseUrl.replaceAll('{region}', regionResult.value.toString()));
    } else {
      baseUrlResult = BaseUrl.parse(rawBaseUrl);
    }
  } else {
    const regionResult = Region.parse(
      resolvedRegionInput,
      raw.region === 'custom' ? 'customRegion' : 'region',
    );
    if (!regionResult.ok) {
      return regionResult;
    }
    baseUrlResult = ok(BaseUrl.fromRegion(regionResult.value));
  }

  if (!baseUrlResult.ok) {
    return baseUrlResult;
  }

  let timeoutMs = DEFAULT_TIMEOUT_MS;
  if (raw.timeoutMs !== undefined && raw.timeoutMs !== null && raw.timeoutMs !== '') {
    if (typeof raw.timeoutMs !== 'number' || !Number.isFinite(raw.timeoutMs) || raw.timeoutMs <= 0) {
      return boundaryError('InvalidTimeout', 'timeoutMs', 'timeoutMs must be a positive number.');
    }
    timeoutMs = Math.floor(raw.timeoutMs);
  }

  let maxRetries = DEFAULT_MAX_RETRIES;
  if (raw.maxRetries !== undefined && raw.maxRetries !== null && raw.maxRetries !== '') {
    if (
      typeof raw.maxRetries !== 'number' ||
      !Number.isInteger(raw.maxRetries) ||
      raw.maxRetries < 0 ||
      raw.maxRetries > 10
    ) {
      return boundaryError(
        'InvalidTimeout',
        'maxRetries',
        'maxRetries must be an integer between 0 and 10.',
      );
    }
    maxRetries = raw.maxRetries;
  }

  return ok({
    apiKey: apiKeyResult.value,
    baseUrl: baseUrlResult.value,
    timeoutMs,
    maxRetries,
  });
}
