import { DistanceMetric, FilterExpression, parseDistanceMetric, parseFilterExpression } from './documents';
import { NamespaceName } from './namespace';
import {
  BoundaryError,
  Result,
  boundaryError,
  isPlainObject,
  ok,
  parseNonNegativeInteger,
  parseOptionalJson,
  parsePositiveInteger,
  parseRequiredJson,
} from './result';

export type VectorAlgorithm = 'ANN' | 'kNN';
export type VectorEncoding = 'float' | 'base64';
export type IncludeAttributes = boolean | readonly string[];

export type ConsistencyConfig =
  | { readonly level: 'strong' }
  | { readonly level: 'eventual'; readonly max_staleness_seconds?: number };

export type RerankBy =
  | readonly ['RRF']
  | readonly ['RRF', { readonly rank_constant?: number; readonly weights?: readonly number[] }]
  | { readonly attribute: string; readonly model: string; readonly query: string };

export interface CommonQueryOptions {
  readonly topK?: number;
  readonly offset?: number;
  readonly filters?: FilterExpression;
  readonly includeAttributes?: IncludeAttributes;
  readonly excludeAttributes?: readonly string[];
  readonly distanceMetric?: DistanceMetric;
  readonly consistency?: ConsistencyConfig;
  readonly vectorEncoding?: VectorEncoding;
}

export interface VectorQueryInput extends CommonQueryOptions {
  readonly namespace: NamespaceName;
  readonly vectorAttribute: string;
  readonly algorithm: VectorAlgorithm;
  readonly vector: readonly number[];
}

export interface Bm25QueryInput extends CommonQueryOptions {
  readonly namespace: NamespaceName;
  readonly textAttribute: string;
  readonly queryText: string;
  readonly lastAsPrefix?: boolean;
  readonly rankByOverride?: readonly unknown[];
}

export interface HybridQueryInput extends CommonQueryOptions {
  readonly namespace: NamespaceName;
  readonly vectorAttribute: string;
  readonly algorithm: VectorAlgorithm;
  readonly vector: readonly number[];
  readonly textAttribute: string;
  readonly queryText: string;
  readonly lastAsPrefix?: boolean;
  readonly subqueryTopK?: number;
  readonly rerankBy?: RerankBy;
}

export interface AggregateQueryInput {
  readonly namespace: NamespaceName;
  readonly aggregateBy: Record<string, unknown>;
  readonly groupBy?: readonly unknown[];
  readonly filters?: FilterExpression;
  readonly consistency?: ConsistencyConfig;
}

export interface CustomQueryInput {
  readonly namespace: NamespaceName;
  readonly body: Record<string, unknown>;
}

function parseVector(raw: unknown, field = 'vector'): Result<readonly number[], BoundaryError> {
  const parsed = parseRequiredJson(raw, field);
  if (!parsed.ok) {
    return parsed;
  }
  if (!Array.isArray(parsed.value) || parsed.value.length === 0) {
    return boundaryError(
      'InvalidVector',
      field,
      `${field} must be a non-empty JSON array of finite numbers.`,
    );
  }
  const values: number[] = [];
  for (let i = 0; i < parsed.value.length; i++) {
    const item = parsed.value[i];
    if (typeof item !== 'number' || !Number.isFinite(item)) {
      return boundaryError('InvalidVector', field, `${field}[${i}] must be a finite number.`);
    }
    values.push(item);
  }
  return ok(values);
}

function parseAttributeName(raw: unknown, field: string): Result<string, BoundaryError> {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return boundaryError('InvalidRankBy', field, `${field} must be a non-empty attribute name.`);
  }
  return ok(raw.trim());
}

function parseAlgorithm(raw: unknown): Result<VectorAlgorithm, BoundaryError> {
  if (raw === undefined || raw === null || raw === '') {
    return ok('ANN');
  }
  if (raw === 'ANN' || raw === 'kNN') {
    return ok(raw);
  }
  return boundaryError('InvalidRankBy', 'algorithm', 'Vector search algorithm must be "ANN" or "kNN".');
}

