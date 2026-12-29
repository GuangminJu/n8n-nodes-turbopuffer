import type { IDataObject, IExecuteFunctions, INodeProperties } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
  parseDeleteDocumentsInput,
  parsePatchDocumentsInput,
  parseUpsertDocumentsInput,
  parseWriteDocumentsInput,
} from '../domain/documents';
import {
  buildDeleteDocumentsRequest,
  buildPatchDocumentsRequest,
  buildUpsertDocumentsRequest,
  buildWriteDocumentsRequest,
} from '../requests/documentRequests';
import { TurbopufferClient } from '../transport/client';

export type DocumentOperation = 'write' | 'upsert' | 'patch' | 'delete';

export const documentOperationsProperty: INodeProperties = {
  displayName: 'Operation',
  name: 'operation',
  type: 'options',
  noDataExpression: true,
  displayOptions: {
    show: {
      resource: ['document'],
    },
  },
  options: [
    {
      name: 'Upsert',
      value: 'upsert',
      description: 'Create or replace documents in a namespace (POST /v2/namespaces/{ns})',
      action: 'Upsert documents',
    },
    {
      name: 'Patch',
      value: 'patch',
      description: 'Partially update attributes on existing documents by ID or filter',
      action: 'Patch documents',
    },
    {
      name: 'Delete',
      value: 'delete',
      description: 'Delete documents by IDs or filter expression',
      action: 'Delete documents',
    },
    {
      name: 'Write (Composite)',
      value: 'write',
      description: 'Execute a composite atomic write combining upserts, patches, and deletes',
      action: 'Write documents',
    },
  ],
  default: 'upsert',
};

