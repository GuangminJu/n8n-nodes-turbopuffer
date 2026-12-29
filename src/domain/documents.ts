import { NamespaceName } from './namespace';
import {
  BoundaryError,
  Result,
  boundaryError,
  isPlainObject,
  ok,
  parseOptionalJson,
} from './result';

export type DistanceMetric = 'cosine_distance' | 'euclidean_squared';
export type DocumentId = string | number;
export type DocumentRow = { readonly id: DocumentId } & Record<string, unknown>;
export type DocumentColumns = { readonly id: readonly DocumentId[] } & Record<string, unknown>;
export type FilterExpression = readonly unknown[];

export interface PatchByFilterPayload {
  readonly filters: FilterExpression;
  readonly patch: Record<string, unknown>;
}

export interface WriteDocumentsInput {
  readonly namespace: NamespaceName;
  readonly upsertRows?: readonly DocumentRow[];
  readonly upsertColumns?: DocumentColumns;
  readonly patchRows?: readonly DocumentRow[];
  readonly patchColumns?: DocumentColumns;
  readonly patchByFilter?: PatchByFilterPayload;
  readonly deletes?: readonly DocumentId[];
  readonly deleteByFilter?: FilterExpression;
  readonly distanceMetric?: DistanceMetric;
  readonly schema?: Record<string, unknown>;
  readonly upsertCondition?: FilterExpression;
  readonly patchCondition?: FilterExpression;
  readonly deleteCondition?: FilterExpression;
  readonly createNamespace?: boolean;
  readonly disableBackpressure?: boolean;
  readonly returnAffectedIds?: boolean;
  readonly patchByFilterAllowPartial?: boolean;
  readonly deleteByFilterAllowPartial?: boolean;
  readonly copyFromNamespace?: string | Record<string, unknown>;
  readonly branchFromNamespace?: string | Record<string, unknown>;
}

export interface UpsertDocumentsInput {
  readonly namespace: NamespaceName;
  readonly upsertRows?: readonly DocumentRow[];
  readonly upsertColumns?: DocumentColumns;
  readonly distanceMetric?: DistanceMetric;
  readonly schema?: Record<string, unknown>;
  readonly upsertCondition?: FilterExpression;
  readonly createNamespace?: boolean;
  readonly disableBackpressure?: boolean;
  readonly returnAffectedIds?: boolean;
}

export interface PatchDocumentsInput {
  readonly namespace: NamespaceName;
  readonly patchRows?: readonly DocumentRow[];
  readonly patchColumns?: DocumentColumns;
  readonly patchByFilter?: PatchByFilterPayload;
  readonly patchCondition?: FilterExpression;
  readonly patchByFilterAllowPartial?: boolean;
  readonly returnAffectedIds?: boolean;
}

export interface DeleteDocumentsInput {
  readonly namespace: NamespaceName;
  readonly deletes?: readonly DocumentId[];
  readonly deleteByFilter?: FilterExpression;
  readonly deleteCondition?: FilterExpression;
  readonly deleteByFilterAllowPartial?: boolean;
  readonly returnAffectedIds?: boolean;
}

export function parseDocumentId(raw: unknown, field: string): Result<DocumentId, BoundaryError> {
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || !Number.isSafeInteger(raw) || raw < 0) {
      return boundaryError(
        'InvalidDocumentId',
        field,
        `${field} numeric ID must be a non-negative safe integer.`,
      );
    }
    return ok(raw);
  }
  if (typeof raw === 'string') {
    if (raw.length === 0) {
      return boundaryError('InvalidDocumentId', field, `${field} string ID cannot be empty.`);
    }
    if (Buffer.byteLength(raw, 'utf8') > 64) {
      return boundaryError(
        'InvalidDocumentId',
        field,
        `${field} string ID must not exceed 64 UTF-8 bytes.`,
      );
    }
    return ok(raw);
  }
  return boundaryError('InvalidDocumentId', field, `${field} must be a string or integer ID.`);
}

export function parseDistanceMetric(
  raw: unknown,
  field = 'distanceMetric',
): Result<DistanceMetric | undefined, BoundaryError> {
  if (raw === undefined || raw === null || raw === '') {
    return ok(undefined);
  }
  if (raw === 'cosine_distance' || raw === 'euclidean_squared') {
    return ok(raw);
  }
  return boundaryError(
    'InvalidDistanceMetric',
    field,
    `${field} must be "cosine_distance" or "euclidean_squared".`,
  );
}

