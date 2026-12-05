'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const plugin = require('../index');
const {
  MODELS_URL,
  ENDPOINTS,
  DEFAULT_ANTHROPIC_VERSION,
  clearCatalogCache,
  classifyNodecodeUrl,
  applyAuthHook,
  fetchModelsCatalog,
  extractModelField,
  buildStarterCollection,
} = require('../lib/nodecode');

function createMockRequest(url, { env = {}, headers = {} } = {}) {
  const store = new Map(Object.entries(headers));
  return {
    getUrl: () => url,
    getEnvironmentVariable: (name) => env[name],
    hasHeader: (name) => {
      const lower = name.toLowerCase();
      for (const k of store.keys()) {
        if (k.toLowerCase() === lower) return true;
      }
      return false;
    },
    getHeader: (name) => {
      const lower = name.toLowerCase();
      for (const [k, v] of store.entries()) {
        if (k.toLowerCase() === lower) return v;
      }
      return null;
    },
    setHeader: (name, value) => {
      store.set(name, value);
    },
    dumpHeaders: () => Object.fromEntries(store.entries()),
  };
}

test('classifyNodecodeUrl matches only official Nodecode API and MCP routes', () => {
  assert.deepEqual(classifyNodecodeUrl('https://api.nodecode.ai/v1/chat/completions'), {
    isNodecode: true,
    authStyle: 'bearer',
  });
  assert.deepEqual(classifyNodecodeUrl('https://api.nodecode.ai/v1/messages'), {
    isNodecode: true,
    authStyle: 'anthropic',
  });
  assert.deepEqual(classifyNodecodeUrl('https://api.nodecode.ai/v1/responses'), {
    isNodecode: true,
    authStyle: 'bearer',
  });
  assert.deepEqual(classifyNodecodeUrl('https://nodecode.ai/api/v1/agent/balance'), {
    isNodecode: true,
    authStyle: 'bearer',
  });
  assert.deepEqual(classifyNodecodeUrl('https://nodecode.ai/mcp'), {
    isNodecode: true,
    authStyle: 'bearer',
  });

  // Never match unrelated hosts or public docs pages
  for (const bad of [
    'https://api.openai.com/v1/chat/completions',
    'https://api.nodecode.ai.attacker.example/v1/chat/completions',
    'https://nodecode.ai/docs/cyber',
    'https://example.com/v1/messages',
    'not-a-url',
    '',
  ]) {
    assert.deepEqual(classifyNodecodeUrl(bad), { isNodecode: false, authStyle: null }, `unexpected match for ${bad}`);
  }
});

test('requestHooks inject Bearer token for OpenAI/MCP/agent routes without leaking elsewhere', () => {
  const req = createMockRequest('https://api.nodecode.ai/v1/chat/completions', {
    env: { NODECODE_API_KEY: '  sk-nc-test-123  ' },
  });
  plugin.requestHooks[0]({ request: req });
  assert.equal(req.getHeader('Authorization'), 'Bearer sk-nc-test-123');

  const mcpReq = createMockRequest('https://nodecode.ai/mcp', {
    env: { nodecode_api_key: 'sk-nc-lower' },
  });
  plugin.requestHooks[0]({ request: mcpReq });
  assert.equal(mcpReq.getHeader('Authorization'), 'Bearer sk-nc-lower');

  const thirdParty = createMockRequest('https://api.openai.com/v1/chat/completions', {
    env: { NODECODE_API_KEY: 'sk-nc-secret' },
  });
  plugin.requestHooks[0]({ request: thirdParty });
  assert.equal(thirdParty.getHeader('Authorization'), null);
});

test('requestHooks inject x-api-key and anthropic-version on /v1/messages and respect existing headers', () => {
  const req = createMockRequest('https://api.nodecode.ai/v1/messages', {
    env: { NODECODE_API_KEY: 'sk-nc-anth' },
  });
  applyAuthHook({ request: req });
  assert.equal(req.getHeader('x-api-key'), 'sk-nc-anth');
  assert.equal(req.getHeader('anthropic-version'), DEFAULT_ANTHROPIC_VERSION);
  assert.equal(req.getHeader('Authorization'), null);

  // Respects caller-supplied Authorization and anthropic-version
  const customReq = createMockRequest('https://api.nodecode.ai/v1/messages', {
    env: { NODECODE_API_KEY: 'sk-nc-ignored' },
    headers: {
      Authorization: 'Bearer sk-nc-explicit',
      'anthropic-version': '2024-01-01',
    },
  });
  applyAuthHook({ request: customReq });
  assert.equal(customReq.getHeader('Authorization'), 'Bearer sk-nc-explicit');
  assert.equal(customReq.getHeader('x-api-key'), null);
  assert.equal(customReq.getHeader('anthropic-version'), '2024-01-01');
});

