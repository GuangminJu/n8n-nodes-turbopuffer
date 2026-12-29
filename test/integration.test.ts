import assert from 'node:assert/strict';
import test from 'node:test';
import type { IDataObject, IExecuteFunctions, INode, INodeExecutionData } from 'n8n-workflow';
import { TurbopufferApi } from '../src/credentials/TurbopufferApi.credentials';
import { KNOWN_REGIONS } from '../src/domain/credentials';
import { Turbopuffer } from '../src/nodes/Turbopuffer/Turbopuffer.node';
import { MockTurbopufferServer } from './mockServer';

function createMockExecuteContext(options: {
  credentials: IDataObject;
  parametersByItem: Array<Record<string, unknown>>;
  continueOnFail?: boolean;
}): IExecuteFunctions {
  const items: INodeExecutionData[] = options.parametersByItem.map((_, index) => ({
    json: { index },
  }));
  const mockNode: INode = {
    id: 'test-node-id',
    name: 'Turbopuffer',
    type: 'n8n-nodes-turbopuffer.turbopuffer',
    typeVersion: 1,
    position: [0, 0],
    parameters: {},
  };

  return {
    getInputData: () => items,
    getCredentials: async () => options.credentials,
    getNode: () => mockNode,
    continueOnFail: () => Boolean(options.continueOnFail),
    getNodeParameter: (name: string, itemIndex: number, fallback?: unknown) => {
      const bag = options.parametersByItem[itemIndex] ?? {};
      return name in bag ? bag[name] : fallback;
    },
  } as unknown as IExecuteFunctions;
}

test('Node metadata and credential definition expose usableAsTool, SVG icon, Bearer auth, and all 20 verified regions', () => {
  const node = new Turbopuffer();
  assert.equal(node.description.name, 'turbopuffer');
  assert.equal(node.description.usableAsTool, true);
  assert.equal(node.description.icon, 'file:turbopuffer.svg');
  assert.deepEqual(node.description.credentials, [{ name: 'turbopufferApi', required: true }]);

  const cred = new TurbopufferApi();
  assert.equal(cred.name, 'turbopufferApi');
  assert.equal(cred.authenticate.properties.headers?.Authorization, '=Bearer {{$credentials.apiKey}}');
  assert.equal(cred.test.request.url, '/v1/namespaces');
  assert.equal(cred.test.request.method, 'GET');

  const regionProp = cred.properties.find((p) => p.name === 'region');
  assert.ok(regionProp && Array.isArray(regionProp.options));
  for (const knownRegion of KNOWN_REGIONS) {
    assert.ok(
      regionProp.options.some((opt) => 'value' in opt && opt.value === knownRegion),
      `Expected region ${knownRegion} in credential dropdown`,
    );
  }
});

