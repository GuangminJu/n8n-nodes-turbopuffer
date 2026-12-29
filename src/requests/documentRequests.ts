import {
  DeleteDocumentsInput,
  PatchDocumentsInput,
  UpsertDocumentsInput,
  WriteDocumentsInput,
} from '../domain/documents';
import { TurbopufferHttpRequest } from './httpRequest';

export function buildWriteDocumentsRequest(input: WriteDocumentsInput): TurbopufferHttpRequest {
  const body: Record<string, unknown> = {};

  if (input.upsertRows !== undefined) body.upsert_rows = input.upsertRows;
  if (input.upsertColumns !== undefined) body.upsert_columns = input.upsertColumns;
  if (input.patchRows !== undefined) body.patch_rows = input.patchRows;
  if (input.patchColumns !== undefined) body.patch_columns = input.patchColumns;
  if (input.patchByFilter !== undefined) body.patch_by_filter = input.patchByFilter;
  if (input.deletes !== undefined) body.deletes = input.deletes;
  if (input.deleteByFilter !== undefined) body.delete_by_filter = input.deleteByFilter;
  if (input.distanceMetric !== undefined) body.distance_metric = input.distanceMetric;
  if (input.schema !== undefined) body.schema = input.schema;
  if (input.upsertCondition !== undefined) body.upsert_condition = input.upsertCondition;
  if (input.patchCondition !== undefined) body.patch_condition = input.patchCondition;
  if (input.deleteCondition !== undefined) body.delete_condition = input.deleteCondition;
  if (input.createNamespace !== undefined) body.create_namespace = input.createNamespace;
  if (input.disableBackpressure !== undefined) body.disable_backpressure = input.disableBackpressure;
  if (input.returnAffectedIds !== undefined) body.return_affected_ids = input.returnAffectedIds;
  if (input.patchByFilterAllowPartial !== undefined) {
    body.patch_by_filter_allow_partial = input.patchByFilterAllowPartial;
  }
  if (input.deleteByFilterAllowPartial !== undefined) {
    body.delete_by_filter_allow_partial = input.deleteByFilterAllowPartial;
  }
  if (input.copyFromNamespace !== undefined) body.copy_from_namespace = input.copyFromNamespace;
  if (input.branchFromNamespace !== undefined) body.branch_from_namespace = input.branchFromNamespace;

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}`,
    body,
  };
}

export function buildUpsertDocumentsRequest(input: UpsertDocumentsInput): TurbopufferHttpRequest {
  const body: Record<string, unknown> = {};

  if (input.upsertRows !== undefined) body.upsert_rows = input.upsertRows;
  if (input.upsertColumns !== undefined) body.upsert_columns = input.upsertColumns;
  if (input.distanceMetric !== undefined) body.distance_metric = input.distanceMetric;
  if (input.schema !== undefined) body.schema = input.schema;
  if (input.upsertCondition !== undefined) body.upsert_condition = input.upsertCondition;
  if (input.createNamespace !== undefined) body.create_namespace = input.createNamespace;
  if (input.disableBackpressure !== undefined) body.disable_backpressure = input.disableBackpressure;
  if (input.returnAffectedIds !== undefined) body.return_affected_ids = input.returnAffectedIds;

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}`,
    body,
  };
}

export function buildPatchDocumentsRequest(input: PatchDocumentsInput): TurbopufferHttpRequest {
  const body: Record<string, unknown> = {};

  if (input.patchRows !== undefined) body.patch_rows = input.patchRows;
  if (input.patchColumns !== undefined) body.patch_columns = input.patchColumns;
  if (input.patchByFilter !== undefined) body.patch_by_filter = input.patchByFilter;
  if (input.patchCondition !== undefined) body.patch_condition = input.patchCondition;
  if (input.patchByFilterAllowPartial !== undefined) {
    body.patch_by_filter_allow_partial = input.patchByFilterAllowPartial;
  }
  if (input.returnAffectedIds !== undefined) body.return_affected_ids = input.returnAffectedIds;

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}`,
    body,
  };
}

export function buildDeleteDocumentsRequest(input: DeleteDocumentsInput): TurbopufferHttpRequest {
  const body: Record<string, unknown> = {};

  if (input.deletes !== undefined) body.deletes = input.deletes;
  if (input.deleteByFilter !== undefined) body.delete_by_filter = input.deleteByFilter;
  if (input.deleteCondition !== undefined) body.delete_condition = input.deleteCondition;
  if (input.deleteByFilterAllowPartial !== undefined) {
    body.delete_by_filter_allow_partial = input.deleteByFilterAllowPartial;
  }
  if (input.returnAffectedIds !== undefined) body.return_affected_ids = input.returnAffectedIds;

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}`,
    body,
  };
}
