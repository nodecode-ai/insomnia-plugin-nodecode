'use strict';

const API_ORIGIN = 'https://api.nodecode.ai';
const WEB_ORIGIN = 'https://nodecode.ai';
const MODELS_URL = `${API_ORIGIN}/v1/models`;
const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';
const DEFAULT_CACHE_TTL_MS = 60_000;

const MODELS = Object.freeze([
  { id: 'nodecode-cyber-v1', label: 'Cyber v1 (1M context security and coding model)' },
  { id: 'nodecode-decide-v1', label: 'Decide v1 (32k classifier model)' },
  { id: 'nodecode-image-v1', label: 'Image v1 (image generation model)' },
]);

const ENDPOINTS = Object.freeze({
  chat: `${API_ORIGIN}/v1/chat/completions`,
  messages: `${API_ORIGIN}/v1/messages`,
  responses: `${API_ORIGIN}/v1/responses`,
  images: `${API_ORIGIN}/v1/images/generations`,
  models: MODELS_URL,
  mcp: `${WEB_ORIGIN}/mcp`,
  balance: `${WEB_ORIGIN}/api/v1/agent/balance`,
  coins: `${WEB_ORIGIN}/api/v1/agent/coins`,
});

const MODEL_INFO_FIELDS = Object.freeze([
  'id',
  'name',
  'kind',
  'context_length',
  'max_output_tokens',
  'input_per_million',
  'cached_input_per_million',
  'output_per_million',
  'per_image',
  'summary',
]);

let catalogCache = {
  fetchedAt: 0,
  models: null,
};

function clearCatalogCache() {
  catalogCache = { fetchedAt: 0, models: null };
}

function classifyNodecodeUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { isNodecode: false, authStyle: null };
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { isNodecode: false, authStyle: null };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { isNodecode: false, authStyle: null };
  }

  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname || '/';

  if (host === 'api.nodecode.ai') {
    if (pathname === '/v1/messages' || pathname.startsWith('/v1/messages/')) {
      return { isNodecode: true, authStyle: 'anthropic' };
    }
    if (pathname === '/v1' || pathname.startsWith('/v1/')) {
      return { isNodecode: true, authStyle: 'bearer' };
    }
    return { isNodecode: false, authStyle: null };
  }

  if (host === 'nodecode.ai' || host === 'www.nodecode.ai') {
    if (pathname === '/mcp' || pathname === '/api/v1/agent' || pathname.startsWith('/api/v1/agent/')) {
      return { isNodecode: true, authStyle: 'bearer' };
    }
  }

  return { isNodecode: false, authStyle: null };
}

