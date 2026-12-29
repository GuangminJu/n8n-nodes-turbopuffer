import { ListNamespacesInput, NamespaceName } from '../domain/namespace';
import { TurbopufferHttpRequest } from './httpRequest';

export function buildListNamespacesRequest(
  input: Pick<ListNamespacesInput, 'prefix' | 'cursor' | 'pageSize'>,
): TurbopufferHttpRequest {
  const query: Record<string, string | number> = {};
  if (input.prefix !== undefined) {
    query.prefix = input.prefix;
  }
  if (input.cursor !== undefined) {
    query.cursor = input.cursor;
  }
  if (input.pageSize !== undefined) {
    query.page_size = input.pageSize;
  }

  return {
    method: 'GET',
    path: '/v1/namespaces',
    ...(Object.keys(query).length > 0 ? { query } : {}),
  };
}

export function buildNamespaceMetadataRequest(namespace: NamespaceName): TurbopufferHttpRequest {
  return {
    method: 'GET',
    path: `/v2/namespaces/${namespace.toPathSegment()}/metadata`,
  };
}

export function buildNamespaceSchemaRequest(namespace: NamespaceName): TurbopufferHttpRequest {
  return {
    method: 'GET',
    path: `/v1/namespaces/${namespace.toPathSegment()}/schema`,
  };
}

export function buildDeleteNamespaceRequest(namespace: NamespaceName): TurbopufferHttpRequest {
  return {
    method: 'DELETE',
    path: `/v2/namespaces/${namespace.toPathSegment()}`,
  };
}