function parseIncludeAttributes(raw: unknown): Result<IncludeAttributes | undefined, BoundaryError> {
  if (raw === undefined || raw === null || raw === '') {
    return ok(undefined);
  }
  if (typeof raw === 'boolean') {
    return ok(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === 'true') return ok(true);
    if (trimmed === 'false') return ok(false);
    if (trimmed.startsWith('[')) {
      const parsed = parseOptionalJson(trimmed, 'includeAttributes');
      if (!parsed.ok) return parsed;
      if (!Array.isArray(parsed.value) || !parsed.value.every((v) => typeof v === 'string' && v.trim().length > 0)) {
        return boundaryError(
          'InvalidPayload',
          'includeAttributes',
          'includeAttributes must be true, false, a comma-separated list, or a JSON array of attribute names.',
        );
      }
      return ok(parsed.value.map((v) => v.trim()));
    }
    const items = trimmed
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (items.length === 0) {
      return ok(undefined);
    }
    return ok(items);
  }
  if (Array.isArray(raw) && raw.every((v) => typeof v === 'string' && v.trim().length > 0)) {
    return ok(raw.map((v) => v.trim()));
  }
  return boundaryError(
    'InvalidPayload',
    'includeAttributes',
    'includeAttributes must be a boolean or an array of non-empty attribute names.',
  );
}

function parseExcludeAttributes(raw: unknown): Result<readonly string[] | undefined, BoundaryError> {
  if (raw === undefined || raw === null || raw === '') {
    return ok(undefined);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      const parsed = parseOptionalJson(trimmed, 'excludeAttributes');
      if (!parsed.ok) return parsed;
      if (!Array.isArray(parsed.value) || !parsed.value.every((v) => typeof v === 'string' && v.trim().length > 0)) {
        return boundaryError(
          'InvalidPayload',
          'excludeAttributes',
          'excludeAttributes must be a comma-separated list or JSON array of attribute names.',
        );
      }
      return ok(parsed.value.map((v) => v.trim()));
    }
    const items = trimmed
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    return items.length > 0 ? ok(items) : ok(undefined);
  }
  if (Array.isArray(raw) && raw.every((v) => typeof v === 'string' && v.trim().length > 0)) {
    return ok(raw.map((v) => v.trim()));
  }
  return boundaryError(
    'InvalidPayload',
    'excludeAttributes',
    'excludeAttributes must be an array of non-empty attribute names.',
  );
}

function parseConsistency(
  levelRaw: unknown,
  maxStalenessRaw?: unknown,
): Result<ConsistencyConfig | undefined, BoundaryError> {
  if (levelRaw === undefined || levelRaw === null || levelRaw === '' || levelRaw === 'default') {
    return ok(undefined);
  }
  if (levelRaw === 'strong') {
    return ok({ level: 'strong' });
  }
  if (levelRaw === 'eventual') {
    if (maxStalenessRaw !== undefined && maxStalenessRaw !== null && maxStalenessRaw !== '') {
      const staleness = parsePositiveInteger(
        maxStalenessRaw,
        'maxStalenessSeconds',
        'InvalidConsistency',
      );
      if (!staleness.ok) {
        return staleness;
      }
      return ok({ level: 'eventual', max_staleness_seconds: staleness.value });
    }
    return ok({ level: 'eventual' });
  }
  return boundaryError(
    'InvalidConsistency',
    'consistencyLevel',
    'Consistency level must be "strong" or "eventual".',
  );
}

function parseVectorEncoding(raw: unknown): Result<VectorEncoding | undefined, BoundaryError> {
  if (raw === undefined || raw === null || raw === '') {
    return ok(undefined);
  }
  if (raw === 'float' || raw === 'base64') {
    return ok(raw);
  }
  return boundaryError('InvalidPayload', 'vectorEncoding', 'vectorEncoding must be "float" or "base64".');
}

interface RawCommonQueryOptions {
  readonly topK?: unknown;
  readonly offset?: unknown;
  readonly filters?: unknown;
  readonly includeAttributes?: unknown;
  readonly excludeAttributes?: unknown;
  readonly distanceMetric?: unknown;
  readonly consistencyLevel?: unknown;
  readonly maxStalenessSeconds?: unknown;
  readonly vectorEncoding?: unknown;
}

