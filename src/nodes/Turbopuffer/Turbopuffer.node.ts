import type {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { RawTurbopufferCredentials, parseTurbopufferConfig } from '../../domain/credentials';
import {
  DocumentOperation,
  documentFields,
  documentOperationsProperty,
  executeDocumentOperation,
} from '../../operations/documentOperations';
import {
  NamespaceOperation,
  executeNamespaceOperation,
  namespaceFields,
  namespaceOperationsProperty,
} from '../../operations/namespaceOperations';
import {
  QueryOperation,
  executeQueryOperation,
  queryFields,
  queryOperationsProperty,
} from '../../operations/queryOperations';
import { TurbopufferClient } from '../../transport/client';
import { TurbopufferApiError } from '../../transport/errorEnvelope';

type TurbopufferResource = 'namespace' | 'document' | 'query';

export class Turbopuffer implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Turbopuffer',
    name: 'turbopuffer',
    icon: 'file:turbopuffer.svg',
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: 'Search, ingest, and manage namespaces in Turbopuffer (REST v2)',
    defaults: {
      name: 'Turbopuffer',
    },
    usableAsTool: true,
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [
      {
        name: 'turbopufferApi',
        required: true,
      },
    ],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          {
            name: 'Namespace',
            value: 'namespace',
          },
          {
            name: 'Document',
            value: 'document',
          },
          {
            name: 'Query',
            value: 'query',
          },
        ],
        default: 'query',
      },
      namespaceOperationsProperty,
      ...namespaceFields,
      documentOperationsProperty,
      ...documentFields,
      queryOperationsProperty,
      ...queryFields,
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const rawCredentials = (await this.getCredentials('turbopufferApi')) as RawTurbopufferCredentials;

    const configResult = parseTurbopufferConfig(rawCredentials);
    if (!configResult.ok) {
      throw new NodeOperationError(this.getNode(), configResult.error.message);
    }

    const config = configResult.value;
    const client = new TurbopufferClient(config);
    const returnData: INodeExecutionData[] = [];

    for (let itemIndex = 0; itemIndex < items.length; itemIndex++) {
      try {
        const resource = this.getNodeParameter('resource', itemIndex) as TurbopufferResource;
        const operation = this.getNodeParameter('operation', itemIndex) as string;
        let response: IDataObject;

        switch (resource) {
          case 'namespace':
            response = await executeNamespaceOperation(
              this,
              client,
              operation as NamespaceOperation,
              itemIndex,
            );
            break;

          case 'document':
            response = await executeDocumentOperation(
              this,
              client,
              operation as DocumentOperation,
              itemIndex,
            );
            break;

          case 'query':
            response = await executeQueryOperation(
              this,
              client,
              operation as QueryOperation,
              itemIndex,
            );
            break;

          default: {
            const exhaustive: never = resource;
            throw new NodeOperationError(this.getNode(), `Unsupported resource: ${String(exhaustive)}`, {
              itemIndex,
            });
          }
        }

        returnData.push({
          json: response,
          pairedItem: { item: itemIndex },
        });
      } catch (error) {
        const rawMessage = error instanceof Error ? error.message : String(error);
        const safeMessage = config.apiKey.redact(rawMessage);

        if (this.continueOnFail()) {
          const failurePayload: IDataObject = {
            error: safeMessage,
          };
          if (error instanceof TurbopufferApiError) {
            failurePayload.statusCode = error.statusCode;
            if (error.helpUrl !== undefined) {
              failurePayload.helpUrl = error.helpUrl;
            }
          }
          returnData.push({
            json: failurePayload,
            pairedItem: { item: itemIndex },
          });
          continue;
        }

        if (error instanceof NodeOperationError) {
          throw new NodeOperationError(this.getNode(), safeMessage, { itemIndex });
        }

        const description =
          error instanceof TurbopufferApiError && error.helpUrl
            ? `Documentation: ${error.helpUrl}`
            : undefined;
        throw new NodeOperationError(this.getNode(), safeMessage, {
          itemIndex,
          ...(description !== undefined ? { description } : {}),
        });
      }
    }

    return [returnData];
  }
}
