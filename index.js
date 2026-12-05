'use strict';

const {
  MODELS,
  ENDPOINTS,
  MODEL_INFO_FIELDS,
  applyAuthHook,
  fetchModelsCatalog,
  extractModelField,
  buildStarterCollection,
} = require('./lib/nodecode');

module.exports.requestHooks = [applyAuthHook];

module.exports.templateTags = [
  {
    name: 'nodecodeModel',
    displayName: 'Nodecode Model ID',
    description: 'Insert a canonical Nodecode model ID (Cyber v1, Decide v1, or Image v1)',
    args: [
      {
        displayName: 'Model',
        type: 'enum',
        defaultValue: 'nodecode-cyber-v1',
        options: MODELS.map((m) => ({
          displayName: m.label,
          value: m.id,
        })),
      },
    ],
    run(_context, modelId = 'nodecode-cyber-v1') {
      return String(modelId || 'nodecode-cyber-v1');
    },
  },
  {
    name: 'nodecodeEndpoint',
    displayName: 'Nodecode Endpoint URL',
    description: 'Insert a live Nodecode API or Streamable HTTP MCP endpoint URL',
    args: [
      {
        displayName: 'Endpoint',
        type: 'enum',
        defaultValue: 'chat',
        options: [
          { displayName: 'Chat Completions (OpenAI) - /v1/chat/completions', value: 'chat' },
          { displayName: 'Messages (Anthropic) - /v1/messages', value: 'messages' },
          { displayName: 'Responses (OpenAI) - /v1/responses', value: 'responses' },
          { displayName: 'Image Generation - /v1/images/generations', value: 'images' },
          { displayName: 'List Models & Live Pricing - /v1/models', value: 'models' },
          { displayName: 'Streamable HTTP MCP - /mcp', value: 'mcp' },
          { displayName: 'Account Balance - /api/v1/agent/balance', value: 'balance' },
          { displayName: 'Crypto Coins - /api/v1/agent/coins', value: 'coins' },
        ],
      },
    ],
    run(_context, endpointKey = 'chat') {
      const resolved = ENDPOINTS[endpointKey];
      if (!resolved) {
        throw new Error(`Unknown Nodecode endpoint key: ${endpointKey}`);
      }
      return resolved;
    },
  },
  {
    name: 'nodecodeModelInfo',
    displayName: 'Nodecode Live Model Info',
    description: 'Fetch live context window or pricing metadata from https://api.nodecode.ai/v1/models (no key required)',
    args: [
      {
        displayName: 'Model',
        type: 'enum',
        defaultValue: 'nodecode-cyber-v1',
        options: MODELS.map((m) => ({
          displayName: m.label,
          value: m.id,
        })),
      },
      {
        displayName: 'Field',
        type: 'enum',
        defaultValue: 'summary',
        options: MODEL_INFO_FIELDS.map((field) => ({
          displayName: field,
          value: field,
        })),
      },
    ],
    async run(_context, modelId = 'nodecode-cyber-v1', field = 'summary') {
      const models = await fetchModelsCatalog();
      const match = models.find((m) => m && m.id === modelId);
      if (!match) {
        throw new Error(`Model "${modelId}" was not returned by https://api.nodecode.ai/v1/models`);
      }
      return extractModelField(match, field);
    },
  },
];

module.exports.workspaceActions = [
  {
    label: 'Import Nodecode API Starter Collection',
    icon: 'fa-bolt',
    action: async (context, models) => {
      const workspaceId = models && models.workspace && models.workspace._id;
      const collection = buildStarterCollection(workspaceId || '__WORKSPACE_ID__');
      await context.data.import.raw(JSON.stringify(collection), workspaceId ? { workspaceId } : undefined);
      if (context.app && typeof context.app.alert === 'function') {
        await context.app.alert(
          'Nodecode API Imported',
          'Added the "Nodecode API" folder. Set NODECODE_API_KEY in your Insomnia environment to authenticate requests automatically.'
        );
      }
    },
  },
];
