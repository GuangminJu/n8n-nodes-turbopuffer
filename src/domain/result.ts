export type BoundaryErrorCode =
  | 'MissingApiKey'
  | 'InvalidRegion'
  | 'InvalidBaseUrl'
  | 'InvalidNamespace'
  | 'InvalidJson'
  | 'InvalidPayload'
  | 'InvalidDocumentId'
  | 'InvalidVector'
  | 'InvalidDistanceMetric'
  | 'InvalidFilter'
  | 'InvalidRankBy'
  | 'InvalidAggregation'
  | 'InvalidLimit'
  | 'InvalidOffset'
  | 'InvalidConsistency'
  | 'InvalidRerank'
  | 'InvalidTimeout';

export interface BoundaryError {
  readonly code: BoundaryErrorCode;
  readonly field: string;
  readonly message: string;
}

export type Result<T, E = BoundaryError> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function boundaryError(
  code: BoundaryErrorCode,
  field: string,
  message: string,
): Result<never, BoundaryError> {
  return err({ code, field, message });
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseOptionalJson(
  raw: unknown,
  field: string,
): Result<unknown | undefined, BoundaryError> {
  if (raw === undefined || raw === null) {
    return ok(undefined);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return ok(undefined);
    }
    try {
      return ok(JSON.parse(trimmed));
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      return boundaryError('InvalidJson', field, `${field} must be valid JSON: ${detail}`);
    }
  }
  return ok(raw);
}

export function parseRequiredJson(raw: unknown, field: string): Result<unknown, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return boundaryError('InvalidPayload', field, `${field} is required and cannot be empty.`);
  }
  return ok(parsed.value);
}

export function parsePositiveInteger(
  raw: unknown,
  field: string,
  code: BoundaryErrorCode,
  max?: number,
): Result<number, BoundaryError> {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1) {
    return boundaryError(code, field, `${field} must be a positive integer.`);
  }
  if (max !== undefined && raw > max) {
    return boundaryError(code, field, `${field} must be at most ${max}.`);
  }
  return ok(raw);
}

export function parseNonNegativeInteger(
  raw: unknown,
  field: string,
  code: BoundaryErrorCode,
): Result<number, BoundaryError> {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 0) {
    return boundaryError(code, field, `${field} must be a non-negative integer.`);
  }
  return ok(raw);
}