export const documentFields: INodeProperties[] = [
  {
    displayName: 'Namespace',
    name: 'namespace',
    type: 'string',
    required: true,
    default: '',
    placeholder: 'my-knowledge-base',
    description: 'Target namespace matching [A-Za-z0-9._-]{1,128}',
    displayOptions: {
      show: {
        resource: ['document'],
      },
    },
  },
  // --- Upsert ---
  {
    displayName: 'Upsert Rows (JSON)',
    name: 'upsertRows',
    type: 'json',
    default: '[{"id": "doc-1", "vector": [0.1, 0.2], "content": "Hello Turbopuffer"}]',
    description: 'JSON array of row objects (each must include an "id" field)',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['upsert'],
      },
    },
  },
  {
    displayName: 'Distance Metric',
    name: 'distanceMetric',
    type: 'options',
    options: [
      { name: 'Default (Omit)', value: '' },
      { name: 'Cosine Distance', value: 'cosine_distance' },
      { name: 'Euclidean Squared', value: 'euclidean_squared' },
    ],
    default: '',
    description: 'Vector similarity metric (required when creating a namespace with vectors)',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['upsert'],
      },
    },
  },
  {
    displayName: 'Additional Options',
    name: 'upsertOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['upsert'],
      },
    },
    options: [
      {
        displayName: 'Upsert Columns (JSON)',
        name: 'upsertColumns',
        type: 'json',
        default: '',
        description: 'Columnar upsert payload with an "id" array and attribute arrays',
      },
      {
        displayName: 'Schema (JSON)',
        name: 'schema',
        type: 'json',
        default: '',
        description: 'Optional attribute schema overrides, e.g. {"content": {"type": "string", "full_text_search": true}}',
      },
      {
        displayName: 'Upsert Condition (JSON Filter)',
        name: 'upsertCondition',
        type: 'json',
        default: '',
        description: 'Conditional filter evaluated against existing documents before upserting',
      },
      {
        displayName: 'Create Namespace',
        name: 'createNamespace',
        type: 'boolean',
        default: true,
        description: 'Whether to create the namespace if it does not yet exist',
      },
      {
        displayName: 'Disable Backpressure',
        name: 'disableBackpressure',
        type: 'boolean',
        default: false,
        description: 'Whether to disable HTTP 429 write throttling during bulk ingestion',
      },
      {
        displayName: 'Return Affected IDs',
        name: 'returnAffectedIds',
        type: 'boolean',
        default: false,
        description: 'Whether to include upserted_ids in the response',
      },
    ],
  },
  // --- Patch ---
  {
    displayName: 'Patch Mode',
    name: 'patchMode',
    type: 'options',
    options: [
      { name: 'Patch Rows (JSON Array)', value: 'rows' },
      { name: 'Patch Columns (JSON Object)', value: 'columns' },
      { name: 'Patch by Filter (JSON Object)', value: 'filter' },
    ],
    default: 'rows',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['patch'],
      },
    },
  },
  {
    displayName: 'Patch Rows (JSON)',
    name: 'patchRows',
    type: 'json',
    default: '[{"id": "doc-1", "status": "published"}]',
    description: 'JSON array of partial row objects containing "id" and attributes to update',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['patch'],
        patchMode: ['rows'],
      },
    },
  },
  {
    displayName: 'Patch Columns (JSON)',
    name: 'patchColumns',
    type: 'json',
    default: '{"id": ["doc-1"], "status": ["published"]}',
    description: 'Columnar patch object with an "id" array and attribute column arrays',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['patch'],
        patchMode: ['columns'],
      },
    },
  },
  {
    displayName: 'Patch by Filter (JSON)',
    name: 'patchByFilter',
    type: 'json',
    default: '{"filters": ["status", "Eq", "draft"], "patch": {"status": "archived"}}',
    description: 'JSON object with "filters" tuple and "patch" attribute map',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['patch'],
        patchMode: ['filter'],
      },
    },
  },
  {
    displayName: 'Additional Options',
    name: 'patchOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['patch'],
      },
    },
    options: [
      {
        displayName: 'Patch Condition (JSON Filter)',
        name: 'patchCondition',
        type: 'json',
        default: '',
        description: 'Conditional filter evaluated against each target document before patching',
      },
      {
        displayName: 'Allow Partial Filter Patch',
        name: 'patchByFilterAllowPartial',
        type: 'boolean',
        default: false,
        description: 'Allow partial execution when patch_by_filter exceeds the single-request limit',
      },
      {
        displayName: 'Return Affected IDs',
        name: 'returnAffectedIds',
        type: 'boolean',
        default: false,
        description: 'Whether to include patched_ids in the response',
      },
    ],
  },
  // --- Delete ---
  {
    displayName: 'Delete Mode',
    name: 'deleteMode',
    type: 'options',
    options: [
      { name: 'By IDs', value: 'ids' },
      { name: 'By Filter', value: 'filter' },
      { name: 'By IDs and Filter', value: 'both' },
    ],
    default: 'ids',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['delete'],
      },
    },
  },
  {
    displayName: 'Document IDs (JSON Array)',
    name: 'deletes',
    type: 'json',
    default: '["doc-1"]',
    description: 'JSON array of document IDs (strings or non-negative integers) to delete',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['delete'],
        deleteMode: ['ids', 'both'],
      },
    },
  },
  {
    displayName: 'Delete by Filter (JSON Tuple)',
    name: 'deleteByFilter',
    type: 'json',
    default: '["status", "Eq", "expired"]',
    description: 'Turbopuffer filter tuple matching documents to delete',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['delete'],
        deleteMode: ['filter', 'both'],
      },
    },
  },
  {
    displayName: 'Additional Options',
    name: 'deleteOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['delete'],
      },
    },
    options: [
      {
        displayName: 'Delete Condition (JSON Filter)',
        name: 'deleteCondition',
        type: 'json',
        default: '',
        description: 'Conditional filter evaluated against target documents before deletion',
      },
      {
        displayName: 'Allow Partial Filter Delete',
        name: 'deleteByFilterAllowPartial',
        type: 'boolean',
        default: false,
        description: 'Allow partial deletion when delete_by_filter exceeds the single-request limit',
      },
      {
        displayName: 'Return Affected IDs',
        name: 'returnAffectedIds',
        type: 'boolean',
        default: false,
        description: 'Whether to include deleted_ids in the response',
      },
    ],
  },
  // --- Composite Write ---
  {
    displayName: 'Upsert Rows (JSON)',
    name: 'writeUpsertRows',
    type: 'json',
    default: '',
    description: 'Optional JSON array of rows to upsert',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['write'],
      },
    },
  },
  {
    displayName: 'Patch Rows (JSON)',
    name: 'writePatchRows',
    type: 'json',
    default: '',
    description: 'Optional JSON array of rows to patch',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['write'],
      },
    },
  },
  {
    displayName: 'Delete IDs (JSON)',
    name: 'writeDeletes',
    type: 'json',
    default: '',
    description: 'Optional JSON array of document IDs to delete',
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['write'],
      },
    },
  },
  {
    displayName: 'Additional Write Options',
    name: 'writeOptions',
    type: 'collection',
    placeholder: 'Add Option',
    default: {},
    displayOptions: {
      show: {
        resource: ['document'],
        operation: ['write'],
      },
    },
    options: [
      {
        displayName: 'Upsert Columns (JSON)',
        name: 'upsertColumns',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Patch Columns (JSON)',
        name: 'patchColumns',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Patch by Filter (JSON)',
        name: 'patchByFilter',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Delete by Filter (JSON)',
        name: 'deleteByFilter',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Distance Metric',
        name: 'distanceMetric',
        type: 'options',
        options: [
          { name: 'Default (Omit)', value: '' },
          { name: 'Cosine Distance', value: 'cosine_distance' },
          { name: 'Euclidean Squared', value: 'euclidean_squared' },
        ],
        default: '',
      },
      {
        displayName: 'Schema (JSON)',
        name: 'schema',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Upsert Condition (JSON)',
        name: 'upsertCondition',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Patch Condition (JSON)',
        name: 'patchCondition',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Delete Condition (JSON)',
        name: 'deleteCondition',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Create Namespace',
        name: 'createNamespace',
        type: 'boolean',
        default: true,
      },
      {
        displayName: 'Disable Backpressure',
        name: 'disableBackpressure',
        type: 'boolean',
        default: false,
      },
      {
        displayName: 'Return Affected IDs',
        name: 'returnAffectedIds',
        type: 'boolean',
        default: false,
      },
      {
        displayName: 'Allow Partial Filter Patch',
        name: 'patchByFilterAllowPartial',
        type: 'boolean',
        default: false,
      },
      {
        displayName: 'Allow Partial Filter Delete',
        name: 'deleteByFilterAllowPartial',
        type: 'boolean',
        default: false,
      },
      {
        displayName: 'Copy From Namespace (JSON or String)',
        name: 'copyFromNamespace',
        type: 'json',
        default: '',
      },
      {
        displayName: 'Branch From Namespace (JSON or String)',
        name: 'branchFromNamespace',
        type: 'json',
        default: '',
      },
    ],
  },
];