test('End-to-end Turbopuffer node execution against local mock HTTP server', async () => {
  const server = new MockTurbopufferServer('tpuf_integration_secret_42');
  const baseUrl = await server.start();
  const node = new Turbopuffer();
  const credentials = {
    apiKey: server.apiKey,
    region: 'aws-us-east-1',
    baseUrl,
  };

  try {
    // 1. Upsert documents into knowledge-base namespace
    const upsertOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'document',
            operation: 'upsert',
            namespace: 'rag-kb',
            upsertRows: JSON.stringify([
              {
                id: 'doc-1',
                vector: [1, 0, 0],
                title: 'Turbopuffer Overview',
                content: 'Turbopuffer is a serverless vector and full-text search database.',
                category: 'docs',
                views: 10,
              },
              {
                id: 'doc-2',
                vector: [0.9, 0.1, 0],
                title: 'Hybrid Search Guide',
                content: 'Combine vector ANN search with BM25 full-text search using RRF.',
                category: 'docs',
                views: 25,
              },
              {
                id: 'doc-3',
                vector: [0, 1, 0],
                title: 'Billing FAQ',
                content: 'Object storage keeps cold namespace costs low.',
                category: 'billing',
                views: 5,
              },
            ]),
            distanceMetric: 'cosine_distance',
            upsertOptions: {
              schema: JSON.stringify({
                content: { type: 'string', full_text_search: true },
                category: { type: 'string', filterable: true },
              }),
              returnAffectedIds: true,
            },
          },
        ],
      }),
    );

    assert.equal(upsertOut[0]?.[0]?.json.status, 'OK');
    assert.equal(upsertOut[0]?.[0]?.json.rows_upserted, 3);
    assert.deepEqual(upsertOut[0]?.[0]?.json.upserted_ids, ['doc-1', 'doc-2', 'doc-3']);

    // Seed two additional namespaces to test cursor pagination
    server.seedNamespace('rag-archive-1');
    server.seedNamespace('rag-archive-2');

    // 2. Namespace list with returnAll cursor pagination and prefix filter
    const listOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'namespace',
            operation: 'list',
            returnAll: true,
            pageSize: 2,
            namespaceListOptions: { prefix: 'rag-' },
          },
        ],
      }),
    );
    assert.deepEqual(listOut[0]?.[0]?.json.namespaces, [
      { id: 'rag-archive-1' },
      { id: 'rag-archive-2' },
      { id: 'rag-kb' },
    ]);
    assert.equal(listOut[0]?.[0]?.json.pages_fetched, 2);

    // 3. Namespace metadata & schema
    const metaOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          { resource: 'namespace', operation: 'metadata', namespace: 'rag-kb' },
          { resource: 'namespace', operation: 'schema', namespace: 'rag-kb' },
        ],
      }),
    );
    assert.equal(metaOut[0]?.[0]?.json.approx_row_count, 3);
    assert.deepEqual((metaOut[0]?.[1]?.json as Record<string, unknown>).content, {
      type: 'string',
      full_text_search: true,
    });

    // 4. Patch document by row and by filter
    const patchOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'document',
            operation: 'patch',
            namespace: 'rag-kb',
            patchMode: 'rows',
            patchRows: JSON.stringify([{ id: 'doc-1', verified: true }]),
            patchOptions: { returnAffectedIds: true },
          },
          {
            resource: 'document',
            operation: 'patch',
            namespace: 'rag-kb',
            patchMode: 'filter',
            patchByFilter: JSON.stringify({
              filters: ['category', 'Eq', 'docs'],
              patch: { tier: 'public' },
            }),
            patchOptions: { returnAffectedIds: true },
          },
        ],
      }),
    );
    assert.deepEqual(patchOut[0]?.[0]?.json.patched_ids, ['doc-1']);
    assert.equal(patchOut[0]?.[1]?.json.rows_patched, 2);

    // 5. Vector query with filter
    const vecOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'query',
            operation: 'vector',
            namespace: 'rag-kb',
            vectorAttribute: 'vector',
            algorithm: 'ANN',
            vector: '[1, 0, 0]',
            topK: 2,
            filters: '["category","Eq","docs"]',
            includeAttributes: 'title,category,verified',
            queryOptions: { consistencyLevel: 'strong' },
          },
        ],
      }),
    );
    const vecRows = vecOut[0]?.[0]?.json.rows as Array<Record<string, unknown>>;
    assert.equal(vecRows.length, 2);
    assert.equal(vecRows[0]?.id, 'doc-1');
    assert.equal(vecRows[0]?.verified, true);

    // 6. BM25 full-text query
    const bm25Out = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'query',
            operation: 'bm25',
            namespace: 'rag-kb',
            textAttribute: 'content',
            queryText: 'RRF BM25',
            topK: 3,
            includeAttributes: 'title,content',
            queryOptions: { lastAsPrefix: true },
          },
        ],
      }),
    );
    const bm25Rows = bm25Out[0]?.[0]?.json.rows as Array<Record<string, unknown>>;
    assert.equal(bm25Rows[0]?.id, 'doc-2');

    // 7. Hybrid query (Vector + BM25 fused via RRF)
    const hybridOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'query',
            operation: 'hybrid',
            namespace: 'rag-kb',
            vectorAttribute: 'vector',
            algorithm: 'ANN',
            vector: '[0.95, 0.05, 0]',
            textAttribute: 'content',
            queryText: 'BM25 RRF vector',
            rerankMode: 'rrf',
            rrfRankConstant: 60,
            vectorWeight: 1,
            bm25Weight: 1.5,
            topK: 2,
            filters: '["category","Eq","docs"]',
            includeAttributes: 'title,content',
            queryOptions: { subqueryTopK: 5 },
          },
        ],
      }),
    );
    const hybridResults = hybridOut[0]?.[0]?.json.results as Array<{ rows: Array<Record<string, unknown>> }>;
    assert.equal(hybridResults.length, 1);
    assert.equal(hybridResults[0]?.rows[0]?.id, 'doc-2');

    // 7b. Hybrid query with native rerank model mode & custom raw query
    const modelHybridOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'query',
            operation: 'hybrid',
            namespace: 'rag-kb',
            vectorAttribute: 'vector',
            algorithm: 'kNN',
            vector: '[0.95, 0.05, 0]',
            textAttribute: 'content',
            queryText: 'hybrid vector search',
            rerankMode: 'model',
            rerankModel: 'rerank-2.5',
            rerankAttribute: 'content',
            topK: 2,
            includeAttributes: 'title,content',
          },
          {
            resource: 'query',
            operation: 'custom',
            namespace: 'rag-kb',
            queryBody: JSON.stringify({
              rank_by: ['content', 'BM25', 'serverless'],
              top_k: 2,
              include_attributes: ['title'],
            }),
          },
        ],
      }),
    );
    const modelHybridReq = server.requests[server.requests.length - 2];
    assert.deepEqual((modelHybridReq?.body as Record<string, unknown>).rerank_by, {
      model: 'rerank-2.5',
      attribute: 'content',
      query: 'hybrid vector search',
    });
    const customRows = modelHybridOut[0]?.[1]?.json.rows as Array<Record<string, unknown>>;
    assert.equal(customRows[0]?.id, 'doc-1');

    // 8. Aggregation query with group_by
    const aggOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'query',
            operation: 'aggregate',
            namespace: 'rag-kb',
            aggregateBy: JSON.stringify({ doc_count: ['Count'], total_views: ['Sum', 'views'] }),
            groupBy: JSON.stringify(['category']),
          },
        ],
      }),
    );
    assert.deepEqual(aggOut[0]?.[0]?.json.aggregation_groups, [
      { category: 'billing', doc_count: 1, total_views: 5 },
      { category: 'docs', doc_count: 2, total_views: 35 },
    ]);

    // 9. Composite write + delete document + deleteAll namespace
    const writeOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'document',
            operation: 'write',
            namespace: 'rag-kb',
            writeUpsertRows: JSON.stringify([{ id: 'doc-4', vector: [0, 0, 1], content: 'temp', category: 'temp' }]),
            writeDeletes: JSON.stringify(['doc-3']),
            writeOptions: { returnAffectedIds: true },
          },
        ],
      }),
    );
    assert.deepEqual(writeOut[0]?.[0]?.json.upserted_ids, ['doc-4']);
    assert.deepEqual(writeOut[0]?.[0]?.json.deleted_ids, ['doc-3']);

    const delDocOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          {
            resource: 'document',
            operation: 'delete',
            namespace: 'rag-kb',
            deleteMode: 'filter',
            deleteByFilter: JSON.stringify(['category', 'Eq', 'temp']),
            deleteOptions: { returnAffectedIds: true },
          },
        ],
      }),
    );
    assert.deepEqual(delDocOut[0]?.[0]?.json.deleted_ids, ['doc-4']);

    const delNsOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [
          { resource: 'namespace', operation: 'deleteAll', namespace: 'rag-archive-1' },
        ],
      }),
    );
    assert.equal(delNsOut[0]?.[0]?.json.status, 'OK');
  } finally {
    await server.stop();
  }
});

