import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
  parseAggregateQueryInput,
  parseBm25QueryInput,
  parseCustomQueryInput,
  parseHybridQueryInput,
  parseVectorQueryInput,
} from '../domain/query';
import {
  buildAggregateQueryRequest,
  buildBm25QueryRequest,
  buildCustomQueryRequest,
  buildHybridQueryRequest,
  buildVectorQueryRequest,
} from '../requests/queryRequests';
import { TurbopufferClient } from '../transport/client';

export type QueryOperation = 'vector' | 'bm25' | 'hybrid' | 'aggregate' | 'custom';

export const queryOperationsProperty: INodeProperties = {
  displayName: 'Operation',
  name: 'operation',
  type: 'options',
  noDataExpression: true,
  displayOptions: {
    show: {
      resource: ['query'],
    },
  },
  options: [
    {
      name: 'Vector Search',
      value: 'vector',
      description: 'Rank documents by ANN or exact kNN vector similarity (POST /v2/namespaces/{ns}/query)',
      action: 'Run vector search',
    },
    {
      name: 'Full-Text Search (BM25)',
      value: 'bm25',
      description: 'Rank documents by BM25 full-text relevance with optional filters',
      action: 'Run BM25 full-text search',
    },
    {
      name: 'Hybrid Search (Vector + BM25)',
      value: 'hybrid',
      description: 'Execute concurrent vector + BM25 subqueries with server-side RRF or model reranking',
      action: 'Run hybrid search',
    },
    {
      name: 'Aggregate',
      value: 'aggregate',
      description: 'Compute Count/Sum/Avg/Min/Max/Distinct aggregations with optional group_by and filters',
      action: 'Run aggregation query',
    },
    {
      name: 'Custom Query (Raw JSON)',
      value: 'custom',
      description: 'Send a custom Turbopuffer REST v2 query or multi-query JSON payload',
      action: 'Run custom query',
    },
  ],
  default: 'vector',
};

const commonQueryAdditionalOptions: INodeProperties['options'] = [
  {
    displayName: 'Exclude Attributes',
    name: 'excludeAttributes',
    type: 'string',
    default: '',
    placeholder: 'vector,raw_html',
    description: 'Comma-separated list or JSON array of attribute names to exclude',
  },
  {
    displayName: 'Distance Metric',
    name: 'distanceMetric',
    type: 'options',
    options: [
      { name: 'Default (Namespace Metric)', value: '' },
      { name: 'Cosine Distance', value: 'cosine_distance' },
      { name: 'Euclidean Squared', value: 'euclidean_squared' },
    ],
    default: '',
  },
  {
    displayName: 'Offset',
    name: 'offset',
    type: 'number',
    default: 0,
    typeOptions: { minValue: 0 },
    description: 'Number of ranked documents to skip before returning results',
  },
  {
    displayName: 'Consistency Level',
    name: 'consistencyLevel',
    type: 'options',
    options: [
      { name: 'Default', value: 'default' },
      { name: 'Strong', value: 'strong' },
      { name: 'Eventual', value: 'eventual' },
    ],
    default: 'default',
  },
  {
    displayName: 'Max Staleness (Seconds)',
    name: 'maxStalenessSeconds',
    type: 'number',
    default: 60,
    typeOptions: { minValue: 1 },
    description: 'Only applied when Consistency Level is Eventual',
  },
  {
    displayName: 'Vector Encoding',
    name: 'vectorEncoding',
    type: 'options',
    options: [
      { name: 'Default (Float)', value: '' },
      { name: 'Float Array', value: 'float' },
      { name: 'Base64 Float32', value: 'base64' },
    ],
    default: '',
  },
];

