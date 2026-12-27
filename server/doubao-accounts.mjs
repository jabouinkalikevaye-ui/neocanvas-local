import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { randomUUID, randomBytes, timingSafeEqual } from 'node:crypto';

const label = value => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 40) throw new Error('账号名称需要 1 至 40 个字');
  return value.trim();
};
const equal = (a, b) => { if (typeof a !== 'string') return false; const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
// Only account labels and connection state belong here. Browser sessions stay in
// isolated Chromium partitions, and are never returned to the renderer or MCP.
export async function createDoubaoAccounts({ root, driver, port = 43128, onChange = () => {}, provider = 'doubao' }) {
  await fs.mkdir(root, { recursive: true });
  const filename = path.join(root, 'accounts.json');
  let data;
  try { data = JSON.parse(await fs.readFile(filename, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw new Error('豆包账号列表无法读取，原文件已保留'); data = { accounts: [], activeId: null }; }
  if (!Array.isArray(data.accounts) || data.accounts.some(a => !/^db-[a-f0-9-]{36}$/.test(a.id))) throw new Error('豆包账号列表格式无效');
  for (const a of data.accounts) a.state = a.everReady ? 'saved' : 'unknown';
  let tail = Promise.resolve(), closed = false, origin, timer, server, closePromise;
  const checking = new Map(), locks = new Map();
  const account = id => { const a = data.accounts.find(a => a.id === id); if (!a) throw new Error((provider==='chatgpt'?'ChatGPT':'豆包')+(id?'账号不存在，请重新选择账号':'尚未选择账号，请先在模型与账号中添加并登录')); return a; };
  const save = async () => { const tmp = filename + '.' + randomUUID() + '.tmp'; await fs.writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 }); await fs.rename(tmp, filename); onChange(); };
  const mutate = fn => {
    const task = tail.then(async () => { const before = structuredClone(data); try { const result = await fn(); await save(); return result; } catch (e) { data = before; throw e; } });
    tail = task.catch(() => {}); return task;
  };
  async function check(id) {
    account(id);
    if (!driver) return snapshot();
    if (checking.has(id)) return checking.get(id);
    const task = (async () => {
      let result;
      try { result = await driver.check(id); } catch { result = { state: 'unavailable', message: '连接暂时不可用，请重新打开登录窗口检测' }; }
      await mutate(() => {
        const a = account(id); a.state = ['ready', 'saved', 'unknown', 'loading', 'verification', 'expired', 'closed', 'unavailable'].includes(result.state) ? result.state : 'unknown';
        a.message = String(result.message || '').slice(0, 180); a.checkedAt = Date.now();
        if (a.state === 'ready') a.everReady = true;
      });
      return snapshot();
    })();
    checking.set(id, task); try { return await task; } finally { checking.delete(id); }
  }
  const snapshot = () => ({ provider, activeId: data.activeId, accounts: data.accounts.map(a => ({ ...a, active: a.id === data.activeId, taskCount: [...locks.values()].filter(id => id === a.id).length })), desktopAvailable: !!driver, port: origin ? new URL(origin).port : null, generationReady: typeof driver?.generate === 'function', liveVerified: false });
  const hub = {
    snapshot,
    async add(name) { return mutate(() => { if (data.accounts.length >= 30) throw new Error('最多保存 30 个豆包账号'); const a = { id: 'db-' + randomUUID(), name: label(name), state: 'unknown', createdAt: Date.now() }; data.accounts.push(a); data.activeId ||= a.id; return snapshot(); }); },
    async rename(id, name) { return mutate(() => { account(id).name = label(name); return snapshot(); }); },
    async select(id) { return mutate(() => { account(id); data.activeId = id; return snapshot(); }); },
    async remove(id) {
      if (checking.has(id)) await checking.get(id);
      return mutate(async () => { account(id); if ([...locks.values()].includes(id)) throw new Error('这个账号仍有任务，结束后再移除'); await driver?.close(id); data.accounts = data.accounts.filter(a => a.id !== id); if (data.activeId === id) data.activeId = data.accounts[0]?.id || null; return snapshot(); });
    },
    async open(id) { account(id); if (!driver) throw new Error('请在 NeoCanvas 桌面版打开豆包登录窗口'); await driver.open(id); await mutate(() => { const a = account(id); a.state = 'loading'; a.message = '请在'+(provider==='chatgpt'?'ChatGPT':'豆包')+'官方窗口完成登录，随后返回画布'; }); return check(id); },
    check,
    async diagnostics(id,task) { account(id); return typeof driver?.diagnostics==='function'?driver.diagnostics(id,task):{available:false}; },
    // A task owns a frozen account ID. Switching activeId cannot retarget it.
    bindTask(taskId, requestedId = data.activeId) {
      if (locks.has(taskId)) return locks.get(taskId);
      const a = account(requestedId); if (a.state !== 'ready') throw new Error('请先登录并检测所选豆包账号'); locks.set(taskId, a.id); return a.id;
    },
    releaseTask(taskId) { locks.delete(taskId); },
    reserveTask(taskId, selectedId = data.activeId) {
      if (typeof driver?.generate !== 'function') throw new Error('当前运行环境不支持豆包网页生成，请打开新版桌面程序');
      const a = account(selectedId);
      if (a.state !== 'ready' && !(a.everReady && ['closed', 'saved'].includes(a.state))) throw new Error('请先在'+(provider==='chatgpt'?'ChatGPT':'豆包')+'账号页登录并检测当前账号');
      if (!locks.has(taskId)) locks.set(taskId, a.id); return locks.get(taskId);
    },
    async generate(taskId, request, options) {
      const id = locks.get(taskId); if (!id) throw new Error('豆包任务尚未绑定账号');
      return driver.generate(id, { ...request, id: taskId }, options);
    },
    close() { if (closePromise) return closePromise; closed = true; clearInterval(timer); closePromise = (async () => { await Promise.allSettled([...checking.values()]); await tail; await driver?.closeAll(); if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } })(); return closePromise; },
  };
  // Dedicated loopback listener: never rebinding the canvas service or exposing
  // browser cookies. The random token is private to this process.
  const token = randomBytes(32).toString('hex');
  server = http.createServer(async (req, res) => {
    const respond = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
    if (!equal(req.headers.authorization, 'Bearer ' + token) || req.headers.origin) return respond(403, { error: 'Forbidden' });
    if (req.method !== 'GET' || req.url !== '/status') return respond(404, { error: 'Not found' });
    return respond(200, snapshot());
  });
  const listen = value => new Promise((resolve, reject) => { const failed = e => { server.off('listening', ready); reject(e); }; const ready = () => { server.off('error', failed); resolve(); }; server.once('error', failed); server.once('listening', ready); server.listen(value, '127.0.0.1'); });
  try { await listen(port); } catch (e) { if (e.code !== 'EADDRINUSE') throw e; await listen(0); }
  origin = 'http://127.0.0.1:' + server.address().port;
  hub.origin = origin;
  timer = setInterval(() => { if (!closed && driver) for (const a of data.accounts) if (driver.isOpen(a.id)) void check(a.id).catch(() => {}); }, 7000); timer.unref();
  await save(); return hub;
}
