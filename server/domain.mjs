import { randomUUID } from 'node:crypto';
import {normalizeNodeSize,clearNodeSize} from '../shared/node-size.mjs';
export const id = () => randomUUID();
export const kinds = ['text', 'image', 'video', 'audio', 'media', 'note', 'group'];
export const titles = { text: '文本灵感', image: '图像生成', video: '视频生成', audio: '音频生成', media: '参考素材', note: '创作便笺', group: '节点分组' };
export function node(kind, position = { x: 0, y: 0 }, data = {}) {
  if (!kinds.includes(kind)) throw new Error('不支持的节点类型');
  return { id: id(), type: 'creative', position, ...(kind === 'group' ? { width: 740, height: 470, zIndex: -1, style: { width: 740, height: 470 } } : {}), data: { kind, title: titles[kind], prompt: '', content: '', status: 'idle', aspectRatio: '16:9', duration: 5, ...(kind === 'audio' ? { voice: 'alloy', speed: 1 } : {}), ...data } };
}
export function newProject(title = '未命名画布', starter = false) {
  const nodes = starter ? [
    node('note', { x: -330, y: 30 }, { title: '从一个想法开始', content: '这是你的本地创作画布。\n\n① 写下灵感或导入素材\n② 从节点右侧拖线，连接下一个节点\n③ 配置模型后，运行整条工作流\n\n所有项目自动保存在本机。' }),
    node('text', { x: 40, y: 0 }, { title: '01 / 故事灵感', prompt: '构思一个关于雨后城市的电影镜头，用中文写一段具体的画面描述，包含人物、光线和构图。' }),
    node('image', { x: 430, y: 65 }, { title: '02 / 视觉探索', prompt: '将上游的画面描述转化为电影感分镜。保留空间关系、光线方向和主体特征。' }),
    node('video', { x: 820, y: 0 }, { title: '03 / 让画面流动', prompt: '延续参考画面的构图，镜头缓慢推进，环境细节轻微运动。', duration: 5 })
  ] : [];
  const edges = starter ? [ { id: id(), source: nodes[1].id, target: nodes[2].id }, { id: id(), source: nodes[2].id, target: nodes[3].id } ] : [];
  return { id: id(), title: title.slice(0, 100), schemaVersion: 1, revision: 1, createdAt: Date.now(), updatedAt: Date.now(), nodes, edges, viewport: { x: 0, y: 0, zoom: 0.8 } };
}
const runtimeKeys = ['status', 'error', 'result', 'taskId', 'lastRunAt'];
const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const nodeMap = nodes => nodes instanceof Map ? nodes : new Map((Array.isArray(nodes) ? nodes : nodes.nodes).map(n => [n.id, n]));
export function absolutePosition(nodeOrId, nodes) {
  const map = nodeMap(nodes), current = typeof nodeOrId === 'string' ? map.get(nodeOrId) : nodeOrId;
  if (!current) throw new Error('节点不存在');
  const position = { x: 0, y: 0 }, visited = new Set();
  let n = current;
  while (n) {
    if (visited.has(n.id)) throw new Error('分组层级存在循环');
    visited.add(n.id);
    if (!Number.isFinite(n.position?.x) || !Number.isFinite(n.position?.y)) throw new Error('节点位置无效');
    position.x += n.position.x; position.y += n.position.y;
    if (!n.parentId) break;
    n = map.get(n.parentId);
    if (!n) throw new Error('父分组不存在');
    if (n.data?.kind !== 'group') throw new Error('父节点必须是分组');
  }
  return position;
}
export function sortParentFirst(nodes) {
  const map = nodeMap(nodes), result = [], visited = new Set(), visiting = new Set();
  function visit(n) {
    if (visiting.has(n.id)) throw new Error('分组层级存在循环');
    if (visited.has(n.id)) return;
    visiting.add(n.id);
    if (n.parentId) { const parent = map.get(n.parentId); if (!parent || parent.data?.kind !== 'group') throw new Error('父分组不存在或类型无效'); visit(parent); }
    visiting.delete(n.id); visited.add(n.id); result.push(n);
  }
  for (const n of nodes) visit(n);
  return result;
}
function refreshGroupChildren(project) {
  for (const n of project.nodes) if (n.data.kind === 'group') n.data.childNodeIds = [];
  const map = nodeMap(project);
  for (const n of project.nodes) if (n.parentId) map.get(n.parentId)?.data.childNodeIds?.push(n.id);
}
function selectedIds(value) {
  if (!Array.isArray(value) || value.some(x => typeof x !== 'string')) throw new Error('节点清单无效');
  return new Set(value);
}
function dimensions(n) {
  const dimension = (v, fallback) => { const parsed = Number.parseFloat(v); return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback; };
  return { width: dimension(n.width ?? n.measured?.width ?? n.style?.width, 310), height: dimension(n.height ?? n.measured?.height ?? n.style?.height, 300) };
}
function groupNodes(project, operation) {
  sortParentFirst(project.nodes);
  const chosen = selectedIds(operation.ids), map = nodeMap(project);
  if (!chosen.size) throw new Error('请先选择需要分组的节点');
  for (const key of chosen) if (!map.has(key)) throw new Error('节点不存在');
  const selected = project.nodes.filter(n => {
    if (!chosen.has(n.id)) return false;
    let parent = n.parentId;
    while (parent) { if (chosen.has(parent)) return false; parent = map.get(parent)?.parentId; }
    return true;
  });
  const key = operation.id || id();
  if (typeof key !== 'string' || !key || key.length > 100 || map.has(key)) throw new Error('分组编号无效或已存在');
  const commonParent = selected.every(n => n.parentId === selected[0].parentId) ? selected[0].parentId : undefined;
  const parentPosition = commonParent ? absolutePosition(commonParent, map) : { x: 0, y: 0 };
  const positions = new Map(selected.map(n => [n.id, absolutePosition(n, map)]));
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const n of selected) { const p = positions.get(n.id), size = dimensions(n); left = Math.min(left, p.x); top = Math.min(top, p.y); right = Math.max(right, p.x + size.width); bottom = Math.max(bottom, p.y + size.height); }
  const padding = 40, groupPosition = { x: left - padding, y: top - padding - 20 };
  const group = node('group', { x: groupPosition.x - parentPosition.x, y: groupPosition.y - parentPosition.y }, { title: typeof operation.title === 'string' && operation.title.trim() ? operation.title.trim().slice(0, 100) : '节点分组' });
  group.id = key; group.width = Math.max(280, right - left + padding * 2); group.height = Math.max(180, bottom - top + padding * 2 + 20); group.style = { width: group.width, height: group.height };
  if (commonParent) group.parentId = commonParent;
  for (const n of selected) { const absolute = positions.get(n.id); n.parentId = key; n.position = { x: absolute.x - groupPosition.x, y: absolute.y - groupPosition.y }; }
  project.nodes.push(group);
}
function duplicateNodes(project, operation) {
  sortParentFirst(project.nodes);
  const chosen = selectedIds(operation.ids), existing = nodeMap(project);
  if (!chosen.size) throw new Error('请先选择需要复制的节点');
  for (const key of chosen) if (!existing.has(key)) throw new Error('节点不存在');
  const copied = new Set(chosen), children = new Map();
  for (const n of project.nodes) if (n.parentId) { if (!children.has(n.parentId)) children.set(n.parentId, []); children.get(n.parentId).push(n.id); }
  const groups = [...chosen].filter(key => existing.get(key).data.kind === 'group');
  for (let i = 0; i < groups.length; i++) for (const key of children.get(groups[i]) || []) {
    if (!copied.has(key)) copied.add(key);
    if (existing.get(key).data.kind === 'group' && !groups.includes(key)) groups.push(key);
  }
  const supplied = operation.idMap;
  if (supplied !== undefined && (!supplied || typeof supplied !== 'object' || Array.isArray(supplied))) throw new Error('复制编号映射必须为对象');
  const ids = new Map(), newIds = new Set();
  for (const [oldId, newId] of Object.entries(supplied || {})) {
    if (!copied.has(oldId)) throw new Error('复制编号映射包含未选择的节点');
    if (typeof newId !== 'string' || !newId.trim() || newId.length > 100 || existing.has(newId) || newIds.has(newId)) throw new Error('复制编号映射存在无效、重复或冲突编号');
    ids.set(oldId, newId); newIds.add(newId);
  }
  for (const key of copied) if (!ids.has(key)) { let next; do { next = id(); } while (existing.has(next) || newIds.has(next)); ids.set(key, next); newIds.add(next); }
  const nodes = project.nodes.filter(n => copied.has(n.id)).map(n => {
    const clone = structuredClone(n), root = !copied.has(n.parentId);
    clone.id = ids.get(n.id);
    if(Array.isArray(clone.data.promptMentions))clone.data.promptMentions=clone.data.promptMentions.map(m=>({...m,nodeId:ids.get(m.nodeId)||m.nodeId}));
    if(clone.data.productionAISourceNodeId)clone.data.productionAISourceNodeId=ids.get(clone.data.productionAISourceNodeId)||clone.data.productionAISourceNodeId;if(Array.isArray(clone.data.productionReferenceIds))clone.data.productionReferenceIds=clone.data.productionReferenceIds.map(k=>ids.get(k)||k);if (n.parentId) clone.parentId = ids.get(n.parentId) || n.parentId;
    if (root) { clone.position = { x: n.position.x + 50, y: n.position.y + 50 }; clone.data.title = `${n.data.title || titles[n.data.kind]} · 副本`.slice(0, 100); }
    if (['running', 'queued'].includes(clone.data.status)) { clone.data.status = 'idle'; delete clone.data.error; }
    delete clone.data.taskId; delete clone.dragging; clone.selected = false;
    return clone;
  });
  const usedEdges = new Set(project.edges.map(e => e.id));
  const edges = project.edges.filter(e => copied.has(e.source) && copied.has(e.target)).map(e => {
    let next; do { next = id(); } while (usedEdges.has(next)); usedEdges.add(next);
    return { ...structuredClone(e), id: next, source: ids.get(e.source), target: ids.get(e.target), selected: false };
  });
  project.nodes.push(...nodes); project.edges.push(...edges);
}
function removeNodesPreservingChildren(project, removed) {
  const before = nodeMap(project), positions = new Map(project.nodes.map(n => [n.id, absolutePosition(n, before)]));
  project.nodes = project.nodes.filter(n => !removed.has(n.id));
  for (const n of project.nodes) {
    if (!n.parentId || !removed.has(n.parentId)) continue;
    let parentId = before.get(n.parentId)?.parentId;
    while (parentId && removed.has(parentId)) parentId = before.get(parentId)?.parentId;
    const parentPosition = parentId ? positions.get(parentId) : { x: 0, y: 0 }, absolute = positions.get(n.id);
    if (parentId) n.parentId = parentId; else delete n.parentId;
    n.position = { x: absolute.x - parentPosition.x, y: absolute.y - parentPosition.y };
  }
  project.edges = project.edges.filter(e => !removed.has(e.source) && !removed.has(e.target));
}
export function validateGraph(project) {
  if (!project || !Array.isArray(project.nodes) || !Array.isArray(project.edges)) throw new Error('项目格式不正确');
  if (project.nodes.length > 2000 || project.edges.length > 5000) throw new Error('超过画布容量限制');
  const ids = new Set();
  for (const n of project.nodes) {
    if (!n || typeof n.id !== 'string' || !n.id || n.id.length > 100 || ids.has(n.id) || !kinds.includes(n.data?.kind)) throw new Error('节点数据无效或编号重复');
    if (!Number.isFinite(n.position?.x) || !Number.isFinite(n.position?.y)) throw new Error('节点位置无效');
    if (n.parentId != null && (typeof n.parentId !== 'string' || !n.parentId)) throw new Error('父分组编号无效');
    ids.add(n.id);
  }
  sortParentFirst(project.nodes);
  const edgeIds = new Set();
  for (const e of project.edges) {
    if (!e || typeof e.id !== 'string' || !e.id || e.id.length > 200 || edgeIds.has(e.id) || !ids.has(e.source) || !ids.has(e.target) || e.source === e.target) throw new Error('连线引用了无效节点或编号重复');
    for (const key of ['sourceHandle', 'targetHandle']) if (e[key] != null && (typeof e[key] !== 'string' || e[key].length > 100)) throw new Error('连线端口无效');
    edgeIds.add(e.id);
  }
  topological(project);
  return project;
}
export function topological(project, requestedIds) {
  const all = new Map(project.nodes.map(n => [n.id, n]));
  const wanted = requestedIds ? new Set(requestedIds) : new Set(all.keys());
  for (const n of wanted) if (!all.has(n)) throw new Error('节点不存在');
  const result = [], visiting = new Set(), visited = new Set();
  function visit(key) {
    if (visiting.has(key)) throw new Error('工作流存在循环连接，请先断开循环');
    if (visited.has(key)) return;
    visiting.add(key);
    for (const e of project.edges.filter(e => e.target === key)) if (all.has(e.source)) visit(e.source);
    visiting.delete(key); visited.add(key);
    if (wanted.has(key)) result.push(key);
  }
  for (const key of wanted) visit(key);
  return result;
}
export function applyOperations(project, operations) {
  if (!Array.isArray(operations) || operations.length > 1000) throw new Error('无效的画布操作');
  const p = structuredClone(project);
  for (const op of operations) {
    if (op.type === 'rename') { if (typeof op.title !== 'string' || !op.title.trim()) throw new Error('请输入画布名称'); p.title = op.title.trim().slice(0, 100); }
    else if(op.type==='set-skills'){if(!Array.isArray(op.skillIds)||op.skillIds.length>8||op.skillIds.some(x=>typeof x!=='string'))throw Error('画布最多选择 8 个默认技能');p.skillIds=[...new Set(op.skillIds)];}
    else if (op.type === 'add-node') { p.nodes.push(node(op.kind, op.position, op.data)); if (op.id) p.nodes.at(-1).id = op.id; if (op.parentId) p.nodes.at(-1).parentId = op.parentId; }
    else if (op.type === 'update-node') {
      const n = p.nodes.find(n => n.id === op.id); if (!n) throw new Error('节点不存在');
      if (has(op, 'parentId') && op.parentId !== n.parentId) {
        const before = absolutePosition(n, p.nodes), parent = op.parentId ? p.nodes.find(x => x.id === op.parentId) : null;
        if (op.parentId && (!parent || parent.data.kind !== 'group')) throw new Error('父分组不存在或类型无效');
        const parentPosition = parent ? absolutePosition(parent, p.nodes) : { x: 0, y: 0 };
        if (op.parentId) n.parentId = op.parentId; else delete n.parentId;
        n.position = { x: before.x - parentPosition.x, y: before.y - parentPosition.y };
      }
      if (op.position) n.position = op.position;
      if (op.data) { const d = { ...op.data }; for (const key of [...runtimeKeys, 'kind', 'childNodeIds']) delete d[key]; n.data = { ...n.data, ...d }; }
      if (op.size) { const size=normalizeNodeSize(n.data.kind,op.size);Object.assign(n,size);n.style={...n.style,...size}; }
    } else if(op.type==='reset-size') { const n=p.nodes.find(n=>n.id===op.id);if(!n)throw Error('节点不存在');clearNodeSize(n);
    } else if(op.type==='update-edge') {
      const edge=p.edges.find(e=>e.id===op.id);if(!edge)throw new Error('连接线不存在');
      const curve=op.data?.curve;if(!curve||!['in','out'].every(k=>['x','y'].every(axis=>Number.isFinite(curve[k]?.[axis])&&Math.abs(curve[k][axis])<=100000)))throw new Error('连接线曲率无效');
      edge.data={...edge.data,curve:structuredClone(curve)};
    } else if (op.type === 'remove-nodes') removeNodesPreservingChildren(p, selectedIds(op.ids));
    else if (op.type === 'group-nodes') groupNodes(p, op);
    else if (op.type === 'duplicate-nodes') duplicateNodes(p, op);
    else if(op.type==='paste-nodes'){if(!Array.isArray(op.nodes)||!op.nodes.length||op.nodes.length>200||!Array.isArray(op.edges)||op.edges.length>1000)throw Error('粘贴节点数据无效');const ids=new Set(p.nodes.map(n=>n.id)),edgeIds=new Set(p.edges.map(e=>e.id));for(const n of op.nodes){if(!n||typeof n.id!=='string'||ids.has(n.id)||!kinds.includes(n.data?.kind))throw Error('粘贴的节点无效');ids.add(n.id);}for(const e of op.edges){if(!e||typeof e.id!=='string'||edgeIds.has(e.id))throw Error('粘贴的连接线无效');edgeIds.add(e.id);}p.nodes.push(...structuredClone(op.nodes));p.edges.push(...structuredClone(op.edges));}
    else if (op.type === 'ungroup-nodes') { const removed = selectedIds(op.ids); for (const key of removed) if (p.nodes.find(n => n.id === key)?.data.kind !== 'group') throw new Error('解组目标必须为分组'); removeNodesPreservingChildren(p, removed); }
    else if (op.type === 'add-edge') { if (!p.edges.some(e => e.source === op.source && e.target === op.target && (e.sourceHandle ?? null) === (op.sourceHandle ?? null) && (e.targetHandle ?? null) === (op.targetHandle ?? null))) p.edges.push({ id: op.id || id(), source: op.source, target: op.target, ...(has(op, 'sourceHandle') ? { sourceHandle: op.sourceHandle } : {}), ...(has(op, 'targetHandle') ? { targetHandle: op.targetHandle } : {}) }); }
    else if (op.type === 'remove-edges') p.edges = p.edges.filter(e => !op.ids.includes(e.id));
    else if (op.type === 'viewport') p.viewport = op.viewport;
    else if (op.type === 'restore-graph') {
      const current = new Map(p.nodes.map(n => [n.id, n.data]));
      p.nodes = structuredClone(op.nodes).map(n => { for (const key of runtimeKeys) { if (current.get(n.id)?.[key] !== undefined) n.data[key] = current.get(n.id)[key]; else delete n.data[key]; } return n; });
      p.edges = structuredClone(op.edges);
    } else throw new Error('未知画布操作');
  }
  validateGraph(p); refreshGroupChildren(p); p.nodes = sortParentFirst(p.nodes); p.revision++; p.updatedAt = Date.now(); return p;
}
export function upstreamInputs(project, nodeId) {
  const map = nodeMap(project), incoming = project.edges.filter(e => e.target === nodeId), sources = [...new Set(incoming.map(e => e.source))];
  return sources.map(key => {
    const n = map.get(key); if (!n) return null;
    const d = n.data, edges = incoming.filter(e => e.source === key), result = d.result, output = [];
    const sourceKind = n.data.kind === 'media' ? d.mime?.split('/')[0] || d.mediaType : n.data.kind;
    const add = (value, kind, mime) => {
      if (Array.isArray(value)) { value.forEach(item => add(item, kind, mime)); return; }
      if (value && typeof value === 'object') { add(value.url || value.imageUrl || value.videoUrl || value.audioUrl, value.kind || kind, value.mime || mime); return; }
      if (typeof value !== 'string' || !value || output.some(r => r.url === value && r.kind === kind)) return;
      const detected = kind || (/\.(?:mp4|webm|mov)(?:[?#]|$)/i.test(value) ? 'video' : /\.(?:mp3|wav|ogg|m4a)(?:[?#]|$)/i.test(value) ? 'audio' : 'image');
      output.push({ url: value, kind: detected, mime: mime || (detected === 'image' ? 'image/png' : detected === 'video' ? 'video/mp4' : detected === 'audio' ? 'audio/mpeg' : '') });
    };
    if (typeof result === 'string' && n.data.kind !== 'text') add(result, sourceKind, d.mime);
    if (result && typeof result === 'object') {
      add(result.url || result.originalUrl, sourceKind, d.mime); add(result.urls, sourceKind, d.mime);
      add(result.imageUrl || result.images, 'image', 'image/png'); add(result.videoUrl || result.videos, 'video', 'video/mp4'); add(result.audioUrl || result.audios, 'audio', 'audio/mpeg');
    }
    if (!output.length) { add(d.assetUrl || d.mediaUrl, sourceKind, d.mime); add(d.assetUrls || d.mediaUrls, sourceKind, d.mime); add(d.imageUrl || d.inputImageUrls, 'image', 'image/png'); add(d.videoUrl || d.inputVideoUrls, 'video', 'video/mp4'); add(d.audioUrl || d.inputAudioUrls, 'audio', 'audio/mpeg'); }
    const refs = output.flatMap(media => edges.map(e => ({ ...media, sourceNodeId: n.id, title: d.title, sourceHandle: e.sourceHandle ?? null, targetHandle: e.targetHandle ?? null })));
    const urlsFor = kind => [...new Set(refs.filter(r => r.kind === kind).map(r => r.url))];
    return { id: n.id, title: d.title, kind: d.kind, mime: output[0]?.mime || d.mime || '', text: d.referenceOnly ? d.prompt || d.content || '' : (typeof result === 'string' && d.kind === 'text' ? result : result?.text) || d.content || (d.kind==='text'?d.prompt:'') || '', url: output[0]?.url || '', urls: [...new Set(output.map(r => r.url))], refs, imageUrls: urlsFor('image'), videoUrls: urlsFor('video'), audioUrls: urlsFor('audio'), sourceHandles: edges.map(e => e.sourceHandle ?? null), targetHandles: edges.map(e => e.targetHandle ?? null) };
  }).filter(Boolean);
}
