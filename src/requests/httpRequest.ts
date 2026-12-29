export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';

export interface TurbopufferHttpRequest {
  readonly method: HttpMethod;
  readonly path: string;
  readonly query?: Readonly<Record<string, string | number>>;
  readonly body?: Readonly<Record<string, unknown>>;
}