function parseCommonQueryOptions(
  raw: RawCommonQueryOptions,
): Result<CommonQueryOptions, BoundaryError> {
  let topK: number | undefined;
  if (raw.topK !== undefined && raw.topK !== null && raw.topK !== '') {
    const parsedTopK = parsePositiveInteger(raw.topK, 'topK', 'InvalidLimit');
    if (!parsedTopK.ok) return parsedTopK;
    topK = parsedTopK.value;
  }

  let offset: number | undefined;
  if (raw.offset !== undefined && raw.offset !== null && raw.offset !== '') {
    const parsedOffset = parseNonNegativeInteger(raw.offset, 'offset', 'InvalidOffset');
    if (!parsedOffset.ok) return parsedOffset;
    offset = parsedOffset.value;
  }

  const filters = parseFilterExpression(raw.filters, 'filters');
  if (!filters.ok) return filters;

  const includeAttributes = parseIncludeAttributes(raw.includeAttributes);
  if (!includeAttributes.ok) return includeAttributes;

  const excludeAttributes = parseExcludeAttributes(raw.excludeAttributes);
  if (!excludeAttributes.ok) return excludeAttributes;

  const distanceMetric = parseDistanceMetric(raw.distanceMetric);
  if (!distanceMetric.ok) return distanceMetric;

  const consistency = parseConsistency(raw.consistencyLevel, raw.maxStalenessSeconds);
  if (!consistency.ok) return consistency;

  const vectorEncoding = parseVectorEncoding(raw.vectorEncoding);
  if (!vectorEncoding.ok) return vectorEncoding;

  return ok({
    ...(topK !== undefined ? { topK } : {}),
    ...(offset !== undefined ? { offset } : {}),
    ...(filters.value !== undefined ? { filters: filters.value } : {}),
    ...(includeAttributes.value !== undefined ? { includeAttributes: includeAttributes.value } : {}),
    ...(excludeAttributes.value !== undefined ? { excludeAttributes: excludeAttributes.value } : {}),
    ...(distanceMetric.value !== undefined ? { distanceMetric: distanceMetric.value } : {}),
    ...(consistency.value !== undefined ? { consistency: consistency.value } : {}),
    ...(vectorEncoding.value !== undefined ? { vectorEncoding: vectorEncoding.value } : {}),
  });
}

export interface RawVectorQueryInput extends RawCommonQueryOptions {
  readonly namespace?: unknown;
  readonly vectorAttribute?: unknown;
  readonly algorithm?: unknown;
  readonly vector?: unknown;
}

export function parseVectorQueryInput(
  raw: RawVectorQueryInput,
): Result<VectorQueryInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const vectorAttribute = parseAttributeName(raw.vectorAttribute ?? 'vector', 'vectorAttribute');
  if (!vectorAttribute.ok) return vectorAttribute;

  const algorithm = parseAlgorithm(raw.algorithm);
  if (!algorithm.ok) return algorithm;

  const vector = parseVector(raw.vector, 'vector');
  if (!vector.ok) return vector;

  const common = parseCommonQueryOptions(raw);
  if (!common.ok) return common;

  return ok({
    namespace: ns.value,
    vectorAttribute: vectorAttribute.value,
    algorithm: algorithm.value,
    vector: vector.value,
    ...common.value,
  });
}

export interface RawBm25QueryInput extends RawCommonQueryOptions {
  readonly namespace?: unknown;
  readonly textAttribute?: unknown;
  readonly queryText?: unknown;
  readonly lastAsPrefix?: unknown;
  readonly rankByOverride?: unknown;
}

export function parseBm25QueryInput(
  raw: RawBm25QueryInput,
): Result<Bm25QueryInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const rankByOverrideResult = parseOptionalJson(raw.rankByOverride, 'rankByOverride');
  if (!rankByOverrideResult.ok) return rankByOverrideResult;

  let rankByOverride: readonly unknown[] | undefined;
  if (rankByOverrideResult.value !== undefined) {
    if (!Array.isArray(rankByOverrideResult.value) || rankByOverrideResult.value.length < 2) {
      return boundaryError(
        'InvalidRankBy',
        'rankByOverride',
        'rankByOverride must be a valid Turbopuffer rank_by tuple.',
      );
    }
    rankByOverride = rankByOverrideResult.value;
  }

  let textAttribute = 'content';
  let queryText = '';
  if (!rankByOverride) {
    const attrResult = parseAttributeName(raw.textAttribute, 'textAttribute');
    if (!attrResult.ok) return attrResult;
    textAttribute = attrResult.value;

    if (typeof raw.queryText !== 'string' || raw.queryText.trim().length === 0) {
      return boundaryError('InvalidRankBy', 'queryText', 'queryText is required for BM25 search.');
    }
    queryText = raw.queryText.trim();
  }

  const common = parseCommonQueryOptions(raw);
  if (!common.ok) return common;

  return ok({
    namespace: ns.value,
    textAttribute,
    queryText,
    ...(typeof raw.lastAsPrefix === 'boolean' ? { lastAsPrefix: raw.lastAsPrefix } : {}),
    ...(rankByOverride !== undefined ? { rankByOverride } : {}),
    ...common.value,
  });
}

