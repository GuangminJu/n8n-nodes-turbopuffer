import {
  AggregateQueryInput,
  Bm25QueryInput,
  CommonQueryOptions,
  CustomQueryInput,
  HybridQueryInput,
  VectorQueryInput,
} from '../domain/query';
import { TurbopufferHttpRequest } from './httpRequest';

function applyCommonQueryFields(
  target: Record<string, unknown>,
  options: CommonQueryOptions,
  includeTopLevelControls: boolean,
): void {
  if (options.filters !== undefined) target.filters = options.filters;
  if (options.includeAttributes !== undefined) target.include_attributes = options.includeAttributes;
  if (options.excludeAttributes !== undefined) target.exclude_attributes = options.excludeAttributes;
  if (options.distanceMetric !== undefined) target.distance_metric = options.distanceMetric;

  if (includeTopLevelControls) {
    if (options.topK !== undefined) target.top_k = options.topK;
    if (options.offset !== undefined) target.offset = options.offset;
    if (options.consistency !== undefined) target.consistency = options.consistency;
    if (options.vectorEncoding !== undefined) target.vector_encoding = options.vectorEncoding;
  }
}

export function buildVectorQueryRequest(input: VectorQueryInput): TurbopufferHttpRequest {
  const body: Record<string, unknown> = {
    rank_by: [input.vectorAttribute, input.algorithm, input.vector],
  };
  applyCommonQueryFields(body, input, true);

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}/query`,
    body,
  };
}

export function buildBm25QueryRequest(input: Bm25QueryInput): TurbopufferHttpRequest {
  const rankBy =
    input.rankByOverride !== undefined
      ? input.rankByOverride
      : input.lastAsPrefix
        ? [input.textAttribute, 'BM25', input.queryText, { last_as_prefix: true }]
        : [input.textAttribute, 'BM25', input.queryText];

  const body: Record<string, unknown> = {
    rank_by: rankBy,
  };
  applyCommonQueryFields(body, input, true);

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}/query`,
    body,
  };
}

export function buildHybridQueryRequest(input: HybridQueryInput): TurbopufferHttpRequest {
  const subqueryLimit = input.subqueryTopK ?? input.topK ?? 10;

  const vectorSubquery: Record<string, unknown> = {
    rank_by: [input.vectorAttribute, input.algorithm, input.vector],
    top_k: subqueryLimit,
  };
  applyCommonQueryFields(vectorSubquery, input, false);

  const bm25RankBy = input.lastAsPrefix
    ? [input.textAttribute, 'BM25', input.queryText, { last_as_prefix: true }]
    : [input.textAttribute, 'BM25', input.queryText];

  const bm25Subquery: Record<string, unknown> = {
    rank_by: bm25RankBy,
    top_k: subqueryLimit,
  };
  applyCommonQueryFields(bm25Subquery, input, false);

  const body: Record<string, unknown> = {
    queries: [vectorSubquery, bm25Subquery],
  };

  if (input.rerankBy !== undefined) body.rerank_by = input.rerankBy;
  if (input.topK !== undefined) body.limit = input.topK;
  if (input.offset !== undefined) body.offset = input.offset;
  if (input.consistency !== undefined) body.consistency = input.consistency;
  if (input.vectorEncoding !== undefined) body.vector_encoding = input.vectorEncoding;

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}/query`,
    body,
  };
}

export function buildAggregateQueryRequest(input: AggregateQueryInput): TurbopufferHttpRequest {
  const body: Record<string, unknown> = {
    aggregate_by: input.aggregateBy,
  };

  if (input.groupBy !== undefined) body.group_by = input.groupBy;
  if (input.filters !== undefined) body.filters = input.filters;
  if (input.consistency !== undefined) body.consistency = input.consistency;

  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}/query`,
    body,
  };
}

export function buildCustomQueryRequest(input: CustomQueryInput): TurbopufferHttpRequest {
  return {
    method: 'POST',
    path: `/v2/namespaces/${input.namespace.toPathSegment()}/query`,
    body: input.body,
  };
}