export function parseFilterExpression(
  raw: unknown,
  field: string,
): Result<FilterExpression | undefined, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return ok(undefined);
  }
  if (!Array.isArray(parsed.value) || parsed.value.length < 2) {
    return boundaryError(
      'InvalidFilter',
      field,
      `${field} must be a Turbopuffer filter tuple such as ["category", "Eq", "docs"] or ["And", [...]].`,
    );
  }
  return ok(parsed.value);
}

function parseRows(
  raw: unknown,
  field: string,
): Result<readonly DocumentRow[] | undefined, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return ok(undefined);
  }
  if (!Array.isArray(parsed.value) || parsed.value.length === 0) {
    return boundaryError('InvalidPayload', field, `${field} must be a non-empty JSON array of rows.`);
  }
  const rows: DocumentRow[] = [];
  for (let idx = 0; idx < parsed.value.length; idx++) {
    const entry = parsed.value[idx];
    if (!isPlainObject(entry)) {
      return boundaryError('InvalidPayload', field, `${field}[${idx}] must be an object with an "id" field.`);
    }
    const idResult = parseDocumentId(entry.id, `${field}[${idx}].id`);
    if (!idResult.ok) {
      return idResult;
    }
    if (entry.vector !== undefined && Array.isArray(entry.vector)) {
      for (const component of entry.vector) {
        if (typeof component !== 'number' || !Number.isFinite(component)) {
          return boundaryError(
            'InvalidVector',
            `${field}[${idx}].vector`,
            `${field}[${idx}].vector must contain only finite numbers.`,
          );
        }
      }
    }
    rows.push({ ...entry, id: idResult.value });
  }
  return ok(rows);
}

function parseColumns(
  raw: unknown,
  field: string,
): Result<DocumentColumns | undefined, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return ok(undefined);
  }
  if (!isPlainObject(parsed.value) || !Array.isArray(parsed.value.id) || parsed.value.id.length === 0) {
    return boundaryError(
      'InvalidPayload',
      field,
      `${field} must be an object with a non-empty "id" array.`,
    );
  }
  const ids: DocumentId[] = [];
  for (let idx = 0; idx < parsed.value.id.length; idx++) {
    const idResult = parseDocumentId(parsed.value.id[idx], `${field}.id[${idx}]`);
    if (!idResult.ok) {
      return idResult;
    }
    ids.push(idResult.value);
  }
  return ok({ ...parsed.value, id: ids });
}

function parseSchema(
  raw: unknown,
  field: string,
): Result<Record<string, unknown> | undefined, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return ok(undefined);
  }
  if (!isPlainObject(parsed.value)) {
    return boundaryError('InvalidPayload', field, `${field} must be a JSON object mapping attribute names to schemas.`);
  }
  return ok(parsed.value);
}

function parseDeleteIds(
  raw: unknown,
  field: string,
): Result<readonly DocumentId[] | undefined, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return ok(undefined);
  }
  if (!Array.isArray(parsed.value) || parsed.value.length === 0) {
    return boundaryError('InvalidDocumentId', field, `${field} must be a non-empty array of document IDs.`);
  }
  const ids: DocumentId[] = [];
  for (let idx = 0; idx < parsed.value.length; idx++) {
    const idResult = parseDocumentId(parsed.value[idx], `${field}[${idx}]`);
    if (!idResult.ok) {
      return idResult;
    }
    ids.push(idResult.value);
  }
  return ok(ids);
}

function parsePatchByFilter(
  raw: unknown,
  field: string,
): Result<PatchByFilterPayload | undefined, BoundaryError> {
  const parsed = parseOptionalJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.value === undefined) {
    return ok(undefined);
  }
  if (!isPlainObject(parsed.value)) {
    return boundaryError(
      'InvalidPayload',
      field,
      `${field} must be a JSON object with "filters" and "patch" properties.`,
    );
  }
  const filtersResult = parseFilterExpression(parsed.value.filters, `${field}.filters`);
  if (!filtersResult.ok) {
    return filtersResult;
  }
  if (!filtersResult.value) {
    return boundaryError('InvalidFilter', `${field}.filters`, `${field}.filters is required.`);
  }
  if (!isPlainObject(parsed.value.patch) || Object.keys(parsed.value.patch).length === 0) {
    return boundaryError(
      'InvalidPayload',
      `${field}.patch`,
      `${field}.patch must be a non-empty object of attributes to update.`,
    );
  }
  return ok({ filters: filtersResult.value, patch: parsed.value.patch });
}

