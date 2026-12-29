import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseDeleteDocumentsInput,
  parsePatchDocumentsInput,
  parseUpsertDocumentsInput,
  parseWriteDocumentsInput,
} from '../src/domain/documents';
import { NamespaceName, parseListNamespacesInput } from '../src/domain/namespace';
import {
  parseAggregateQueryInput,
  parseBm25QueryInput,
  parseCustomQueryInput,
  parseHybridQueryInput,
  parseVectorQueryInput,
} from '../src/domain/query';
import {
  buildDeleteDocumentsRequest,
  buildPatchDocumentsRequest,
  buildUpsertDocumentsRequest,
  buildWriteDocumentsRequest,
} from '../src/requests/documentRequests';
import {
  buildDeleteNamespaceRequest,
  buildListNamespacesRequest,
  buildNamespaceMetadataRequest,
  buildNamespaceSchemaRequest,
} from '../src/requests/namespaceRequests';
import {
  buildAggregateQueryRequest,
  buildBm25QueryRequest,
  buildCustomQueryRequest,
  buildHybridQueryRequest,
  buildVectorQueryRequest,
} from '../src/requests/queryRequests';

test('Namespace request builders emit exact Turbopuffer v1/v2 routes', () => {
  const listParsed = parseListNamespacesInput({ prefix: 'kb-', cursor: 'kb-10', pageSize: 25, returnAll: false });
  assert.equal(listParsed.ok, true);
  if (!listParsed.ok) return;

  assert.deepEqual(buildListNamespacesRequest(listParsed.value), {
    method: 'GET',
    path: '/v1/namespaces',
    query: { prefix: 'kb-', cursor: 'kb-10', page_size: 25 },
  });

  const ns = NamespaceName.parse('kb-prod.v2');
  assert.equal(ns.ok, true);
  if (!ns.ok) return;

  assert.deepEqual(buildNamespaceMetadataRequest(ns.value), {
    method: 'GET',
    path: '/v2/namespaces/kb-prod.v2/metadata',
  });
  assert.deepEqual(buildNamespaceSchemaRequest(ns.value), {
    method: 'GET',
    path: '/v1/namespaces/kb-prod.v2/schema',
  });
  assert.deepEqual(buildDeleteNamespaceRequest(ns.value), {
    method: 'DELETE',
    path: '/v2/namespaces/kb-prod.v2',
  });
});

test('Document request builders emit POST /v2/namespaces/{ns} payloads for write/upsert/patch/delete', () => {
  const upsert = parseUpsertDocumentsInput({
    namespace: 'docs',
    upsertRows: '[{"id":"d1","vector":[0.5,0.5],"content":"hello"}]',
    distanceMetric: 'cosine_distance',
    schema: '{"content":{"type":"string","full_text_search":true}}',
    returnAffectedIds: true,
  });
  assert.equal(upsert.ok, true);
  if (upsert.ok) {
    assert.deepEqual(buildUpsertDocumentsRequest(upsert.value), {
      method: 'POST',
      path: '/v2/namespaces/docs',
      body: {
        upsert_rows: [{ id: 'd1', vector: [0.5, 0.5], content: 'hello' }],
        distance_metric: 'cosine_distance',
        schema: { content: { type: 'string', full_text_search: true } },
        return_affected_ids: true,
      },
    });
  }

  const patch = parsePatchDocumentsInput({
    namespace: 'docs',
    patchByFilter: '{"filters":["status","Eq","draft"],"patch":{"status":"live"}}',
    patchByFilterAllowPartial: true,
  });
  assert.equal(patch.ok, true);
  if (patch.ok) {
    assert.deepEqual(buildPatchDocumentsRequest(patch.value), {
      method: 'POST',
      path: '/v2/namespaces/docs',
      body: {
        patch_by_filter: {
          filters: ['status', 'Eq', 'draft'],
          patch: { status: 'live' },
        },
        patch_by_filter_allow_partial: true,
      },
    });
  }

  const del = parseDeleteDocumentsInput({
    namespace: 'docs',
    deletes: '["d1", 42]',
    deleteCondition: '["locked","Eq",false]',
  });
  assert.equal(del.ok, true);
  if (del.ok) {
    assert.deepEqual(buildDeleteDocumentsRequest(del.value), {
      method: 'POST',
      path: '/v2/namespaces/docs',
      body: {
        deletes: ['d1', 42],
        delete_condition: ['locked', 'Eq', false],
      },
    });
  }

  const composite = parseWriteDocumentsInput({
    namespace: 'docs',
    upsertRows: '[{"id":"d2","title":"new"}]',
    patchRows: '[{"id":"d1","title":"updated"}]',
    deletes: '["d0"]',
  });
  assert.equal(composite.ok, true);
  if (composite.ok) {
    assert.deepEqual(buildWriteDocumentsRequest(composite.value), {
      method: 'POST',
      path: '/v2/namespaces/docs',
      body: {
        upsert_rows: [{ id: 'd2', title: 'new' }],
        patch_rows: [{ id: 'd1', title: 'updated' }],
        deletes: ['d0'],
      },
    });
  }
});