test('templateTags return canonical model IDs and verified endpoint URLs', () => {
  const modelTag = plugin.templateTags.find((t) => t.name === 'nodecodeModel');
  const endpointTag = plugin.templateTags.find((t) => t.name === 'nodecodeEndpoint');

  assert.equal(modelTag.run({}, 'nodecode-cyber-v1'), 'nodecode-cyber-v1');
  assert.equal(modelTag.run({}, 'nodecode-decide-v1'), 'nodecode-decide-v1');
  assert.equal(modelTag.run({}, 'nodecode-image-v1'), 'nodecode-image-v1');

  for (const [k, url] of Object.entries(ENDPOINTS)) {
    assert.equal(endpointTag.run({}, k), url);
  }
  assert.throws(() => endpointTag.run({}, 'nonexistent'), /Unknown Nodecode endpoint/);
});

test('fetchModelsCatalog caches responses and handles sandbox without fetch', async () => {
  clearCatalogCache();
  await assert.rejects(
    () => fetchModelsCatalog({ fetchImpl: null }),
    /Run template tags in sandbox/
  );

  let calls = 0;
  const mockFetch = async (url) => {
    calls += 1;
    assert.equal(url, MODELS_URL);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        object: 'list',
        data: [
          {
            id: 'nodecode-cyber-v1',
            name: 'Cyber v1 (security model)',
            kind: 'chat',
            context_length: 1048576,
            max_output_tokens: 131072,
            pricing: {
              input_per_million: 0.165,
              cached_input_per_million: 0.0045,
              output_per_million: 0.66,
            },
          },
        ],
      }),
    };
  };

  const first = await fetchModelsCatalog({ fetchImpl: mockFetch, nowMs: 1000, ttlMs: 60_000 });
  const second = await fetchModelsCatalog({ fetchImpl: mockFetch, nowMs: 2000, ttlMs: 60_000 });
  assert.equal(calls, 1);
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  assert.equal(extractModelField(first[0], 'context_length'), '1048576');
  assert.equal(extractModelField(first[0], 'cached_input_per_million'), '0.0045');
  assert.match(extractModelField(first[0], 'summary'), /nodecode-cyber-v1/);
  clearCatalogCache();
});

test('workspaceActions imports starter collection matching bundled JSON file', async () => {
  let importedRaw = null;
  let importedOpts = null;
  let alerted = false;

  const ctx = {
    data: {
      import: {
        raw: async (text, opts) => {
          importedRaw = text;
          importedOpts = opts;
        },
      },
    },
    app: {
      alert: async () => {
        alerted = true;
      },
    },
  };

  await plugin.workspaceActions[0].action(ctx, { workspace: { _id: 'wrk_test123' } });
  assert.ok(importedRaw);
  assert.deepEqual(importedOpts, { workspaceId: 'wrk_test123' });
  assert.equal(alerted, true);

  const parsed = JSON.parse(importedRaw);
  assert.equal(parsed._type, 'export');
  assert.equal(parsed.__export_format, 4);
  assert.equal(parsed.resources[0].parentId, 'wrk_test123');
  assert.equal(parsed.resources.length, 9);

  const bundled = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../collection/nodecode-insomnia-collection.json'), 'utf8')
  );
  assert.deepEqual(bundled, buildStarterCollection());
});

test('live smoke test against https://api.nodecode.ai/v1/models', { skip: process.env.SKIP_LIVE === '1' }, async () => {
  clearCatalogCache();
  const infoTag = plugin.templateTags.find((t) => t.name === 'nodecodeModelInfo');
  const summary = await infoTag.run({}, 'nodecode-cyber-v1', 'summary');
  assert.match(summary, /^nodecode-cyber-v1 \(1048576 ctx\):/);
  const ctxLen = await infoTag.run({}, 'nodecode-decide-v1', 'context_length');
  assert.equal(ctxLen, '32768');
  clearCatalogCache();
});
