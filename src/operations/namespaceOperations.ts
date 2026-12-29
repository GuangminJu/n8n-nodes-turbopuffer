import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { NamespaceName, parseListNamespacesInput } from '../domain/namespace';
import {
  buildDeleteNamespaceRequest,
  buildListNamespacesRequest,
  buildNamespaceMetadataRequest,
  buildNamespaceSchemaRequest,
} from '../requests/namespaceRequests';
import { TurbopufferClient } from '../transport/client';

export type NamespaceOperation = 'list' | 'metadata' | 'schema' | 'deleteAll';

const MAX_LIST_PAGES = 1000;

export const namespaceOperationsProperty: INodeProperties = {
  displayName: 'Operation',
  name: 'operation',
  type: 'options',
  noDataExpression: true,
  displayOptions: {
    show: {
      resource: ['namespace'],
    },
  },
  options: [
    {
      name: 'List',
      value: 'list',
      description: 'List namespaces in the organization (GET /v1/namespaces)',
      action: 'List namespaces',
    },
    {
      name: 'Get Metadata',
      value: 'metadata',
      description: 'Retrieve namespace size, schema, index status, and timestamps (GET /v2/namespaces/{ns}/metadata)',
      action: 'Get namespace metadata',
    },
    {
      name: 'Get Schema',
      value: 'schema',
      description: 'Retrieve attribute schema definitions for a namespace (GET /v1/namespaces/{ns}/schema)',
      action: 'Get namespace schema',
    },
    {
      name: 'Delete All',
      value: 'deleteAll',
      description: 'Permanently delete a namespace and all of its documents (DELETE /v2/namespaces/{ns})',
      action: 'Delete a namespace',
    },
  ],
  default: 'list',
};

export const namespaceFields: INodeProperties[] = [
  {
    displayName: 'Namespace',
    name: 'namespace',
    type: 'string',
    required: true,
    default: '',
    placeholder: 'my-knowledge-base',
    description: 'Namespace identifier matching [A-Za-z0-9._-]{1,128}',
    displayOptions: {
      show: {
        resource: ['namespace'],
        operation: ['metadata', 'schema', 'deleteAll'],
      },
    },
  },
  {
    displayName: 'Return All',
    name: 'returnAll',
    type: 'boolean',
    default: false,
    description: 'Whether to paginate automatically through all cursor pages and return every namespace',
    displayOptions: {
      show: {
        resource: ['namespace'],
        operation: ['list'],
      },
    },
  },
  {
    displayName: 'Page Size',
    name: 'pageSize',
    type: 'number',
    default: 100,
    typeOptions: {
      minValue: 1,
      maxValue: 1000,
    },
    description: 'Maximum number of namespaces to return per page (1-1000)',
    displayOptions: {
      show: {
        resource: ['namespace'],
        operation: ['list'],
      },
    },
  },
  {
    displayName: 'Additional Options',
    name: 'namespaceListOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['namespace'],
        operation: ['list'],
      },
    },
    options: [
      {
        displayName: 'Prefix',
        name: 'prefix',
        type: 'string',
        default: '',
        description: 'Only return namespaces whose names start with this prefix',
      },
      {
        displayName: 'Cursor',
        name: 'cursor',
        type: 'string',
        default: '',
        description: 'Pagination cursor from a previous list response',
      },
    ],
  },
];

interface ListNamespacesResponse extends IDataObject {
  namespaces?: Array<{ id: string }>;
  next_cursor?: string;
}

export async function executeNamespaceOperation(
  context: IExecuteFunctions,
  client: TurbopufferClient,
  operation: NamespaceOperation,
  itemIndex: number,
): Promise<IDataObject> {
  switch (operation) {
    case 'list': {
      const returnAll = context.getNodeParameter('returnAll', itemIndex, false);
      const pageSize = context.getNodeParameter('pageSize', itemIndex, 100);
      const options = context.getNodeParameter('namespaceListOptions', itemIndex, {}) as IDataObject;

      const parsed = parseListNamespacesInput({
        returnAll,
        pageSize,
        prefix: options.prefix,
        cursor: options.cursor,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }

      if (!parsed.value.returnAll) {
        return await client.send<ListNamespacesResponse>(buildListNamespacesRequest(parsed.value));
      }

      const collected: Array<{ id: string }> = [];
      let nextCursor = parsed.value.cursor;
      let pagesFetched = 0;

      while (pagesFetched < MAX_LIST_PAGES) {
        const page = await client.send<ListNamespacesResponse>(
          buildListNamespacesRequest({
            ...(parsed.value.prefix !== undefined ? { prefix: parsed.value.prefix } : {}),
            ...(parsed.value.pageSize !== undefined ? { pageSize: parsed.value.pageSize } : {}),
            ...(nextCursor !== undefined ? { cursor: nextCursor } : {}),
          }),
        );
        pagesFetched += 1;
        if (Array.isArray(page.namespaces)) {
          collected.push(...page.namespaces);
        }
        if (typeof page.next_cursor === 'string' && page.next_cursor.length > 0) {
          nextCursor = page.next_cursor;
        } else {
          break;
        }
      }

      return {
        namespaces: collected,
        pages_fetched: pagesFetched,
      };
    }

    case 'metadata': {
      const nsResult = NamespaceName.parse(context.getNodeParameter('namespace', itemIndex));
      if (!nsResult.ok) {
        throw new NodeOperationError(context.getNode(), nsResult.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildNamespaceMetadataRequest(nsResult.value));
    }

    case 'schema': {
      const nsResult = NamespaceName.parse(context.getNodeParameter('namespace', itemIndex));
      if (!nsResult.ok) {
        throw new NodeOperationError(context.getNode(), nsResult.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildNamespaceSchemaRequest(nsResult.value));
    }

    case 'deleteAll': {
      const nsResult = NamespaceName.parse(context.getNodeParameter('namespace', itemIndex));
      if (!nsResult.ok) {
        throw new NodeOperationError(context.getNode(), nsResult.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildDeleteNamespaceRequest(nsResult.value));
    }
  }
}
