# insomnia-plugin-nodecode

Insomnia plugin for the [Nodecode](https://nodecode.ai/) API and remote MCP endpoint, maintained by Foresight Labs (based in the EU, architectural [Zero Data Retention](https://nodecode.ai/zero-data-retention)).

## Features

- **Automatic API auth (`requestHooks`):** Reads `NODECODE_API_KEY` from your Insomnia environment and injects:
  - `Authorization: Bearer <key>` on `api.nodecode.ai/v1/*`, `nodecode.ai/api/v1/agent/*`, and `nodecode.ai/mcp`
  - `x-api-key: <key>` and `anthropic-version: 2023-06-01` on `api.nodecode.ai/v1/messages`
  - Leaves existing `Authorization` or `x-api-key` headers untouched and never sends your key to any other host.
- **Template tags (`Ctrl+Space`):**
  - **Nodecode Model ID:** Inserts `nodecode-cyber-v1`, `nodecode-decide-v1`, or `nodecode-image-v1` offline.
  - **Nodecode Endpoint URL:** Inserts live inference, agent balance, crypto coins, or Streamable HTTP MCP URLs.
  - **Nodecode Live Model Info:** Reads live context length and pricing directly from `https://api.nodecode.ai/v1/models` (public, no key required, 60s in-memory cache).
- **One-click starter collection (`workspaceActions`):** Run **Import Nodecode API Starter Collection** from your Insomnia collection menu (or import `collection/nodecode-insomnia-collection.json`) to add ready-to-run requests for [Cyber v1](https://nodecode.ai/cyber), Decide v1, Image v1, Account Balance, and Streamable HTTP MCP.

## Install

In Insomnia, open **Preferences > Plugins**, enter `insomnia-plugin-nodecode`, and click **Install Plugin**.

## Setup

Add your Nodecode API key to your active Insomnia environment:

```json
{
  "NODECODE_API_KEY": "sk-nc-your-key"
}
```

Requests to `https://api.nodecode.ai/v1/chat/completions`, `https://api.nodecode.ai/v1/messages`, `https://api.nodecode.ai/v1/responses`, `https://api.nodecode.ai/v1/images/generations`, `https://nodecode.ai/api/v1/agent/balance`, and `https://nodecode.ai/mcp` pick up the right auth header automatically.

> Note: The **Nodecode Live Model Info** tag calls `GET https://api.nodecode.ai/v1/models`. If Insomnia's template tag sandbox blocks `fetch`, disable **Run template tags in sandbox** in Preferences or use the offline **Nodecode Model ID** and **Nodecode Endpoint URL** tags.

## Links

- [Nodecode](https://nodecode.ai/)
- [Cyber v1 Overview](https://nodecode.ai/cyber)
- [Cyber v1 API Documentation](https://nodecode.ai/docs/cyber)
- [Zero Data Retention Architecture](https://nodecode.ai/zero-data-retention)
- [OpenAPI Specification](https://nodecode.ai/openapi.json)

## License

MIT - Foresight Labs