export interface RawHybridQueryInput extends RawCommonQueryOptions {
  readonly namespace?: unknown;
  readonly vectorAttribute?: unknown;
  readonly algorithm?: unknown;
  readonly vector?: unknown;
  readonly textAttribute?: unknown;
  readonly queryText?: unknown;
  readonly lastAsPrefix?: unknown;
  readonly subqueryTopK?: unknown;
  readonly rerankMode?: unknown;
  readonly rrfRankConstant?: unknown;
  readonly vectorWeight?: unknown;
  readonly bm25Weight?: unknown;
  readonly rerankModel?: unknown;
  readonly rerankAttribute?: unknown;
  readonly rerankQuery?: unknown;
}

export function parseHybridQueryInput(
  raw: RawHybridQueryInput,
): Result<HybridQueryInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const vectorAttribute = parseAttributeName(raw.vectorAttribute ?? 'vector', 'vectorAttribute');
  if (!vectorAttribute.ok) return vectorAttribute;

  const algorithm = parseAlgorithm(raw.algorithm);
  if (!algorithm.ok) return algorithm;

  const vector = parseVector(raw.vector, 'vector');
  if (!vector.ok) return vector;

  const textAttribute = parseAttributeName(raw.textAttribute, 'textAttribute');
  if (!textAttribute.ok) return textAttribute;

  if (typeof raw.queryText !== 'string' || raw.queryText.trim().length === 0) {
    return boundaryError('InvalidRankBy', 'queryText', 'queryText is required for hybrid search.');
  }

  let subqueryTopK: number | undefined;
  if (raw.subqueryTopK !== undefined && raw.subqueryTopK !== null && raw.subqueryTopK !== '') {
    const parsedSubTopK = parsePositiveInteger(raw.subqueryTopK, 'subqueryTopK', 'InvalidLimit');
    if (!parsedSubTopK.ok) return parsedSubTopK;
    subqueryTopK = parsedSubTopK.value;
  }

  const common = parseCommonQueryOptions(raw);
  if (!common.ok) return common;

  const rerankMode = raw.rerankMode ?? 'rrf';
  let rerankBy: RerankBy | undefined;

  if (rerankMode === 'rrf') {
    let rankConstant: number | undefined;
    if (raw.rrfRankConstant !== undefined && raw.rrfRankConstant !== null && raw.rrfRankConstant !== '') {
      const parsedK = parsePositiveInteger(raw.rrfRankConstant, 'rrfRankConstant', 'InvalidRerank');
      if (!parsedK.ok) return parsedK;
      rankConstant = parsedK.value;
    }

    let weights: readonly number[] | undefined;
    const hasVectorWeight = raw.vectorWeight !== undefined && raw.vectorWeight !== null && raw.vectorWeight !== '';
    const hasBm25Weight = raw.bm25Weight !== undefined && raw.bm25Weight !== null && raw.bm25Weight !== '';
    if (hasVectorWeight || hasBm25Weight) {
      const vw = hasVectorWeight ? raw.vectorWeight : 1;
      const bw = hasBm25Weight ? raw.bm25Weight : 1;
      if (
        typeof vw !== 'number' ||
        !Number.isFinite(vw) ||
        vw <= 0 ||
        typeof bw !== 'number' ||
        !Number.isFinite(bw) ||
        bw <= 0
      ) {
        return boundaryError(
          'InvalidRerank',
          'weights',
          'RRF vectorWeight and bm25Weight must be positive numbers.',
        );
      }
      weights = [vw, bw];
    }

    if (rankConstant !== undefined || weights !== undefined) {
      rerankBy = [
        'RRF',
        {
          ...(rankConstant !== undefined ? { rank_constant: rankConstant } : {}),
          ...(weights !== undefined ? { weights } : {}),
        },
      ];
    } else {
      rerankBy = ['RRF'];
    }
  } else if (rerankMode === 'model') {
    if (typeof raw.rerankModel !== 'string' || raw.rerankModel.trim().length === 0) {
      return boundaryError('InvalidRerank', 'rerankModel', 'rerankModel is required when rerankMode is "model".');
    }
    const rerankAttr = parseAttributeName(raw.rerankAttribute ?? textAttribute.value, 'rerankAttribute');
    if (!rerankAttr.ok) return rerankAttr;
    const rerankQueryText =
      typeof raw.rerankQuery === 'string' && raw.rerankQuery.trim().length > 0
        ? raw.rerankQuery.trim()
        : raw.queryText.trim();
    rerankBy = {
      model: raw.rerankModel.trim(),
      attribute: rerankAttr.value,
      query: rerankQueryText,
    };
  } else if (rerankMode !== 'none') {
    return boundaryError(
      'InvalidRerank',
      'rerankMode',
      'rerankMode must be "rrf", "model", or "none".',
    );
  }

  return ok({
    namespace: ns.value,
    vectorAttribute: vectorAttribute.value,
    algorithm: algorithm.value,
    vector: vector.value,
    textAttribute: textAttribute.value,
    queryText: raw.queryText.trim(),
    ...(typeof raw.lastAsPrefix === 'boolean' ? { lastAsPrefix: raw.lastAsPrefix } : {}),
    ...(subqueryTopK !== undefined ? { subqueryTopK } : {}),
    ...(rerankBy !== undefined ? { rerankBy } : {}),
    ...common.value,
  });
}