export const queryFields: INodeProperties[] = [
  {
    displayName: 'Namespace',
    name: 'namespace',
    type: 'string',
    required: true,
    default: '',
    placeholder: 'my-knowledge-base',
    description: 'Namespace to query matching [A-Za-z0-9._-]{1,128}',
    displayOptions: {
      show: {
        resource: ['query'],
      },
    },
  },
  // --- Vector & Hybrid vector fields ---
  {
    displayName: 'Vector Attribute',
    name: 'vectorAttribute',
    type: 'string',
    default: 'vector',
    description: 'Name of the vector attribute to search',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'hybrid'],
      },
    },
  },
  {
    displayName: 'Vector Algorithm',
    name: 'algorithm',
    type: 'options',
    options: [
      { name: 'ANN (Approximate Nearest Neighbors)', value: 'ANN' },
      { name: 'kNN (Exact Nearest Neighbors)', value: 'kNN' },
    ],
    default: 'ANN',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'hybrid'],
      },
    },
  },
  {
    displayName: 'Query Vector (JSON Array)',
    name: 'vector',
    type: 'json',
    required: true,
    default: '[0.1, 0.2, 0.3]',
    description: 'Dense embedding vector as a JSON array of finite numbers',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'hybrid'],
      },
    },
  },
  // --- BM25 & Hybrid text fields ---
  {
    displayName: 'Text Attribute',
    name: 'textAttribute',
    type: 'string',
    default: 'content',
    description: 'Full-text-search-enabled string or []string attribute',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['bm25', 'hybrid'],
      },
    },
  },
  {
    displayName: 'Query Text',
    name: 'queryText',
    type: 'string',
    required: true,
    default: '',
    placeholder: 'serverless vector search',
    description: 'Search text evaluated with BM25 ranking',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['bm25', 'hybrid'],
      },
    },
  },
  // --- Hybrid reranking ---
  {
    displayName: 'Fusion / Reranking Mode',
    name: 'rerankMode',
    type: 'options',
    options: [
      { name: 'Reciprocal Rank Fusion (RRF)', value: 'rrf' },
      { name: 'Native Rerank Model', value: 'model' },
      { name: 'None (Return Separate Subquery Lists)', value: 'none' },
    ],
    default: 'rrf',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
      },
    },
  },
  {
    displayName: 'RRF Rank Constant (k)',
    name: 'rrfRankConstant',
    type: 'number',
    default: 60,
    typeOptions: { minValue: 1 },
    description: 'RRF smoothing constant k (default 60)',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
        rerankMode: ['rrf'],
      },
    },
  },
  {
    displayName: 'Vector Weight',
    name: 'vectorWeight',
    type: 'number',
    default: 1,
    description: 'Positive RRF weight for the vector subquery',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
        rerankMode: ['rrf'],
      },
    },
  },
  {
    displayName: 'BM25 Weight',
    name: 'bm25Weight',
    type: 'number',
    default: 1,
    description: 'Positive RRF weight for the BM25 subquery',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
        rerankMode: ['rrf'],
      },
    },
  },
  {
    displayName: 'Rerank Model',
    name: 'rerankModel',
    type: 'string',
    default: '',
    placeholder: 'rerank-2.5',
    description: 'Native Turbopuffer reranking model identifier',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
        rerankMode: ['model'],
      },
    },
  },
  {
    displayName: 'Rerank Attribute',
    name: 'rerankAttribute',
    type: 'string',
    default: '',
    description: 'Text attribute to score (defaults to Text Attribute)',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
        rerankMode: ['model'],
      },
    },
  },
  {
    displayName: 'Rerank Query',
    name: 'rerankQuery',
    type: 'string',
    default: '',
    description: 'Query text passed to the reranking model (defaults to Query Text)',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['hybrid'],
        rerankMode: ['model'],
      },
    },
  },
  // --- Common ranked query fields ---
  {
    displayName: 'Top K',
    name: 'topK',
    type: 'number',
    default: 10,
    typeOptions: { minValue: 1 },
    description: 'Maximum number of documents to return',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'bm25', 'hybrid'],
      },
    },
  },
  {
    displayName: 'Filters (JSON Tuple)',
    name: 'filters',
    type: 'json',
    default: '',
    placeholder: '["And", [["category", "Eq", "docs"], ["published", "Eq", true]]]',
    description: 'Optional Turbopuffer filter tuple',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'bm25', 'hybrid', 'aggregate'],
      },
    },
  },
  {
    displayName: 'Include Attributes',
    name: 'includeAttributes',
    type: 'string',
    default: '',
    placeholder: 'title,content,source_url',
    description: 'Comma-separated attribute names, JSON array, or "true" to return all attributes',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'bm25', 'hybrid'],
      },
    },
  },
  // --- Aggregate fields ---
  {
    displayName: 'Aggregate By (JSON Object)',
    name: 'aggregateBy',
    type: 'json',
    required: true,
    default: '{"total_documents": ["Count"]}',
    description: 'Map of result label to Turbopuffer aggregation tuple, e.g. {"total": ["Count"], "avg_score": ["Avg", "score"]}',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['aggregate'],
      },
    },
  },
  {
    displayName: 'Group By (JSON Array)',
    name: 'groupBy',
    type: 'json',
    default: '',
    placeholder: '["category"]',
    description: 'Optional JSON array of attribute names or group expressions',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['aggregate'],
      },
    },
  },
  // --- Custom query ---
  {
    displayName: 'Query Body (JSON)',
    name: 'queryBody',
    type: 'json',
    required: true,
    default: '{"rank_by": ["id", "asc"], "top_k": 10}',
    description: 'Raw JSON request body sent to POST /v2/namespaces/{ns}/query',
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['custom'],
      },
    },
  },
  // --- Additional options ---
  {
    displayName: 'Additional Options',
    name: 'queryOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['vector', 'bm25', 'hybrid'],
      },
    },
    options: [
      ...commonQueryAdditionalOptions,
      {
        displayName: 'Last Token as Prefix (BM25)',
        name: 'lastAsPrefix',
        type: 'boolean',
        default: false,
        description: 'Treat the final BM25 query token as a literal prefix (typeahead search)',
      },
      {
        displayName: 'Custom BM25 rank_by Override (JSON)',
        name: 'rankByOverride',
        type: 'json',
        default: '',
        description: 'Optional composite BM25 rank_by tuple such as ["Sum", [["title", "BM25", "q"], ["body", "BM25", "q"]]]',
      },
      {
        displayName: 'Subquery Top K (Hybrid)',
        name: 'subqueryTopK',
        type: 'number',
        default: 20,
        typeOptions: { minValue: 1 },
        description: 'Candidate count fetched by each vector/BM25 subquery before fusion (defaults to Top K)',
      },
    ],
  },
  {
    displayName: 'Additional Options',
    name: 'aggregateOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['query'],
        operation: ['aggregate'],
      },
    },
    options: [
      {
        displayName: 'Consistency Level',
        name: 'consistencyLevel',
        type: 'options',
        options: [
          { name: 'Default', value: 'default' },
          { name: 'Strong', value: 'strong' },
          { name: 'Eventual', value: 'eventual' },
        ],
        default: 'default',
      },
      {
        displayName: 'Max Staleness (Seconds)',
        name: 'maxStalenessSeconds',
        type: 'number',
        default: 60,
        typeOptions: { minValue: 1 },
      },
    ],
  },
];