test('Query request builders emit vector, BM25, hybrid RRF/model, aggregate, and custom POST /v2/namespaces/{ns}/query payloads', () => {
  const vec = parseVectorQueryInput({
    namespace: 'docs',
    vectorAttribute: 'embedding',
    algorithm: 'kNN',
    vector: '[0.1, 0.9]',
    topK: 5,
    filters: '["category","Eq","guide"]',
    includeAttributes: 'title,content',
    consistencyLevel: 'strong',
  });
  assert.equal(vec.ok, true);
  if (vec.ok) {
    assert.deepEqual(buildVectorQueryRequest(vec.value), {
      method: 'POST',
      path: '/v2/namespaces/docs/query',
      body: {
        rank_by: ['embedding', 'kNN', [0.1, 0.9]],
        filters: ['category', 'Eq', 'guide'],
        include_attributes: ['title', 'content'],
        top_k: 5,
        consistency: { level: 'strong' },
      },
    });
  }

  const bm25 = parseBm25QueryInput({
    namespace: 'docs',
    textAttribute: 'content',
    queryText: 'turbopuf',
    lastAsPrefix: true,
    topK: 8,
  });
  assert.equal(bm25.ok, true);
  if (bm25.ok) {
    assert.deepEqual(buildBm25QueryRequest(bm25.value), {
      method: 'POST',
      path: '/v2/namespaces/docs/query',
      body: {
        rank_by: ['content', 'BM25', 'turbopuf', { last_as_prefix: true }],
        top_k: 8,
      },
    });
  }

  const hybrid = parseHybridQueryInput({
    namespace: 'docs',
    vector: '[1, 0]',
    textAttribute: 'content',
    queryText: 'hybrid vector search',
    topK: 4,
    subqueryTopK: 12,
    filters: '["published","Eq",true]',
    rerankMode: 'rrf',
    rrfRankConstant: 60,
    vectorWeight: 1.5,
    bm25Weight: 1,
  });
  assert.equal(hybrid.ok, true);
  if (hybrid.ok) {
    assert.deepEqual(buildHybridQueryRequest(hybrid.value), {
      method: 'POST',
      path: '/v2/namespaces/docs/query',
      body: {
        queries: [
          {
            rank_by: ['vector', 'ANN', [1, 0]],
            top_k: 12,
            filters: ['published', 'Eq', true],
          },
          {
            rank_by: ['content', 'BM25', 'hybrid vector search'],
            top_k: 12,
            filters: ['published', 'Eq', true],
          },
        ],
        rerank_by: ['RRF', { rank_constant: 60, weights: [1.5, 1] }],
        limit: 4,
      },
    });
  }

  const agg = parseAggregateQueryInput({
    namespace: 'docs',
    aggregateBy: '{"total":["Count"],"views":["Sum","views"]}',
    groupBy: '["category"]',
    filters: '["published","Eq",true]',
  });
  assert.equal(agg.ok, true);
  if (agg.ok) {
    assert.deepEqual(buildAggregateQueryRequest(agg.value), {
      method: 'POST',
      path: '/v2/namespaces/docs/query',
      body: {
        aggregate_by: { total: ['Count'], views: ['Sum', 'views'] },
        group_by: ['category'],
        filters: ['published', 'Eq', true],
      },
    });
  }

  const custom = parseCustomQueryInput({
    namespace: 'docs',
    queryBody: '{"rank_by":["id","desc"],"top_k":3}',
  });
  assert.equal(custom.ok, true);
  if (custom.ok) {
    assert.deepEqual(buildCustomQueryRequest(custom.value), {
      method: 'POST',
      path: '/v2/namespaces/docs/query',
      body: { rank_by: ['id', 'desc'], top_k: 3 },
    });
  }
});