test('Retries transient 429 backpressure and redacts API key from upstream error envelopes', async () => {
  const server = new MockTurbopufferServer('tpuf_top_secret_leak_check_999');
  const baseUrl = await server.start();
  server.seedNamespace('retry-ns');
  const node = new Turbopuffer();
  const credentials = {
    apiKey: server.apiKey,
    region: 'aws-us-east-1',
    baseUrl,
  };

  try {
    // Inject transient 429 followed by success
    server.enqueueFault({
      statusCode: 429,
      headers: { 'retry-after-ms': '1' },
      body: {
        status: 'error',
        error: 'Too many concurrent writes',
        help_url: 'https://turbopuffer.com/docs/errors#too-many-concurrent-writes',
      },
    });

    const recovered = await node.execute.call(
      createMockExecuteContext({
        credentials,
        parametersByItem: [{ resource: 'namespace', operation: 'metadata', namespace: 'retry-ns' }],
      }),
    );
    assert.equal(recovered[0]?.[0]?.json.approx_row_count, 0);
    assert.equal(server.requests.length, 2);

    // Inject non-retryable 403 error whose body echoes the secret token -> must be redacted
    server.enqueueFault({
      statusCode: 403,
      body: {
        status: 'error',
        error: `Key ${server.apiKey} lacks read role`,
        help_url: 'https://turbopuffer.com/docs/auth',
      },
    });

    const continueOut = await node.execute.call(
      createMockExecuteContext({
        credentials,
        continueOnFail: true,
        parametersByItem: [{ resource: 'namespace', operation: 'metadata', namespace: 'retry-ns' }],
      }),
    );

    const errItem = continueOut[0]?.[0];
    assert.ok(errItem);
    assert.equal(errItem.json.statusCode, 403);
    assert.equal(errItem.json.helpUrl, 'https://turbopuffer.com/docs/auth');
    assert.equal(String(errItem.json.error).includes(server.apiKey), false);
    assert.equal(String(errItem.json.error).includes('[REDACTED]'), true);
    assert.deepEqual(errItem.pairedItem, { item: 0 });

    // Invalid credential fails cleanly with 401 and no secret leakage
    await assert.rejects(
      async () =>
        node.execute.call(
          createMockExecuteContext({
            credentials: { apiKey: 'tpuf_wrong_key_123', region: 'aws-us-east-1', baseUrl },
            parametersByItem: [{ resource: 'namespace', operation: 'metadata', namespace: 'retry-ns' }],
          }),
        ),
      (err: Error) => {
        assert.match(err.message, /401/);
        assert.equal(err.message.includes('tpuf_wrong_key_123'), false);
        return true;
      },
    );
  } finally {
    await server.stop();
  }
});
