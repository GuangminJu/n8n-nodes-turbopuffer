import http from 'node:http';
import { AddressInfo } from 'node:net';

export interface RecordedRequest {
  readonly method: string;
  readonly path: string;
  readonly query: Record<string, string>;
  readonly headers: http.IncomingHttpHeaders;
  readonly body: unknown;
}

export interface InjectedFault {
  readonly statusCode: number;
  readonly body: unknown;
  readonly headers?: Record<string, string>;
}

interface StoredNamespace {
  readonly createdAt: string;
  updatedAt: string;
  schema: Record<string, unknown>;
  docs: Map<string, Record<string, unknown>>;
}

export class MockTurbopufferServer {
  readonly #expectedApiKey: string;
  readonly #namespaces = new Map<string, StoredNamespace>();
  readonly #requests: RecordedRequest[] = [];
  readonly #faultQueue: InjectedFault[] = [];
  #server: http.Server | undefined;
  #baseUrl = '';

  constructor(expectedApiKey = 'tpuf_test_secret_token_987654321') {
    this.#expectedApiKey = expectedApiKey;
  }

  get apiKey(): string {
    return this.#expectedApiKey;
  }

  get baseUrl(): string {
    return this.#baseUrl;
  }

  get requests(): readonly RecordedRequest[] {
    return this.#requests;
  }

  clearRequests(): void {
    this.#requests.length = 0;
  }