export interface RawAggregateQueryInput {
  readonly namespace?: unknown;
  readonly aggregateBy?: unknown;
  readonly groupBy?: unknown;
  readonly filters?: unknown;
  readonly consistencyLevel?: unknown;
  readonly maxStalenessSeconds?: unknown;
}

export function parseAggregateQueryInput(
  raw: RawAggregateQueryInput,
): Result<AggregateQueryInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const aggregateByResult = parseRequiredJson(raw.aggregateBy, 'aggregateBy');
  if (!aggregateByResult.ok) return aggregateByResult;
  if (!isPlainObject(aggregateByResult.value) || Object.keys(aggregateByResult.value).length === 0) {
    return boundaryError(
      'InvalidAggregation',
      'aggregateBy',
      'aggregateBy must be a non-empty JSON object such as {"total_docs": ["Count"]}.',
    );
  }

  const groupByResult = parseOptionalJson(raw.groupBy, 'groupBy');
  if (!groupByResult.ok) return groupByResult;
  let groupBy: readonly unknown[] | undefined;
  if (groupByResult.value !== undefined) {
    if (!Array.isArray(groupByResult.value) || groupByResult.value.length === 0) {
      return boundaryError(
        'InvalidAggregation',
        'groupBy',
        'groupBy must be a non-empty JSON array of attribute names or group expressions.',
      );
    }
    groupBy = groupByResult.value;
  }

  const filters = parseFilterExpression(raw.filters, 'filters');
  if (!filters.ok) return filters;

  const consistency = parseConsistency(raw.consistencyLevel, raw.maxStalenessSeconds);
  if (!consistency.ok) return consistency;

  return ok({
    namespace: ns.value,
    aggregateBy: aggregateByResult.value,
    ...(groupBy !== undefined ? { groupBy } : {}),
    ...(filters.value !== undefined ? { filters: filters.value } : {}),
    ...(consistency.value !== undefined ? { consistency: consistency.value } : {}),
  });
}

export interface RawCustomQueryInput {
  readonly namespace?: unknown;
  readonly queryBody?: unknown;
}

export function parseCustomQueryInput(
  raw: RawCustomQueryInput,
): Result<CustomQueryInput, BoundaryError> {
  const ns = NamespaceName.parse(raw.namespace);
  if (!ns.ok) return ns;

  const parsed = parseRequiredJson(raw.queryBody, 'queryBody');
  if (!parsed.ok) return parsed;
  if (!isPlainObject(parsed.value) || Object.keys(parsed.value).length === 0) {
    return boundaryError('InvalidPayload', 'queryBody', 'queryBody must be a non-empty JSON object.');
  }

  return ok({
    namespace: ns.value,
    body: parsed.value,
  });
}