export async function executeDocumentOperation(
  context: IExecuteFunctions,
  client: TurbopufferClient,
  operation: DocumentOperation,
  itemIndex: number,
): Promise<IDataObject> {
  const namespace = context.getNodeParameter('namespace', itemIndex);

  switch (operation) {
    case 'upsert': {
      const upsertRows = context.getNodeParameter('upsertRows', itemIndex, '');
      const distanceMetric = context.getNodeParameter('distanceMetric', itemIndex, '');
      const options = context.getNodeParameter('upsertOptions', itemIndex, {}) as IDataObject;

      const parsed = parseUpsertDocumentsInput({
        namespace,
        upsertRows,
        upsertColumns: options.upsertColumns,
        distanceMetric,
        schema: options.schema,
        upsertCondition: options.upsertCondition,
        createNamespace: options.createNamespace,
        disableBackpressure: options.disableBackpressure,
        returnAffectedIds: options.returnAffectedIds,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildUpsertDocumentsRequest(parsed.value));
    }

    case 'patch': {
      const patchMode = context.getNodeParameter('patchMode', itemIndex, 'rows') as string;
      const options = context.getNodeParameter('patchOptions', itemIndex, {}) as IDataObject;

      const parsed = parsePatchDocumentsInput({
        namespace,
        patchRows: patchMode === 'rows' ? context.getNodeParameter('patchRows', itemIndex, '') : undefined,
        patchColumns: patchMode === 'columns' ? context.getNodeParameter('patchColumns', itemIndex, '') : undefined,
        patchByFilter: patchMode === 'filter' ? context.getNodeParameter('patchByFilter', itemIndex, '') : undefined,
        patchCondition: options.patchCondition,
        patchByFilterAllowPartial: options.patchByFilterAllowPartial,
        returnAffectedIds: options.returnAffectedIds,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildPatchDocumentsRequest(parsed.value));
    }

    case 'delete': {
      const deleteMode = context.getNodeParameter('deleteMode', itemIndex, 'ids') as string;
      const options = context.getNodeParameter('deleteOptions', itemIndex, {}) as IDataObject;

      const parsed = parseDeleteDocumentsInput({
        namespace,
        deletes:
          deleteMode === 'ids' || deleteMode === 'both'
            ? context.getNodeParameter('deletes', itemIndex, '')
            : undefined,
        deleteByFilter:
          deleteMode === 'filter' || deleteMode === 'both'
            ? context.getNodeParameter('deleteByFilter', itemIndex, '')
            : undefined,
        deleteCondition: options.deleteCondition,
        deleteByFilterAllowPartial: options.deleteByFilterAllowPartial,
        returnAffectedIds: options.returnAffectedIds,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildDeleteDocumentsRequest(parsed.value));
    }

    case 'write': {
      const upsertRows = context.getNodeParameter('writeUpsertRows', itemIndex, '');
      const patchRows = context.getNodeParameter('writePatchRows', itemIndex, '');
      const deletes = context.getNodeParameter('writeDeletes', itemIndex, '');
      const options = context.getNodeParameter('writeOptions', itemIndex, {}) as IDataObject;

      const parsed = parseWriteDocumentsInput({
        namespace,
        upsertRows,
        patchRows,
        deletes,
        upsertColumns: options.upsertColumns,
        patchColumns: options.patchColumns,
        patchByFilter: options.patchByFilter,
        deleteByFilter: options.deleteByFilter,
        distanceMetric: options.distanceMetric,
        schema: options.schema,
        upsertCondition: options.upsertCondition,
        patchCondition: options.patchCondition,
        deleteCondition: options.deleteCondition,
        createNamespace: options.createNamespace,
        disableBackpressure: options.disableBackpressure,
        returnAffectedIds: options.returnAffectedIds,
        patchByFilterAllowPartial: options.patchByFilterAllowPartial,
        deleteByFilterAllowPartial: options.deleteByFilterAllowPartial,
        copyFromNamespace: options.copyFromNamespace,
        branchFromNamespace: options.branchFromNamespace,
      });
      if (!parsed.ok) {
        throw new NodeOperationError(context.getNode(), parsed.error.message, { itemIndex });
      }
      return await client.send<IDataObject>(buildWriteDocumentsRequest(parsed.value));
    }
  }
}
