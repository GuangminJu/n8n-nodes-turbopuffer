# n8n-nodes-turbopuffer

Community [n8n](https://n8n.io) node for [Turbopuffer](https://turbopuffer.com) serverless vector and full-text search (REST v1/v2), written in strict TypeScript with zero external runtime dependencies and `usableAsTool: true` for n8n AI Agent workflows.

Because it ships with no external runtime dependencies (only `peerDependencies: { "n8n-workflow": "*" }` and native Node `fetch`), it satisfies n8n Cloud's dependency requirement for verified community nodes.

## Operations

Endpoint paths match Turbopuffer's live mixed `/v1` and `/v2` REST surface (`@turbopuffer/turbopuffer@2.16.0`):

| Resource | Operation | Endpoint | Notes |
| --- | --- | --- | --- |
| **Namespace** | List | `GET /v1/namespaces` | `prefix`, `cursor`, `page_size`, plus `returnAll` cursor pagination |
| **Namespace** | Metadata | `GET /v2/namespaces/{ns}/metadata` | Namespace statistics and metadata |
| **Namespace** | Schema | `GET /v1/namespaces/{ns}/schema` | Namespace attribute schema |
| **Namespace** | Delete All | `DELETE /v2/namespaces/{ns}` | Delete an entire namespace |
| **Document** | Write | `POST /v2/namespaces/{ns}` | Composite write (`upsert_rows`/`upsert_columns`, `patch_rows`/`patch_columns`/`patch_by_filter`, `deletes`/`delete_by_filter`, conditions, `copy_from_namespace`, `branch_from_namespace`) |
| **Document** | Upsert | `POST /v2/namespaces/{ns}` | Row or columnar upsert with `distance_metric`, `schema`, `upsert_condition`, `create_namespace`, `disable_backpressure`, `return_affected_ids` |
| **Document** | Patch | `POST /v2/namespaces/{ns}` | Patch by rows, columns, or filter (`patch_condition`, `patch_by_filter_allow_partial`, `return_affected_ids`) |
| **Document** | Delete | `POST /v2/namespaces/{ns}` | Delete by IDs or filter (`delete_condition`, `delete_by_filter_allow_partial`, `return_affected_ids`) |
| **Query** | Vector | `POST /v2/namespaces/{ns}/query` | `ANN` / `kNN` vector ranking with `filters`, `top_k`, `offset`, attribute projections, `consistency`, `vector_encoding` |
| **Query** | BM25 | `POST /v2/namespaces/{ns}/query` | Full-text BM25 ranking with optional `last_as_prefix: true` or raw `rank_by` override |
| **Query** | Hybrid | `POST /v2/namespaces/{ns}/query` | Multi-query Vector + BM25 (`queries: [...]`) with server-side RRF (`["RRF", { rank_constant, weights }]`) or native rerank model |
| **Query** | Aggregate | `POST /v2/namespaces/{ns}/query` | `aggregate_by`, optional `group_by`, `filters`, `consistency` |
| **Query** | Custom | `POST /v2/namespaces/{ns}/query` | Raw JSON query payload |

Supports multi-item execution with `pairedItem` tracking, `continueOnFail`, retries with backoff on `408`/`409`/`429`/`5xx` (honoring `x-should-retry`, `retry-after-ms`, and `retry-after`), and `{ status: "error", error, help_url }` error envelope parsing.

## Credentials (`TurbopufferApi`)

- **API Key**: Turbopuffer API key (`tpuf_...`), password-masked in n8n and sent as `Authorization: Bearer <API Key>`.
- **Region**: All 20 AWS/GCP cloud regions (11 AWS + 9 GCP, defaulting to `aws-us-east-1`, resolving to `https://{region}.turbopuffer.com`), plus **Custom Region**.
- **Base URL Override**: Optional override for BYOC, private networking, or local mock servers (supports `{region}` substitution; requires `https://` except loopback `http://`).

The credential test calls `GET /v1/namespaces?page_size=1`.

## Secret Handling

`ApiKey` stores the key in an ECMAScript private `#value` field, rejects `\r`/`\n`/`\0` control characters, returns `[REDACTED]` from `toString()`/`toJSON()`/`valueOf()` and `ApiKey([REDACTED])` from `util.inspect`, and scrubs echoed key occurrences from upstream error responses and `continueOnFail` items.

## Example Workflow

`examples/rag-hybrid-search-workflow.json` is an importable 7-node n8n RAG workflow (Webhook Trigger -> Generate Document & Query Embeddings -> Turbopuffer Upsert -> Turbopuffer Hybrid Vector + BM25 RRF Search -> Assemble Grounded Context -> LLM Answer -> Respond with Citations).

## Build & Test

Requires Node.js `>=18.17.0`.

```bash
npm install
npm run typecheck
npm run build
npm test
```

`npm test` compiles the test suite and runs 13 `node:test` specs against a local mock Turbopuffer HTTP server (covering all 13 v1/v2 operations, hybrid RRF/rerank queries, retries, error envelopes, `#value` secret redaction, and example workflow validation).

## Local Install in Self-Hosted n8n

```bash
npm run build
npm pack
# Install the generated tarball into your n8n custom nodes directory (e.g. ~/.n8n/custom)
```

## License

MIT