function parseOptionalBoolean(raw: unknown): boolean | undefined {
  return typeof raw === 'boolean' ? raw : undefined;
}

export interface RawWriteDocumentsInput {
  readonly namespace?: unknown;
  readonly upsertRows?: unknown;
  readonly upsertColumns?: unknown;
  readonly patchRows?: unknown;
  readonly patchColumns?: unknown;
  readonly patchByFilter?: unknown;
  readonly deletes?: unknown;
  readonly deleteByFilter?: unknown;
  readonly distanceMetric?: unknown;
  readonly schema?: unknown;
  readonly upsertCondition?: unknown;
  readonly patchCondition?: unknown;
  readonly deleteCondition?: unknown;
  readonly createNamespace?: unknown;
  readonly disableBackpressure?: unknown;
  readonly returnAffectedIds?: unknown;
  readonly patchByFilterAllowPartial?: unknown;
  readonly deleteByFilterAllowPartial?: unknown;
  readonly copyFromNamespace?: unknown;
  readonly branchFromNamespace?: unknown;
}

export function parseWriteDocumentsInput(
  raw: RawWriteDocumentsInput,
): Result<WriteDocumentsInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const upsertRows = parseRows(raw.upsertRows, 'upsertRows');
  if (!upsertRows.ok) return upsertRows;

  const upsertColumns = parseColumns(raw.upsertColumns, 'upsertColumns');
  if (!upsertColumns.ok) return upsertColumns;

  const patchRows = parseRows(raw.patchRows, 'patchRows');
  if (!patchRows.ok) return patchRows;

  const patchColumns = parseColumns(raw.patchColumns, 'patchColumns');
  if (!patchColumns.ok) return patchColumns;

  const patchByFilter = parsePatchByFilter(raw.patchByFilter, 'patchByFilter');
  if (!patchByFilter.ok) return patchByFilter;

  const deletes = parseDeleteIds(raw.deletes, 'deletes');
  if (!deletes.ok) return deletes;

  const deleteByFilter = parseFilterExpression(raw.deleteByFilter, 'deleteByFilter');
  if (!deleteByFilter.ok) return deleteByFilter;

  const distanceMetric = parseDistanceMetric(raw.distanceMetric);
  if (!distanceMetric.ok) return distanceMetric;

  const schema = parseSchema(raw.schema, 'schema');
  if (!schema.ok) return schema;

  const upsertCondition = parseFilterExpression(raw.upsertCondition, 'upsertCondition');
  if (!upsertCondition.ok) return upsertCondition;

  const patchCondition = parseFilterExpression(raw.patchCondition, 'patchCondition');
  if (!patchCondition.ok) return patchCondition;

  const deleteCondition = parseFilterExpression(raw.deleteCondition, 'deleteCondition');
  if (!deleteCondition.ok) return deleteCondition;

  const copyFrom = parseOptionalJson(raw.copyFromNamespace, 'copyFromNamespace');
  if (!copyFrom.ok) return copyFrom;

  const branchFrom = parseOptionalJson(raw.branchFromNamespace, 'branchFromNamespace');
  if (!branchFrom.ok) return branchFrom;

  const createNamespace = parseOptionalBoolean(raw.createNamespace);

  const hasMutation =
    upsertRows.value !== undefined ||
    upsertColumns.value !== undefined ||
    patchRows.value !== undefined ||
    patchColumns.value !== undefined ||
    patchByFilter.value !== undefined ||
    deletes.value !== undefined ||
    deleteByFilter.value !== undefined ||
    copyFrom.value !== undefined ||
    branchFrom.value !== undefined ||
    createNamespace === true;

  if (!hasMutation) {
    return boundaryError(
      'InvalidPayload',
      'write',
      'Write request must specify at least one mutation (upsertRows, upsertColumns, patchRows, patchColumns, patchByFilter, deletes, deleteByFilter, copyFromNamespace, branchFromNamespace, or createNamespace=true).',
    );
  }

  return ok({
    namespace: ns.value,
    ...(upsertRows.value ? { upsertRows: upsertRows.value } : {}),
    ...(upsertColumns.value ? { upsertColumns: upsertColumns.value } : {}),
    ...(patchRows.value ? { patchRows: patchRows.value } : {}),
    ...(patchColumns.value ? { patchColumns: patchColumns.value } : {}),
    ...(patchByFilter.value ? { patchByFilter: patchByFilter.value } : {}),
    ...(deletes.value ? { deletes: deletes.value } : {}),
    ...(deleteByFilter.value ? { deleteByFilter: deleteByFilter.value } : {}),
    ...(distanceMetric.value ? { distanceMetric: distanceMetric.value } : {}),
    ...(schema.value ? { schema: schema.value } : {}),
    ...(upsertCondition.value ? { upsertCondition: upsertCondition.value } : {}),
    ...(patchCondition.value ? { patchCondition: patchCondition.value } : {}),
    ...(deleteCondition.value ? { deleteCondition: deleteCondition.value } : {}),
    ...(createNamespace !== undefined ? { createNamespace } : {}),
    ...(parseOptionalBoolean(raw.disableBackpressure) !== undefined
      ? { disableBackpressure: parseOptionalBoolean(raw.disableBackpressure) }
      : {}),
    ...(parseOptionalBoolean(raw.returnAffectedIds) !== undefined
      ? { returnAffectedIds: parseOptionalBoolean(raw.returnAffectedIds) }
      : {}),
    ...(parseOptionalBoolean(raw.patchByFilterAllowPartial) !== undefined
      ? { patchByFilterAllowPartial: parseOptionalBoolean(raw.patchByFilterAllowPartial) }
      : {}),
    ...(parseOptionalBoolean(raw.deleteByFilterAllowPartial) !== undefined
      ? { deleteByFilterAllowPartial: parseOptionalBoolean(raw.deleteByFilterAllowPartial) }
      : {}),
    ...(typeof copyFrom.value === 'string' || isPlainObject(copyFrom.value)
      ? { copyFromNamespace: copyFrom.value }
      : {}),
    ...(typeof branchFrom.value === 'string' || isPlainObject(branchFrom.value)
      ? { branchFromNamespace: branchFrom.value }
      : {}),
  });
}