export async function executeQueryOperation(
  context: IExecuteFunctions,
  client: TurbopufferClient,
  operation: QueryOperation,
  itemIndex: number,
): Promise<IDataObject> {
  const namespace = context.getNodeParameter('namespace', itemIndex);

  switch (operation) {
    case 'vector': {
      const options = context.getNodeParameter('queryOptions', itemIndex, {}) as IDataObject;
      const parsed = parseVectorQueryInput({
        namespace,
        vectorAttribute: context.getNodeParameter('vectorAttribute', itemIndex, 'vector'),
        algorithm: context.getNodeParameter('algorithm', itemIndex, 'ANN'),
        vector: context.getNodeParameter('vector', itemIndex),
        topK: context.getNodeParameter('topK', itemIndex, 10),
        filters: context.getNodeParameter('filters', itemIndex, ''),
        includeAttributes: context.getNodeParameter('includeAttributes', itemIndex, ''),
        excludeAttributes: options.excludeAttributes,
        distanceMetric: options.distanceMetric,
        offset: options.offset,
        consistencyLevel: options.consistencyLevel,
        maxStalenessSeconds: options.maxStalenessSeconds,
        vectorEncoding: options.vectorEncoding,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildVectorQueryRequest(parsed.value));
    }

    case 'bm25': {
      const options = context.getNodeParameter('queryOptions', itemIndex, {}) as IDataObject;
      const parsed = parseBm25QueryInput({
        namespace,
        textAttribute: context.getNodeParameter('textAttribute', itemIndex, 'content'),
        queryText: context.getNodeParameter('queryText', itemIndex, ''),
        topK: context.getNodeParameter('topK', itemIndex, 10),
        filters: context.getNodeParameter('filters', itemIndex, ''),
        includeAttributes: context.getNodeParameter('includeAttributes', itemIndex, ''),
        lastAsPrefix: options.lastAsPrefix,
        rankByOverride: options.rankByOverride,
        excludeAttributes: options.excludeAttributes,
        distanceMetric: options.distanceMetric,
        offset: options.offset,
        consistencyLevel: options.consistencyLevel,
        maxStalenessSeconds: options.maxStalenessSeconds,
        vectorEncoding: options.vectorEncoding,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildBm25QueryRequest(parsed.value));
    }

    case 'hybrid': {
      const options = context.getNodeParameter('queryOptions', itemIndex, {}) as IDataObject;
      const rerankMode = context.getNodeParameter('rerankMode', itemIndex, 'rrf') as string;
      const parsed = parseHybridQueryInput({
        namespace,
        vectorAttribute: context.getNodeParameter('vectorAttribute', itemIndex, 'vector'),
        algorithm: context.getNodeParameter('algorithm', itemIndex, 'ANN'),
        vector: context.getNodeParameter('vector', itemIndex),
        textAttribute: context.getNodeParameter('textAttribute', itemIndex, 'content'),
        queryText: context.getNodeParameter('queryText', itemIndex, ''),
        topK: context.getNodeParameter('topK', itemIndex, 10),
        filters: context.getNodeParameter('filters', itemIndex, ''),
        includeAttributes: context.getNodeParameter('includeAttributes', itemIndex, ''),
        rerankMode,
        rrfRankConstant:
          rerankMode === 'rrf' ? context.getNodeParameter('rrfRankConstant', itemIndex, 60) : undefined,
        vectorWeight:
          rerankMode === 'rrf' ? context.getNodeParameter('vectorWeight', itemIndex, 1) : undefined,
        bm25Weight:
          rerankMode === 'rrf' ? context.getNodeParameter('bm25Weight', itemIndex, 1) : undefined,
        rerankModel:
          rerankMode === 'model' ? context.getNodeParameter('rerankModel', itemIndex, '') : undefined,
        rerankAttribute:
          rerankMode === 'model' ? context.getNodeParameter('rerankAttribute', itemIndex, '') : undefined,
        rerankQuery:
          rerankMode === 'model' ? context.getNodeParameter('rerankQuery', itemIndex, '') : undefined,
        subqueryTopK: options.subqueryTopK,
        lastAsPrefix: options.lastAsPrefix,
        excludeAttributes: options.excludeAttributes,
        distanceMetric: options.distanceMetric,
        offset: options.offset,
        consistencyLevel: options.consistencyLevel,
        maxStalenessSeconds: options.maxStalenessSeconds,
        vectorEncoding: options.vectorEncoding,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildHybridQueryRequest(parsed.value));
    }

    case 'aggregate': {
      const options = context.getNodeParameter('aggregateOptions', itemIndex, {}) as IDataObject;
      const parsed = parseAggregateQueryInput({
        namespace,
        aggregateBy: context.getNodeParameter('aggregateBy', itemIndex),
        groupBy: context.getNodeParameter('groupBy', itemIndex, ''),
        filters: context.getNodeParameter('filters', itemIndex, ''),
        consistencyLevel: options.consistencyLevel,
        maxStalenessSeconds: options.maxStalenessSeconds,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildAggregateQueryRequest(parsed.value));
    }

    case 'custom': {
      const parsed = parseCustomQueryInput({
        namespace,
        queryBody: context.getNodeParameter('queryBody', itemIndex),
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildCustomQueryRequest(parsed.value));
    }
  }
}
