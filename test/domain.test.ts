import assert from 'node:assert/strict';
import test from 'node:test';
import util from 'node:util';
import { ApiKey, BaseUrl, KNOWN_REGIONS, Region, parseTurbopufferConfig } from '../src/domain/credentials';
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
  parseHybridQueryInput,
  parseVectorQueryInput,
} from '../src/domain/query';

test('ApiKey hides secret in private #value across all serialization and inspection paths', () => {
  const secret = 'tpuf_super_secret_key_123456';
  const parsed = ApiKey.parse(`  ${secret}  `);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const key = parsed.value;
  assert.equal(key.toAuthorizationHeader(), `Bearer ${secret}`);
  assert.equal(String(key), '[REDACTED]');
  assert.equal(`${key}`, '[REDACTED]');
  assert.equal(key.valueOf(), '[REDACTED]');
  assert.equal(JSON.stringify({ apiKey: key }), '{"apiKey":"[REDACTED]"}');
  assert.equal(util.inspect(key), 'ApiKey([REDACTED])');
  assert.deepEqual(Object.keys(key), []);
  assert.deepEqual(Object.getOwnPropertyNames(key), []);
  assert.equal(
    key.redact(`upstream failed with token ${secret} and again ${secret}`),
    'upstream failed with token [REDACTED] and again [REDACTED]',
  );
});

test('ApiKey rejects missing, blank, or control-character values', () => {
  assert.equal(ApiKey.parse(undefined).ok, false);
  assert.equal(ApiKey.parse('   ').ok, false);
  assert.equal(ApiKey.parse('tpuf_abc\nX-Injected: 1').ok, false);
});

test('parseTurbopufferConfig builds region-scoped HTTPS baseUrl and enforces TLS for non-loopback hosts', () => {
  assert.equal(KNOWN_REGIONS.length, 20);
  assert.ok(KNOWN_REGIONS.includes('aws-us-east-1'));
  assert.ok(KNOWN_REGIONS.includes('gcp-us-central1'));

  const regionCfg = parseTurbopufferConfig({ apiKey: 'tpuf_live_1', region: 'aws-us-west-2' });
  assert.equal(regionCfg.ok, true);
  if (regionCfg.ok) {
    assert.equal(regionCfg.value.baseUrl.toString(), 'https://aws-us-west-2.turbopuffer.com');
  }

  const customRegionCfg = parseTurbopufferConfig({
    apiKey: 'tpuf_live_1',
    region: 'custom',
    customRegion: 'gcp-europe-west3',
  });
  assert.equal(customRegionCfg.ok, true);
  if (customRegionCfg.ok) {
    assert.equal(customRegionCfg.value.baseUrl.toString(), 'https://gcp-europe-west3.turbopuffer.com');
  }

  const templateBase = parseTurbopufferConfig({
    apiKey: 'tpuf_live_1',
    region: 'aws-eu-central-1',
    baseUrl: 'https://{region}.private.turbopuffer.internal///',
  });
  assert.equal(templateBase.ok, true);
  if (templateBase.ok) {
    assert.equal(templateBase.value.baseUrl.toString(), 'https://aws-eu-central-1.private.turbopuffer.internal');
  }

  const loopback = BaseUrl.parse('http://127.0.0.1:41234/');
  assert.equal(loopback.ok, true);
  if (loopback.ok) {
    assert.equal(loopback.value.toString(), 'http://127.0.0.1:41234');
  }

  const remoteHttp = BaseUrl.parse('http://aws-us-east-1.turbopuffer.com');
  assert.equal(remoteHttp.ok, false);
  if (!remoteHttp.ok) assert.equal(remoteHttp.error.code, 'InvalidBaseUrl');

  const withCreds = BaseUrl.parse('https://user:pass@aws-us-east-1.turbopuffer.com');
  assert.equal(withCreds.ok, false);

  const badRegion = Region.parse('invalid region/slash');
  assert.equal(badRegion.ok, false);
});

test('NamespaceName and ListNamespacesInput enforce Turbopuffer naming and pagination bounds', () => {
  assert.equal(NamespaceName.parse('prod_docs-v2.0').ok, true);
  assert.equal(NamespaceName.parse('../escape').ok, false);
  assert.equal(NamespaceName.parse('has space').ok, false);
  assert.equal(NamespaceName.parse('a'.repeat(129)).ok, false);

  const validList = parseListNamespacesInput({ prefix: 'rag-', pageSize: 50, returnAll: true });
  assert.equal(validList.ok, true);
  const badPageSize = parseListNamespacesInput({ pageSize: 0 });
  assert.equal(badPageSize.ok, false);
});

test('Document boundary parsers reject empty payloads, bad IDs, malformed JSON, and non-finite vectors', () => {
  assert.equal(parseWriteDocumentsInput({ namespace: 'docs' }).ok, false);
  assert.equal(parseUpsertDocumentsInput({ namespace: 'docs', upsertRows: 'not-json' }).ok, false);
  assert.equal(
    parseUpsertDocumentsInput({ namespace: 'docs', upsertRows: JSON.stringify([{ id: -1 }]) }).ok,
    false,
  );
  assert.equal(
    parseUpsertDocumentsInput({
      namespace: 'docs',
      upsertRows: JSON.stringify([{ id: 'x'.repeat(65) }]),
    }).ok,
    false,
  );
  assert.equal(
    parseUpsertDocumentsInput({
      namespace: 'docs',
      upsertRows: [{ id: 'doc-1', vector: [0.1, Number.NaN] }],
    }).ok,
    false,
  );
  assert.equal(parsePatchDocumentsInput({ namespace: 'docs' }).ok, false);
  assert.equal(parseDeleteDocumentsInput({ namespace: 'docs' }).ok, false);
});

test('Query boundary parsers reject invalid vectors, filters, hybrid weights, and aggregations', () => {
  assert.equal(parseVectorQueryInput({ namespace: 'docs', vector: '[]' }).ok, false);
  assert.equal(parseVectorQueryInput({ namespace: 'docs', vector: '[1, "bad"]' }).ok, false);
  assert.equal(parseBm25QueryInput({ namespace: 'docs', textAttribute: 'content', queryText: '' }).ok, false);
  assert.equal(
    parseHybridQueryInput({
      namespace: 'docs',
      vector: '[0.1, 0.2]',
      textAttribute: 'content',
      queryText: 'search',
      rerankMode: 'rrf',
      vectorWeight: -1,
    }).ok,
    false,
  );
  assert.equal(parseAggregateQueryInput({ namespace: 'docs', aggregateBy: '{}' }).ok, false);
  assert.equal(
    parseVectorQueryInput({
      namespace: 'docs',
      vector: '[0.1, 0.2]',
      filters: '["only-one"]',
    }).ok,
    false,
  );
});