export interface RawUpsertDocumentsInput {
  readonly namespace?: unknown;
  readonly upsertRows?: unknown;
  readonly upsertColumns?: unknown;
  readonly distanceMetric?: unknown;
  readonly schema?: unknown;
  readonly upsertCondition?: unknown;
  readonly createNamespace?: unknown;
  readonly disableBackpressure?: unknown;
  readonly returnAffectedIds?: unknown;
}

export function parseUpsertDocumentsInput(
  raw: RawUpsertDocumentsInput,
): Result<UpsertDocumentsInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const upsertRows = parseRows(raw.upsertRows, 'upsertRows');
  if (!upsertRows.ok) return upsertRows;

  const upsertColumns = parseColumns(raw.upsertColumns, 'upsertColumns');
  if (!upsertColumns.ok) return upsertColumns;

  if (!upsertRows.value && !upsertColumns.value) {
    return boundaryError(
      'InvalidPayload',
      'upsertRows',
      'Upsert requires either upsertRows or upsertColumns.',
    );
  }

  const distanceMetric = parseDistanceMetric(raw.distanceMetric);
  if (!distanceMetric.ok) return distanceMetric;

  const schema = parseSchema(raw.schema, 'schema');
  if (!schema.ok) return schema;

  const upsertCondition = parseFilterExpression(raw.upsertCondition, 'upsertCondition');
  if (!upsertCondition.ok) return upsertCondition;

  return ok({
    namespace: ns.value,
    ...(upsertRows.value ? { upsertRows: upsertRows.value } : {}),
    ...(upsertColumns.value ? { upsertColumns: upsertColumns.value } : {}),
    ...(distanceMetric.value ? { distanceMetric: distanceMetric.value } : {}),
    ...(schema.value ? { schema: schema.value } : {}),
    ...(upsertCondition.value ? { upsertCondition: upsertCondition.value } : {}),
    ...(parseOptionalBoolean(raw.createNamespace) !== undefined
      ? { createNamespace: parseOptionalBoolean(raw.createNamespace) }
      : {}),
    ...(parseOptionalBoolean(raw.disableBackpressure) !== undefined
      ? { disableBackpressure: parseOptionalBoolean(raw.disableBackpressure) }
      : {}),
    ...(parseOptionalBoolean(raw.returnAffectedIds) !== undefined
      ? { returnAffectedIds: parseOptionalBoolean(raw.returnAffectedIds) }
      : {}),
  });
}

