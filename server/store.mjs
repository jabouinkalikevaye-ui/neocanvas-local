import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { newProject, validateGraph, applyOperations, id } from './domain.mjs';
import {remapProduction} from '../shared/production.mjs';
import { recordWebOutcome, pendingWebReview, webReviewMessage } from '../shared/web-reliability.mjs';
export class Store {
  constructor(root, seal) { this.root = root; this.seal = seal; this.tail = Promise.resolve(); this.listeners = new Set(); }
  async init() {
    await fs.mkdir(path.join(this.root, 'assets'), { recursive: true });
    try { this.data = JSON.parse(await fs.readFile(path.join(this.root, 'workspace.json'), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw new Error('项目数据无法读取，已保留原文件，请先备份检查'); this.data = { projects: [newProject('雨后城市 · 第一张创作画布', true)], assets: [], jobs: [] }; }
    this.data.folders ||= [];
    if (!this.seal) {
      const keyFile = path.join(this.root, '.secret-key');
      let key; try { key = await fs.readFile(keyFile); } catch (e) { if (e.code !== 'ENOENT') throw e; key = randomBytes(32); await fs.writeFile(keyFile, key, { mode: 0o600 }); }
      this.seal = {};
      this.seal.encrypt = text => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv), encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]); return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64'); };
      this.seal.decrypt = text => { const b = Buffer.from(text, 'base64'), cipher = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); cipher.setAuthTag(b.subarray(12, 28)); return Buffer.concat([cipher.update(b.subarray(28)), cipher.final()]).toString('utf8'); };
    }
    try { this.settings = JSON.parse(await fs.readFile(path.join(this.root, 'settings.json'), 'utf8')); }
    catch (e) { if (e.code !== 'ENOENT') throw e; this.settings = { text: { mode: 'ollama', endpoint: 'http://127.0.0.1:11434/api/generate', model: 'qwen3:8b', enabled: false }, image: { mode: 'compatible', endpoint: '', model: '', enabled: false }, video: { mode: 'generic', endpoint: '', pollEndpoint: '', model: '', enabled: false } }; }
    this.settings.assistant ||= {mode:'compatible',endpoint:'',model:'',enabled:false};
    this.settings.audio ||= { mode: 'speech', endpoint: '', model: '', voice: 'alloy', enabled: false };
    for (const j of this.data.jobs) if (['queued', 'running'].includes(j.status)) {
      j.status = 'interrupted'; j.finishedAt = Date.now(); recordWebOutcome(j);
      j.error = pendingWebReview(j) ? '软件关闭时未能核实官网结果。' + webReviewMessage : '应用上次关闭时任务中断，尚未发送的任务可以重新运行';
    }
    for (const p of this.data.projects) { validateGraph(p); for (const n of p.nodes) if (['queued', 'running'].includes(n.data.status)) { const job = this.data.jobs.find(j => j.id === n.data.taskId); n.data.status = 'failed'; n.data.error = pendingWebReview(job) ? job.error : '上次运行中断，尚未发送的任务可以重新运行'; } }
    this.mcpToken = await this.readToken('mcp-token'); this.sessionToken = randomBytes(32).toString('hex'); await this.persist();
    return this;
  }
  async readToken(name) { const p = path.join(this.root, name); try { return (await fs.readFile(p, 'utf8')).trim(); } catch (e) { if (e.code !== 'ENOENT') throw e; const value = randomBytes(32).toString('hex'); await fs.writeFile(p, value, { mode: 0o600 }); return value; } }
  async atomic(name, object) { const p = path.join(this.root, name), tmp = `${p}.${id()}.tmp`; await fs.writeFile(tmp, JSON.stringify(object, null, 2), { mode: 0o600 }); await fs.rename(tmp, p); }
  async persist() { await this.atomic('workspace.json', this.data); }
  async transaction(fn) {
    const task = this.tail.then(async () => { const before = structuredClone(this.data); try { const result = await fn(); await this.persist(); this.emit(); return structuredClone(result ?? null); } catch (e) { this.data = before; throw e; } });
    this.tail = task.catch(() => {}); return task;
  }
  emit() { for (const listener of this.listeners) listener(); }
  project(key) { const p = this.data.projects.find(p => p.id === key); if (!p) throw Object.assign(new Error('画布不存在'), { status: 404 }); return p; }
  summary() { return this.data.projects.map(({ nodes, edges, production, productionHistory, ...p }) => ({ ...p, productionShotCount:production?.episodes?.reduce((n,e)=>n+e.shots.length,0)||0, nodeCount: nodes.length, cover: nodes.find(n => n.data.result?.url || n.data.assetUrl)?.data })); }
  create(title, starter) { return this.transaction(() => { const p = newProject(title || '未命名画布', starter); this.data.projects.unshift(p); return p; }); }
  folder(id) { const folder = this.data.folders.find(f => f.id === id); if (!folder) throw new Error('文件夹不存在'); return folder; }
  createFolder(name) { return this.transaction(() => { if (typeof name !== 'string' || !name.trim()) throw new Error('请输入文件夹名称'); const folder = { id: id(), name: name.trim().slice(0, 60), createdAt: Date.now() }; this.data.folders.push(folder); return folder; }); }
  renameFolder(key, name) { return this.transaction(() => { if (typeof name !== 'string' || !name.trim()) throw new Error('请输入文件夹名称'); const f = this.folder(key); f.name = name.trim().slice(0, 60); return f; }); }
  removeFolder(key) { return this.transaction(() => { this.folder(key); this.data.folders = this.data.folders.filter(f => f.id !== key); for (const p of this.data.projects) if (p.folderId === key) p.folderId = null; }); }
  moveProject(key, folderId) { return this.transaction(() => { if (folderId) this.folder(folderId); const p = this.project(key); p.folderId = folderId || null; p.updatedAt = Date.now(); return p; }); }
  cloneProject(key) { return this.transaction(() => { const p = structuredClone(this.project(key)), mapping = new Map(p.nodes.map(n => [n.id, id()])); p.id = id(); p.title = `${p.title.slice(0, 80)} · 副本`; p.createdAt = p.updatedAt = Date.now(); p.revision = 1; p.nodes = p.nodes.map(n => { const old = n.id; n.id = mapping.get(old); if(Array.isArray(n.data.promptMentions))n.data.promptMentions=n.data.promptMentions.map(m=>({...m,nodeId:mapping.get(m.nodeId)||m.nodeId})); if(n.data.productionAISourceNodeId)n.data.productionAISourceNodeId=mapping.get(n.data.productionAISourceNodeId)||n.data.productionAISourceNodeId;if(Array.isArray(n.data.productionReferenceIds))n.data.productionReferenceIds=n.data.productionReferenceIds.map(k=>mapping.get(k)||k);if(n.data.productionSignature){delete n.data.productionSignature;n.data.productionStale=!!n.data.result;} if (n.parentId) n.parentId = mapping.get(n.parentId); if (n.data.childNodeIds) n.data.childNodeIds = n.data.childNodeIds.map(x => mapping.get(x)).filter(Boolean); n.data.status = 'idle'; delete n.data.taskId; delete n.data.error; return n; }); p.edges = p.edges.map(e => ({ ...e, id: id(), source: mapping.get(e.source), target: mapping.get(e.target) })); if(p.production)p.production=remapProduction(p.production,mapping);delete p.productionHistory;delete p.webSessions;validateGraph(p); this.data.projects.unshift(p); return p; }); }
  history(projectId, nodeId) { this.project(projectId); return this.data.jobs.filter(j => j.projectId === projectId && j.nodeId === nodeId).map(j => ({ ...j })); }
  restoreResult(projectId, nodeId, jobId) { return this.transaction(() => { const p = this.project(projectId), n = p.nodes.find(n => n.id === nodeId), job = this.history(projectId, nodeId).find(j => j.id === jobId); if (!n || !job?.result || job.status !== 'success') throw new Error('该历史记录没有可恢复的成功结果'); if (['running', 'queued'].includes(n.data.status)) throw new Error('请先停止该节点的任务'); n.data.result = structuredClone(job.result); n.data.status = 'success'; n.data.lastRunAt = Date.now(); delete n.data.error; p.updatedAt = Date.now(); p.revision++; return p; }); }
  ops(key, operations) { return this.transaction(() => { const p = applyOperations(this.project(key), operations); this.data.projects[this.data.projects.findIndex(x => x.id === key)] = p; return p; }); }
  importProject(input) { return this.transaction(() => { validateGraph(input); const p = { ...structuredClone(input), id: id(), title: `${String(input.title || '导入画布').slice(0, 80)} · 导入`, revision: 1, schemaVersion: 1, createdAt: Date.now(), updatedAt: Date.now() }; delete p.webSessions; for (const n of p.nodes) if (['running', 'queued'].includes(n.data.status)) n.data.status = 'idle'; this.data.projects.unshift(p); return p; }); }
  publicSettings() { return Object.fromEntries(Object.entries(this.settings).map(([kind, { secret, ...profile }]) => [kind, { ...profile, hasKey: !!secret }])); }
  profile(kind) { const p = this.settings[kind]; if (!p?.enabled) throw new Error(`请先在设置中启用${{ text: '文本', image: '图像', video: '视频', audio: '音频' }[kind]}模型`); return { ...p, apiKey: p.secret ? this.seal.decrypt(p.secret) : '' }; }
  saveSettings(patch) {
    const task = this.tail.then(async () => {
      const next = structuredClone(this.settings);
      for (const kind of ['text', 'image', 'video', 'audio', 'assistant']) if (patch[kind]) {
        const p = patch[kind], old = next[kind];
        for (const key of ['endpoint', 'model', 'pollEndpoint', 'mode', ...(kind === 'audio' ? ['voice'] : [])]) if (p[key] !== undefined) old[key] = String(p[key]).trim().slice(0, 2000);
        if (p.enabled !== undefined) old.enabled = !!p.enabled;
        if (p.apiKey) old.secret = this.seal.encrypt(String(p.apiKey));
        if (p.clearKey) delete old.secret;
        if (old.enabled) { const u = new URL(old.endpoint); if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('请输入有效的 HTTP(S) 接口地址'); if (!old.model) throw new Error('请填写模型名称'); }
      }
      await this.atomic('settings.json', next); this.settings = next; return this.publicSettings();
    }); this.tail = task.catch(() => {}); return task;
  }
}
