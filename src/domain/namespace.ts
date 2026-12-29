import { BoundaryError, Result, boundaryError, ok, parsePositiveInteger } from './result';

const NAMESPACE_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export class NamespaceName {
  readonly #value: string;

  private constructor(value: string) {
    this.#value = value;
  }

  static parse(raw: unknown, field = 'namespace'): Result<NamespaceName, BoundaryError> {
    if (typeof raw !== 'string') {
      return boundaryError('InvalidNamespace', field, `${field} must be a non-empty string.`);
    }
    const trimmed = raw.trim();
    if (!NAMESPACE_PATTERN.test(trimmed)) {
      return boundaryError(
        'InvalidNamespace',
        field,
        `${field} "${trimmed}" must match [A-Za-z0-9._-]{1,128} with no slashes or whitespace.`,
      );
    }
    return ok(new NamespaceName(trimmed));
  }

  toString(): string {
    return this.#value;
  }

  toPathSegment(): string {
    return encodeURIComponent(this.#value);
  }
}

export interface RawListNamespacesInput {
  readonly prefix?: unknown;
  readonly cursor?: unknown;
  readonly pageSize?: unknown;
  readonly returnAll?: unknown;
}

export interface ListNamespacesInput {
  readonly prefix?: string;
  readonly cursor?: string;
  readonly pageSize?: number;
  readonly returnAll: boolean;
}

export function parseListNamespacesInput(
  raw: RawListNamespacesInput,
): Result<ListNamespacesInput, BoundaryError> {
  let prefix: string | undefined;
  if (typeof raw.prefix === 'string' && raw.prefix.trim().length > 0) {
    prefix = raw.prefix.trim();
  }

  let cursor: string | undefined;
  if (typeof raw.cursor === 'string' && raw.cursor.trim().length > 0) {
    cursor = raw.cursor.trim();
  }

  let pageSize: number | undefined;
  if (raw.pageSize !== undefined && raw.pageSize !== null && raw.pageSize !== '') {
    const parsedPageSize = parsePositiveInteger(raw.pageSize, 'pageSize', 'InvalidLimit', 1000);
    if (!parsedPageSize.ok) {
      return parsedPageSize;
    }
    pageSize = parsedPageSize.value;
  }

  const returnAll = Boolean(raw.returnAll);

  return ok({
    ...(prefix !== undefined ? { prefix } : {}),
    ...(cursor !== undefined ? { cursor } : {}),
    ...(pageSize !== undefined ? { pageSize } : {}),
    returnAll,
  });
}
