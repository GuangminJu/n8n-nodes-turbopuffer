import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { Turbopuffer } from '../src/nodes/Turbopuffer/Turbopuffer.node';

test('RAG example workflow JSON is valid, importable, aligned with Turbopuffer node schema, and secret-free', () => {
  const workflowPath = path.resolve(__dirname, '..', '..', 'examples', 'rag-hybrid-search-workflow.json');
  const raw = fs.readFileSync(workflowPath, 'utf8');

  // Ensure no hardcoded live API keys exist in the template
  assert.equal(/tpuf_[A-Za-z0-9]{10,}/.test(raw), false);
  assert.equal(/sk-[A-Za-z0-9]{16,}/.test(raw), false);

  const workflow = JSON.parse(raw) as {
    name: string;
    nodes: Array<{
      id: string;
      name: string;
      type: string;
      typeVersion: number;
      position: [number, number];
      parameters: Record<string, unknown>;
      credentials?: Record<string, unknown>;
    }>;
    connections: Record<string, { main?: Array<Array<{ node: string; type: string; index: number }>> }>;
    settings: Record<string, unknown>;
  };

  assert.ok(workflow.name.length > 0);
  assert.ok(Array.isArray(workflow.nodes) && workflow.nodes.length >= 5);

  const nodeNames = new Set(workflow.nodes.map((n) => n.name));
  for (const [source, outputs] of Object.entries(workflow.connections)) {
    assert.ok(nodeNames.has(source), `Connection source "${source}" must exist in nodes`);
    for (const branch of outputs.main ?? []) {
      for (const edge of branch) {
        assert.ok(nodeNames.has(edge.node), `Connection target "${edge.node}" must exist in nodes`);
      }
    }
  }

  const tpufNodes = workflow.nodes.filter((n) => n.type === 'n8n-nodes-turbopuffer.turbopuffer');
  assert.equal(tpufNodes.length, 2, 'Expected both upsert and hybrid query Turbopuffer nodes in RAG workflow');

  const nodeDef = new Turbopuffer();
  const declaredPropNames = new Set(nodeDef.description.properties.map((p) => p.name));

  for (const tpufNode of tpufNodes) {
    assert.ok(tpufNode.credentials && 'turbopufferApi' in tpufNode.credentials);
    for (const paramKey of Object.keys(tpufNode.parameters)) {
      assert.ok(
        declaredPropNames.has(paramKey),
        `Workflow node "${tpufNode.name}" references undeclared Turbopuffer parameter "${paramKey}"`,
      );
    }
  }

  const upsertNode = tpufNodes.find((n) => n.parameters.operation === 'upsert');
  const hybridNode = tpufNodes.find((n) => n.parameters.operation === 'hybrid');
  assert.ok(upsertNode, 'Workflow must include a document upsert node');
  assert.ok(hybridNode, 'Workflow must include a hybrid query node');
  assert.equal(upsertNode.parameters.resource, 'document');
  assert.equal(hybridNode.parameters.resource, 'query');
  assert.equal(hybridNode.parameters.rerankMode, 'rrf');
});
