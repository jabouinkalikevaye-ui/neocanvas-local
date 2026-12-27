import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/index.mjs';

test('NeoCanvas backend authenticates API, tests OpenAI-compatible & Ollama connectivity, encrypts secrets, and serves MCP tools', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'neocanvas-test-'));

  const mockServer = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      if (req.headers.authorization !== 'Bearer sk-test-valid') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'invalid key' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'gpt-4o-mini' }] }));
    }
    if (req.url === '/api/tags') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }] }));
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
  const mockOrigin = `http://127.0.0.1:${mockServer.address().port}`;

  const app = await createApp({ dataDir, port: 0, doubaoPort: 0, chatgptPort: 0 });
  try {
    const sess = await fetch(`${app.origin}/api/session`).then(r => r.json());
    assert.ok(sess.token, 'session token should be issued');
    const authHeaders = { Authorization: `Bearer ${sess.token}`, 'Content-Type': 'application/json' };

    const okProbe = await fetch(`${app.origin}/api/settings/test`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        kind: 'text',
        mode: 'compatible',
        endpoint: `${mockOrigin}/v1/chat/completions`,
        model: 'gpt-4o-mini',
        apiKey: 'sk-test-valid'
      })
    }).then(r => r.json());
    assert.equal(okProbe.ok, true);
    assert.equal(okProbe.status, 200);

    const badProbe = await fetch(`${app.origin}/api/settings/test`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        kind: 'text',
        mode: 'compatible',
        endpoint: `${mockOrigin}/v1/chat/completions`,
        model: 'gpt-4o-mini',
        apiKey: 'sk-wrong'
      })
    }).then(r => r.json());
    assert.equal(badProbe.ok, false);
    assert.equal(badProbe.status, 401);

    const ollamaProbe = await fetch(`${app.origin}/api/settings/test`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        kind: 'text',
        mode: 'ollama',
        endpoint: `${mockOrigin}/api/generate`,
        model: 'qwen3:8b'
      })
    }).then(r => r.json());
    assert.equal(ollamaProbe.ok, true);
    assert.equal(ollamaProbe.status, 200);

    const saved = await fetch(`${app.origin}/api/settings`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        text: { mode: 'compatible', endpoint: `${mockOrigin}/v1/chat/completions`, model: 'gpt-4o-mini', apiKey: 'sk-test-valid', enabled: true }
      })
    }).then(r => r.json());
    assert.equal(saved.text.hasKey, true);
    assert.equal(saved.text.apiKey, undefined);
    assert.equal(saved.text.secret, undefined);

    const mcpCfg = await fetch(`${app.origin}/api/mcp-config`, { headers: authHeaders }).then(r => r.json());
    const mcpRes = await fetch(mcpCfg.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${mcpCfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    }).then(r => r.json());
    assert.ok(Array.isArray(mcpRes.result?.tools) && mcpRes.result.tools.length >= 16);
  } finally {
    await app.close();
    await new Promise(resolve => mockServer.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
