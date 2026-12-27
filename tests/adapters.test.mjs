import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generate } from '../server/generation.mjs';

const ONE_PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=';

test('generate() supports /v1/images/edits multipart upload and Volcengine / Kling video adapters', async () => {
  const mockServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const bodyText = Buffer.concat(chunks).toString('utf8');

    if (req.url === '/v1/images/edits' && req.method === 'POST') {
      assert.match(req.headers['content-type'] || '', /multipart\/form-data/);
      assert.match(bodyText, /ref-1\.png/);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ url: 'https://example.com/edited.png' }] }));
    }
    if (req.url === '/api/v3/contents/generations/tasks' && req.method === 'POST') {
      const json = JSON.parse(bodyText);
      assert.equal(json.model, 'doubao-seedance-1-0-pro');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ id: 'volc-task-1', content: { video_url: 'https://example.com/volc.mp4' } }));
    }
    if (req.url === '/v1/videos/image2video' && req.method === 'POST') {
      const json = JSON.parse(bodyText);
      assert.equal(json.model_name, 'kling-v2-master');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: { task_id: 'kling-task-1', task_result: { videos: [{ url: 'https://example.com/kling.mp4' }] } } }));
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => mockServer.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${mockServer.address().port}`;

  try {
    const edited = await generate(
      { mode: 'compatible', endpoint: `${origin}/v1/images/edits`, model: 'gpt-image-1', apiKey: 'sk-test' },
      { kind: 'image', prompt: '转成水墨风格', aspectRatio: '1:1' },
      [{ kind: 'image', mime: 'image/png', url: ONE_PIXEL_PNG }],
      AbortSignal.timeout(5000),
      origin
    );
    assert.equal(edited.url, 'https://example.com/edited.png');

    const volc = await generate(
      { mode: 'volcengine', endpoint: `${origin}/api/v3/contents/generations/tasks`, model: 'doubao-seedance-1-0-pro', apiKey: 'ak-test' },
      { kind: 'video', prompt: '雨夜霓虹街道', duration: 5, aspectRatio: '16:9' },
      [],
      AbortSignal.timeout(5000),
      origin
    );
    assert.equal(volc.url, 'https://example.com/volc.mp4');

    const kling = await generate(
      { mode: 'kling', endpoint: `${origin}/v1/videos/image2video`, model: 'kling-v2-master', apiKey: 'kling-key' },
      { kind: 'video', prompt: '镜头缓慢推近', duration: 5, aspectRatio: '16:9' },
      [{ kind: 'image', mime: 'image/png', url: 'https://example.com/frame.png' }],
      AbortSignal.timeout(5000),
      origin
    );
    assert.equal(kling.url, 'https://example.com/kling.mp4');
  } finally {
    await new Promise(resolve => mockServer.close(resolve));
  }
});