function readApiKey(request) {
  const candidates = ['NODECODE_API_KEY', 'nodecode_api_key'];
  for (const name of candidates) {
    const val = request.getEnvironmentVariable(name);
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function hasAnyAuthHeader(request) {
  return Boolean(
    request.hasHeader('Authorization') ||
    request.hasHeader('authorization') ||
    request.hasHeader('x-api-key') ||
    request.hasHeader('X-API-Key')
  );
}

function applyAuthHook(context) {
  const req = context && context.request;
  if (!req) return;

  const route = classifyNodecodeUrl(req.getUrl());
  if (!route.isNodecode) return;

  if (route.authStyle === 'anthropic' && !req.hasHeader('anthropic-version')) {
    req.setHeader('anthropic-version', DEFAULT_ANTHROPIC_VERSION);
  }

  if (hasAnyAuthHeader(req)) return;

  const key = readApiKey(req);
  if (!key) return;

  if (route.authStyle === 'anthropic') {
    req.setHeader('x-api-key', key);
  } else {
    req.setHeader('Authorization', `Bearer ${key}`);
  }
}

async function fetchModelsCatalog(options = {}) {
  const fetchImpl = options.fetchImpl !== undefined ? options.fetchImpl : globalThis.fetch;
  const nowMs = typeof options.nowMs === 'number' ? options.nowMs : Date.now();
  const ttlMs = typeof options.ttlMs === 'number' ? options.ttlMs : DEFAULT_CACHE_TTL_MS;

  if (catalogCache.models && nowMs - catalogCache.fetchedAt < ttlMs) {
    return catalogCache.models;
  }

  if (typeof fetchImpl !== 'function') {
    throw new Error(
      'Nodecode live model lookup requires fetch access. Allow network access for this plugin or disable "Run template tags in sandbox" in Insomnia Preferences.'
    );
  }

  const response = await fetchImpl(MODELS_URL, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Nodecode /v1/models returned HTTP ${response.status}`);
  }

  const payload = await response.json();
  const data = Array.isArray(payload && payload.data) ? payload.data : [];
  catalogCache = { fetchedAt: nowMs, models: data };
  return data;
}

function extractModelField(model, field) {
  if (!model || typeof model !== 'object') {
    throw new Error('Model metadata object is required');
  }
  const pricing = model.pricing || {};
  switch (field) {
    case 'id':
      return String(model.id ?? '');
    case 'name':
      return String(model.name ?? '');
    case 'kind':
      return String(model.kind ?? '');
    case 'context_length':
      return model.context_length == null ? '' : String(model.context_length);
    case 'max_output_tokens':
      return model.max_output_tokens == null ? '' : String(model.max_output_tokens);
    case 'input_per_million':
      return pricing.input_per_million == null ? '' : String(pricing.input_per_million);
    case 'cached_input_per_million':
      return pricing.cached_input_per_million == null ? '' : String(pricing.cached_input_per_million);
    case 'output_per_million':
      return pricing.output_per_million == null ? '' : String(pricing.output_per_million);
    case 'per_image':
      return pricing.per_image == null ? '' : String(pricing.per_image);
    case 'summary': {
      if (pricing.per_image != null) {
        return `${model.id}: $${pricing.per_image}/image`;
      }
      const ctx = model.context_length ? `${model.context_length} ctx` : 'chat';
      return `${model.id} (${ctx}): $${pricing.input_per_million}/M in, $${pricing.cached_input_per_million}/M cached, $${pricing.output_per_million}/M out`;
    }
    default:
      throw new Error(`Unsupported model field: ${field}`);
  }
}

function buildStarterCollection(workspaceId = '__WORKSPACE_ID__') {
  const folderId = 'fld_nodecode_api_starter';
  const jsonHeader = { name: 'Content-Type', value: 'application/json' };

  return {
    _type: 'export',
    __export_format: 4,
    __export_source: 'insomnia-plugin-nodecode',
    resources: [
      {
        _id: folderId,
        _type: 'request_group',
        parentId: workspaceId,
        name: 'Nodecode API',
        description: 'Starter requests for Nodecode (Cyber v1, Decide v1, Image v1, and Streamable HTTP MCP). Set NODECODE_API_KEY in your Insomnia environment.',
      },
      {
        _id: 'req_nodecode_models',
        _type: 'request',
        parentId: folderId,
        name: 'List Models & Live Pricing',
        method: 'GET',
        url: ENDPOINTS.models,
        headers: [{ name: 'Accept', value: 'application/json' }],
      },
      {
        _id: 'req_nodecode_cyber_chat',
        _type: 'request',
        parentId: folderId,
        name: 'Cyber v1 - Chat Completions (OpenAI)',
        method: 'POST',
        url: ENDPOINTS.chat,
        headers: [jsonHeader],
        body: {
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              model: 'nodecode-cyber-v1',
              messages: [{ role: 'user', content: 'List three checks for auditing an SSH bastion.' }],
              max_tokens: 512,
            },
            null,
            2
          ),
        },
      },
      {
        _id: 'req_nodecode_cyber_messages',
        _type: 'request',
        parentId: folderId,
        name: 'Cyber v1 - Messages (Anthropic)',
        method: 'POST',
        url: ENDPOINTS.messages,
        headers: [jsonHeader],
        body: {
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              model: 'nodecode-cyber-v1',
              max_tokens: 512,
              messages: [{ role: 'user', content: 'Summarize TLS 1.3 cipher suite hygiene in 3 bullets.' }],
            },
            null,
            2
          ),
        },
      },
      {
        _id: 'req_nodecode_cyber_responses',
        _type: 'request',
        parentId: folderId,
        name: 'Cyber v1 - Responses (OpenAI)',
        method: 'POST',
        url: ENDPOINTS.responses,
        headers: [jsonHeader],
        body: {
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              model: 'nodecode-cyber-v1',
              input: 'Give a one-line curl health check for an HTTPS endpoint.',
            },
            null,
            2
          ),
        },
      },
      {
        _id: 'req_nodecode_decide_chat',
        _type: 'request',
        parentId: folderId,
        name: 'Decide v1 - Classifier',
        method: 'POST',
        url: ENDPOINTS.chat,
        headers: [jsonHeader],
        body: {
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              model: 'nodecode-decide-v1',
              messages: [{ role: 'user', content: 'Classify whether this diff adds unrequested UI chrome.' }],
              max_tokens: 256,
            },
            null,
            2
          ),
        },
      },
      {
        _id: 'req_nodecode_image_gen',
        _type: 'request',
        parentId: folderId,
        name: 'Image v1 - Generate Image',
        method: 'POST',
        url: ENDPOINTS.images,
        headers: [jsonHeader],
        body: {
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              model: 'nodecode-image-v1',
              prompt: 'Minimal white-background diagram of a zero-data-retention inference pipeline',
              size: '1024x1024',
            },
            null,
            2
          ),
        },
      },
      {
        _id: 'req_nodecode_balance',
        _type: 'request',
        parentId: folderId,
        name: 'Account Balance',
        method: 'GET',
        url: ENDPOINTS.balance,
        headers: [{ name: 'Accept', value: 'application/json' }],
      },
      {
        _id: 'req_nodecode_mcp_tools',
        _type: 'request',
        parentId: folderId,
        name: 'MCP - List Tools (Streamable HTTP)',
        method: 'POST',
        url: ENDPOINTS.mcp,
        headers: [jsonHeader, { name: 'Accept', value: 'application/json, text/event-stream' }],
        body: {
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/list',
              params: {},
            },
            null,
            2
          ),
        },
      },
    ],
  };
}

module.exports = {
  API_ORIGIN,
  WEB_ORIGIN,
  MODELS_URL,
  DEFAULT_ANTHROPIC_VERSION,
  MODELS,
  ENDPOINTS,
  MODEL_INFO_FIELDS,
  clearCatalogCache,
  classifyNodecodeUrl,
  readApiKey,
  applyAuthHook,
  fetchModelsCatalog,
  extractModelField,
  buildStarterCollection,
};