  seedNamespace(
    name: string,
    docs: Array<Record<string, unknown>> = [],
    schema: Record<string, unknown> = {},
  ): void {
    const now = '2026-12-29T12:00:00Z';
    const map = new Map<string, Record<string, unknown>>();
    for (const doc of docs) {
      map.set(String(doc.id), { ...doc });
    }
    this.#namespaces.set(name, {
      createdAt: now,
      updatedAt: now,
      schema: { id: { type: 'string' }, ...schema },
      docs: map,
    });
  }

  enqueueFault(fault: InjectedFault): void {
    this.#faultQueue.push(fault);
  }

  async start(): Promise<string> {
    this.#server = http.createServer((req, res) => {
      void this.#handleRequest(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      this.#server!.once('error', reject);
      this.#server!.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = this.#server.address() as AddressInfo;
    this.#baseUrl = `http://127.0.0.1:${addr.port}`;
    return this.#baseUrl;
  }

  async stop(): Promise<void> {
    if (!this.#server) return;
    await new Promise<void>((resolve, reject) => {
      this.#server!.close((err) => (err ? reject(err) : resolve()));
    });
    this.#server = undefined;
  }

  async #handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const method = (req.method ?? 'GET').toUpperCase();
    const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = parsedUrl.pathname;
    const query: Record<string, string> = {};
    for (const [k, v] of parsedUrl.searchParams.entries()) {
      query[k] = v;
    }

    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const rawBody = Buffer.concat(chunks).toString('utf8');
    let parsedBody: unknown = undefined;
    if (rawBody.length > 0) {
      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        this.#sendJson(res, 400, {
          status: 'error',
          error: 'Malformed JSON body',
        });
        return;
      }
    }

    this.#requests.push({
      method,
      path,
      query,
      headers: req.headers,
      body: parsedBody,
    });

    const authHeader = req.headers.authorization;
    if (authHeader !== `Bearer ${this.#expectedApiKey}`) {
      this.#sendJson(res, 401, {
        status: 'error',
        error: 'Invalid or missing API key',
        help_url: 'https://turbopuffer.com/docs/auth',
      });
      return;
    }

    const nextFault = this.#faultQueue.shift();
    if (nextFault) {
      this.#sendJson(res, nextFault.statusCode, nextFault.body, nextFault.headers);
      return;
    }

    // GET /v1/namespaces
    if (method === 'GET' && path === '/v1/namespaces') {
      const prefix = query.prefix ?? '';
      const pageSize = query.page_size ? Number.parseInt(query.page_size, 10) : 100;
      const cursor = query.cursor ?? '';

      const allNames = [...this.#namespaces.keys()]
        .filter((name) => (prefix ? name.startsWith(prefix) : true))
        .sort();

      const startIdx = cursor ? allNames.findIndex((name) => name > cursor) : 0;
      const effectiveStart = startIdx === -1 ? allNames.length : startIdx;
      const slice = allNames.slice(effectiveStart, effectiveStart + pageSize);
      const hasMore = effectiveStart + pageSize < allNames.length;

      this.#sendJson(res, 200, {
        namespaces: slice.map((id) => ({ id })),
        ...(hasMore && slice.length > 0 ? { next_cursor: slice[slice.length - 1] } : {}),
      });
      return;
    }

    // GET /v2/namespaces/:ns/metadata
    const metaMatch = /^\/v2\/namespaces\/([^/]+)\/metadata$/.exec(path);
    if (method === 'GET' && metaMatch) {
      const nsName = decodeURIComponent(metaMatch[1]!);
      const ns = this.#namespaces.get(nsName);
      if (!ns) {
        this.#sendJson(res, 404, {
          status: 'error',
          error: `namespace '${nsName}' was not found`,
          help_url: 'https://turbopuffer.com/docs/errors#namespace-not-found',
        });
        return;
      }
      this.#sendJson(res, 200, {
        approx_logical_bytes: ns.docs.size * 512,
        approx_row_count: ns.docs.size,
        created_at: ns.createdAt,
        updated_at: ns.updatedAt,
        encryption: { mode: 'default' },
        index: { status: 'up-to-date' },
        schema: ns.schema,
      });
      return;
    }

    // GET /v1/namespaces/:ns/schema
    const schemaMatch = /^\/v1\/namespaces\/([^/]+)\/schema$/.exec(path);
    if (method === 'GET' && schemaMatch) {
      const nsName = decodeURIComponent(schemaMatch[1]!);
      const ns = this.#namespaces.get(nsName);
      if (!ns) {
        this.#sendJson(res, 404, {
          status: 'error',
          error: `namespace '${nsName}' was not found`,
        });
        return;
      }
      this.#sendJson(res, 200, ns.schema);
      return;
    }

    // DELETE /v2/namespaces/:ns
    const nsMatch = /^\/v2\/namespaces\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && nsMatch) {
      const nsName = decodeURIComponent(nsMatch[1]!);
      if (!this.#namespaces.has(nsName)) {
        this.#sendJson(res, 404, {
          status: 'error',
          error: `namespace '${nsName}' was not found`,
        });
        return;
      }
      this.#namespaces.delete(nsName);
      this.#sendJson(res, 200, { status: 'OK' });
      return;
    }

    // POST /v2/namespaces/:ns (write / upsert / patch / delete)
    if (method === 'POST' && nsMatch) {
      const nsName = decodeURIComponent(nsMatch[1]!);
      const body = (parsedBody ?? {}) as Record<string, unknown>;
      let ns = this.#namespaces.get(nsName);
      if (!ns) {
        if (body.create_namespace === false) {
          this.#sendJson(res, 404, {
            status: 'error',
            error: `namespace '${nsName}' does not exist`,
          });
          return;
        }
        ns = {
          createdAt: '2026-12-29T12:00:00Z',
          updatedAt: '2026-12-29T12:00:00Z',
          schema: { id: { type: 'string' } },
          docs: new Map(),
        };
        this.#namespaces.set(nsName, ns);
      }

      if (body.schema && typeof body.schema === 'object' && !Array.isArray(body.schema)) {
        ns.schema = { ...ns.schema, ...(body.schema as Record<string, unknown>) };
      }

      const deletedIds: Array<string | number> = [];
      const patchedIds: Array<string | number> = [];
      const upsertedIds: Array<string | number> = [];

      if (Array.isArray(body.delete_by_filter)) {
        for (const [key, doc] of [...ns.docs.entries()]) {
          if (this.#matchesFilter(doc, body.delete_by_filter)) {
            ns.docs.delete(key);
            deletedIds.push(doc.id as string | number);
          }
        }
      }

      if (body.patch_by_filter && typeof body.patch_by_filter === 'object') {
        const pbf = body.patch_by_filter as { filters: unknown[]; patch: Record<string, unknown> };
        for (const [key, doc] of ns.docs.entries()) {
          if (this.#matchesFilter(doc, pbf.filters)) {
            ns.docs.set(key, { ...doc, ...pbf.patch });
            patchedIds.push(doc.id as string | number);
          }
        }
      }

      if (Array.isArray(body.upsert_rows)) {
        for (const row of body.upsert_rows as Array<Record<string, unknown>>) {
          ns.docs.set(String(row.id), { ...row });
          upsertedIds.push(row.id as string | number);
        }
      }

      if (Array.isArray(body.patch_rows)) {
        for (const row of body.patch_rows as Array<Record<string, unknown>>) {
          const existing = ns.docs.get(String(row.id));
          if (existing) {
            ns.docs.set(String(row.id), { ...existing, ...row });
            patchedIds.push(row.id as string | number);
          }
        }
      }

      if (Array.isArray(body.deletes)) {
        for (const id of body.deletes as Array<string | number>) {
          if (ns.docs.delete(String(id))) {
            deletedIds.push(id);
          }
        }
      }

      ns.updatedAt = '2026-12-29T12:05:00Z';
      const rowsAffected = upsertedIds.length + patchedIds.length + deletedIds.length;
      const returnIds = body.return_affected_ids === true;

      this.#sendJson(res, 200, {
        status: 'OK',
        message: 'write succeeded',
        rows_affected: rowsAffected,
        rows_upserted: upsertedIds.length,
        rows_patched: patchedIds.length,
        rows_deleted: deletedIds.length,
        ...(returnIds && upsertedIds.length > 0 ? { upserted_ids: upsertedIds } : {}),
        ...(returnIds && patchedIds.length > 0 ? { patched_ids: patchedIds } : {}),
        ...(returnIds && deletedIds.length > 0 ? { deleted_ids: deletedIds } : {}),
        billing: { billable_logical_bytes_written: Math.max(64, rowsAffected * 256) },
        performance: { server_total_ms: 4 },
      });
      return;
    }

    // POST /v2/namespaces/:ns/query
    const queryMatch = /^\/v2\/namespaces\/([^/]+)\/query$/.exec(path);
    if (method === 'POST' && queryMatch) {
      const nsName = decodeURIComponent(queryMatch[1]!);
      const ns = this.#namespaces.get(nsName);
      if (!ns) {
        this.#sendJson(res, 404, {
          status: 'error',
          error: `namespace '${nsName}' was not found`,
        });
        return;
      }

      const body = (parsedBody ?? {}) as Record<string, unknown>;
      const billing = {
        billable_logical_bytes_queried: 1024,
        billable_logical_bytes_returned: 512,
      };
      const performance = {
        approx_namespace_size: ns.docs.size,
        cache_hit_ratio: 1,
        cache_temperature: 'hot',
        exhaustive_search_count: 0,
        query_execution_ms: 3,
        server_total_ms: 5,
      };

      // Multi-query / hybrid path
      if (Array.isArray(body.queries)) {
        const subResults = (body.queries as Array<Record<string, unknown>>).map((sub) =>
          this.#executeSingleQuery(ns, sub),
        );
        if (body.rerank_by !== undefined) {
          // Fuse sub-query rows deterministically using RRF scores.
          const scores = new Map<string, { row: Record<string, unknown>; score: number }>();
          const rrfK =
            Array.isArray(body.rerank_by) &&
            body.rerank_by[0] === 'RRF' &&
            typeof body.rerank_by[1] === 'object' &&
            body.rerank_by[1] !== null &&
            typeof (body.rerank_by[1] as { rank_constant?: number }).rank_constant === 'number'
              ? (body.rerank_by[1] as { rank_constant: number }).rank_constant
              : 60;
          const weights =
            Array.isArray(body.rerank_by) &&
            body.rerank_by[0] === 'RRF' &&
            typeof body.rerank_by[1] === 'object' &&
            body.rerank_by[1] !== null &&
            Array.isArray((body.rerank_by[1] as { weights?: number[] }).weights)
              ? (body.rerank_by[1] as { weights: number[] }).weights
              : subResults.map(() => 1);

          subResults.forEach((subRes, subIdx) => {
            const weight = weights[subIdx] ?? 1;
            const rows = (subRes.rows ?? []) as Array<Record<string, unknown>>;
            rows.forEach((row, rank) => {
              const key = String(row.id);
              const existing = scores.get(key);
              const delta = weight / (rrfK + rank + 1);
              if (existing) {
                existing.score += delta;
              } else {
                scores.set(key, { row, score: delta });
              }
            });
          });

          const limit = typeof body.limit === 'number' ? body.limit : 10;
          const fused = [...scores.values()]
            .sort((a, b) => b.score - a.score)
            .slice(0, limit)
            .map((entry) => ({ ...entry.row, $dist: Number(entry.score.toFixed(6)) }));

          this.#sendJson(res, 200, {
            results: [{ rows: fused }],
            billing,
            performance,
          });
          return;
        }

        this.#sendJson(res, 200, {
          results: subResults,
          billing,
          performance,
        });
        return;
      }

      const result = this.#executeSingleQuery(ns, body);
      this.#sendJson(res, 200, {
        ...result,
        billing,
        performance,
      });
      return;
    }

    this.#sendJson(res, 404, {
      status: 'error',
      error: `Unknown endpoint ${method} ${path}`,
    });
  }

  #executeSingleQuery(
    ns: StoredNamespace,
    query: Record<string, unknown>,
  ): Record<string, unknown> {
    let docs = [...ns.docs.values()];
    if (Array.isArray(query.filters)) {
      docs = docs.filter((doc) => this.#matchesFilter(doc, query.filters as unknown[]));
    }

    if (query.aggregate_by && typeof query.aggregate_by === 'object') {
      const aggSpec = query.aggregate_by as Record<string, unknown[]>;
      if (Array.isArray(query.group_by) && query.group_by.length > 0) {
        const groupAttr = String(query.group_by[0]);
        const groups = new Map<string, Array<Record<string, unknown>>>();
        for (const doc of docs) {
          const key = String(doc[groupAttr] ?? 'null');
          const list = groups.get(key) ?? [];
          list.push(doc);
          groups.set(key, list);
        }
        const aggregationGroups = [...groups.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([groupVal, groupDocs]) => ({
            [groupAttr]: groupVal,
            ...this.#computeAggregations(aggSpec, groupDocs),
          }));
        return { aggregation_groups: aggregationGroups };
      }

      return { aggregations: this.#computeAggregations(aggSpec, docs) };
    }

    const rankBy = query.rank_by as unknown[] | undefined;
    let scored: Array<Record<string, unknown>> = docs.map((d) => ({ ...d }));

    if (Array.isArray(rankBy) && rankBy.length >= 3 && (rankBy[1] === 'ANN' || rankBy[1] === 'kNN')) {
      const attr = String(rankBy[0]);
      const target = rankBy[2] as number[];
      scored = docs
        .map((doc) => {
          const vec = Array.isArray(doc[attr]) ? (doc[attr] as number[]) : [];
          const dist = this.#cosineDistance(vec, target);
          return { ...doc, $dist: Number(dist.toFixed(6)) };
        })
        .sort((a, b) => (a.$dist as number) - (b.$dist as number));
    } else if (Array.isArray(rankBy) && rankBy.length >= 3 && rankBy[1] === 'BM25') {
      const attr = String(rankBy[0]);
      const tokens = String(rankBy[2]).toLowerCase().split(/\s+/).filter(Boolean);
      scored = docs
        .map((doc) => {
          const text = String(doc[attr] ?? '').toLowerCase();
          let score = 0;
          for (const token of tokens) {
            if (text.includes(token)) score += 1;
          }
          return { ...doc, $dist: score };
        })
        .filter((doc) => (doc.$dist as number) > 0)
        .sort((a, b) => (b.$dist as number) - (a.$dist as number));
    }

    const offset = typeof query.offset === 'number' ? query.offset : 0;
    const topK = typeof query.top_k === 'number' ? query.top_k : 10;
    const projected = scored
      .slice(offset, offset + topK)
      .map((row) => this.#projectAttributes(row, query.include_attributes, query.exclude_attributes));

    return { rows: projected };
  }

  #computeAggregations(
    spec: Record<string, unknown[]>,
    docs: Array<Record<string, unknown>>,
  ): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [label, expr] of Object.entries(spec)) {
      if (!Array.isArray(expr) || expr.length === 0) continue;
      if (expr[0] === 'Count') {
        out[label] = docs.length;
      } else if (expr[0] === 'Sum' && typeof expr[1] === 'string') {
        out[label] = docs.reduce((sum, doc) => sum + Number(doc[expr[1] as string] ?? 0), 0);
      } else {
        out[label] = docs.length;
      }
    }
    return out;
  }

  #projectAttributes(
    row: Record<string, unknown>,
    include: unknown,
    exclude: unknown,
  ): Record<string, unknown> {
    if (Array.isArray(include)) {
      const out: Record<string, unknown> = { id: row.id };
      if (row.$dist !== undefined) out.$dist = row.$dist;
      for (const attr of include) {
        if (typeof attr === 'string' && attr in row) {
          out[attr] = row[attr];
        }
      }
      return out;
    }
    if (Array.isArray(exclude)) {
      const excluded = new Set(exclude.map(String));
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(row)) {
        if (!excluded.has(k)) out[k] = v;
      }
      return out;
    }
    return row;
  }

  #matchesFilter(doc: Record<string, unknown>, filter: unknown[]): boolean {
    if (filter[0] === 'And' && Array.isArray(filter[1])) {
      return (filter[1] as unknown[][]).every((sub) => this.#matchesFilter(doc, sub));
    }
    if (filter[0] === 'Or' && Array.isArray(filter[1])) {
      return (filter[1] as unknown[][]).some((sub) => this.#matchesFilter(doc, sub));
    }
    if (filter[0] === 'Not' && Array.isArray(filter[1])) {
      return !this.#matchesFilter(doc, filter[1] as unknown[]);
    }
    const [attr, op, value] = filter;
    const actual = doc[String(attr)];
    if (op === 'Eq') return actual === value;
    if (op === 'NotEq') return actual !== value;
    if (op === 'In' && Array.isArray(value)) return value.includes(actual);
    if (op === 'Gte') return typeof actual === 'number' && typeof value === 'number' && actual >= value;
    if (op === 'Lte') return typeof actual === 'number' && typeof value === 'number' && actual <= value;
    return true;
  }

  #cosineDistance(a: number[], b: number[]): number {
    if (a.length === 0 || a.length !== b.length) return 1;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i]! * b[i]!;
      normA += a[i]! * a[i]!;
      normB += b[i]! * b[i]!;
    }
    if (normA === 0 || normB === 0) return 1;
    return 1 - dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }

  #sendJson(
    res: http.ServerResponse,
    statusCode: number,
    payload: unknown,
    extraHeaders?: Record<string, string>,
  ): void {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      ...extraHeaders,
    });
    res.end(body);
  }
}
