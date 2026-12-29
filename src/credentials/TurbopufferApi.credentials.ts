import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';
import { KNOWN_REGIONS } from '../domain/credentials';

export class TurbopufferApi implements ICredentialType {
  name = 'turbopufferApi';

  displayName = 'Turbopuffer API';

  documentationUrl = 'https://turbopuffer.com/docs/auth';

  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: {
        password: true,
      },
      required: true,
      default: '',
      placeholder: 'tpuf_...',
      description: 'Turbopuffer API key sent as Authorization: Bearer <API Key>',
    },
    {
      displayName: 'Region',
      name: 'region',
      type: 'options',
      required: true,
      default: 'aws-us-east-1',
      description: 'Turbopuffer cloud region for https://{region}.turbopuffer.com',
      options: [
        ...KNOWN_REGIONS.map((region) => ({
          name: region,
          value: region,
        })),
        {
          name: 'Custom Region',
          value: 'custom',
        },
      ],
    },
    {
      displayName: 'Custom Region',
      name: 'customRegion',
      type: 'string',
      required: true,
      default: '',
      placeholder: 'aws-us-east-1',
      description: 'Custom Turbopuffer region slug substituted into https://{region}.turbopuffer.com',
      displayOptions: {
        show: {
          region: ['custom'],
        },
      },
    },
    {
      displayName: 'Base URL Override',
      name: 'baseUrl',
      type: 'string',
      default: '',
      placeholder: 'https://{region}.turbopuffer.com',
      description:
        'Optional override for BYOC, private networking, or local mock servers (leave empty to use https://{region}.turbopuffer.com)',
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials.apiKey}}',
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL:
        '={{$credentials.baseUrl ? $credentials.baseUrl.replace(/\\/+$/, "").replace("{region}", $credentials.region === "custom" ? $credentials.customRegion : $credentials.region) : "https://" + ($credentials.region === "custom" ? $credentials.customRegion : $credentials.region) + ".turbopuffer.com"}}',
      url: '/v1/namespaces',
      method: 'GET',
      qs: {
        page_size: 1,
      },
    },
  };
}