export interface RawPatchDocumentsInput {
  readonly namespace?: unknown;
  readonly patchRows?: unknown;
  readonly patchColumns?: unknown;
  readonly patchByFilter?: unknown;
  readonly patchCondition?: unknown;
  readonly patchByFilterAllowPartial?: unknown;
  readonly returnAffectedIds?: unknown;
}

export function parsePatchDocumentsInput(
  raw: RawPatchDocumentsInput,
): Result<PatchDocumentsInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const patchRows = parseRows(raw.patchRows, 'patchRows');
  if (!patchRows.ok) return patchRows;

  const patchColumns = parseColumns(raw.patchColumns, 'patchColumns');
  if (!patchColumns.ok) return patchColumns;

  const patchByFilter = parsePatchByFilter(raw.patchByFilter, 'patchByFilter');
  if (!patchByFilter.ok) return patchByFilter;

  if (!patchRows.value && !patchColumns.value && !patchByFilter.value) {
    return boundaryError(
      'InvalidPayload',
      'patchRows',
      'Patch requires patchRows, patchColumns, or patchByFilter.',
    );
  }

  const patchCondition = parseFilterExpression(raw.patchCondition, 'patchCondition');
  if (!patchCondition.ok) return patchCondition;

  return ok({
    namespace: ns.value,
    ...(patchRows.value ? { patchRows: patchRows.value } : {}),
    ...(patchColumns.value ? { patchColumns: patchColumns.value } : {}),
    ...(patchByFilter.value ? { patchByFilter: patchByFilter.value } : {}),
    ...(patchCondition.value ? { patchCondition: patchCondition.value } : {}),
    ...(parseOptionalBoolean(raw.patchByFilterAllowPartial) !== undefined
      ? { patchByFilterAllowPartial: parseOptionalBoolean(raw.patchByFilterAllowPartial) }
      : {}),
    ...(parseOptionalBoolean(raw.returnAffectedIds) !== undefined
      ? { returnAffectedIds: parseOptionalBoolean(raw.returnAffectedIds) }
      : {}),
  });
}

export interface RawDeleteDocumentsInput {
  readonly namespace?: unknown;
  readonly deletes?: unknown;
  readonly deleteByFilter?: unknown;
  readonly deleteCondition?: unknown;
  readonly deleteByFilterAllowPartial?: unknown;
  readonly returnAffectedIds?: unknown;
}

export function parseDeleteDocumentsInput(
  raw: RawDeleteDocumentsInput,
): Result<DeleteDocumentsInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const deletes = parseDeleteIds(raw.deletes, 'deletes');
  if (!deletes.ok) return deletes;

  const deleteByFilter = parseFilterExpression(raw.deleteByFilter, 'deleteByFilter');
  if (!deleteByFilter.ok) return deleteByFilter;

  if (!deletes.value && !deleteByFilter.value) {
    return boundaryError(
      'InvalidPayload',
      'deletes',
      'Delete requires either deletes (array of document IDs) or deleteByFilter.',
    );
  }

  const deleteCondition = parseFilterExpression(raw.deleteCondition, 'deleteCondition');
  if (!deleteCondition.ok) return deleteCondition;

  return ok({
    namespace: ns.value,
    ...(deletes.value ? { deletes: deletes.value } : {}),
    ...(deleteByFilter.value ? { deleteByFilter: deleteByFilter.value } : {}),
    ...(deleteCondition.value ? { deleteCondition: deleteCondition.value } : {}),
    ...(parseOptionalBoolean(raw.deleteByFilterAllowPartial) !== undefined
      ? { deleteByFilterAllowPartial: parseOptionalBoolean(raw.deleteByFilterAllowPartial) }
      : {}),
    ...(parseOptionalBoolean(raw.returnAffectedIds) !== undefined
      ? { returnAffectedIds: parseOptionalBoolean(raw.returnAffectedIds) }
      : {}),
  });
}
