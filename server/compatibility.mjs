import { id, validateGraph, sortParentFirst } from './domain.mjs';
const mapping = { text: 'text', image: 'image', video: 'video', audio: 'audio', mediaInput: 'media', media: 'media', group: 'group', comment: 'note', note: 'note' };
const cleanUrl = value => typeof value === 'string' && /^https?:\/\//.test(value) ? value : '';
function pixelSize(value, fallback) { const match = typeof value === 'string' ? /^\s*(\d+(?:\.\d+)?)\s*(?:px)?\s*$/i.exec(value) : null; const number = typeof value === 'number' ? value : match ? Number(match[1]) : NaN; return Number.isFinite(number) && number > 0 ? number : fallback; }
function resultFor(kind, value) {
  if (!value) return undefined;
  if (kind === 'text' || kind === 'note') { const text = typeof value === 'string' ? value : value.text || value.content; return typeof text === 'string' ? { text } : undefined; }
  const items = Array.isArray(value) ? value : [value];
  const urls = items.map(v => cleanUrl(typeof v === 'string' ? v : v.url || v.imageUrl || v.videoUrl || v.audioUrl)).filter(Boolean);
  return urls.length ? { url: urls[0], urls, ...(kind === 'audio' ? { mime: 'audio/mpeg' } : {}) } : undefined;
}
export function normalizeProjectImport(input) {
  const raw = input.project || input;
  if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) throw new Error('未找到节点与连线，文件不是可识别的画布 JSON');
  if (raw.nodes.length > 2000 || raw.edges.length > 5000) throw new Error('项目超过容量限制');
  if (raw.nodes.every(n => n.type === 'creative' && mapping[n.data?.kind])) return { project: structuredClone(raw), warnings: [] };
  const warnings = [], now = Date.now();
  const nodes = raw.nodes.map(n => {
    const d = n.data && typeof n.data === 'object' ? structuredClone(n.data) : {}, originalType = String(n.type || d.kind || d.icon || 'unknown'), supported = mapping[originalType], kind = supported || 'note';
    if (!supported) warnings.push(`节点「${d.label || n.id}」的 ${originalType} 功能尚未实现，已保留原始数据并转为待迁移便笺`);
    const result = resultFor(kind, d.result), assetUrl = cleanUrl(d.mediaUrl || d.imageUrl || d.videoUrl || d.audioUrl), normalized = { ...d, kind, title: String(d.title || d.label || originalType), prompt: typeof d.prompt === 'string' ? d.prompt : '', content: supported ? String(d.content || (kind === 'note' ? d.text || '' : '')) : `待迁移节点：${originalType}\n\n本版暂不执行此功能，原始参数保留在 originalData 字段中。`, status: 'idle', originalType, ...(result ? { result } : {}), ...(assetUrl ? { assetUrl } : {}), ...(!supported ? { originalData: d } : {}) };
    if (kind === 'media') normalized.mime = typeof d.mime === 'string' && d.mime.includes('/') ? d.mime : ({ image: 'image/png', video: 'video/mp4', audio: 'audio/mpeg' })[d.mediaType] || '';
    delete normalized.uploadPreviewUrl; delete normalized.uploadProgress; delete normalized.taskId; delete normalized.error;
    if (result) normalized.status = 'success';
    const output = { id: String(n.id), type: 'creative', position: { x: Number(n.position?.x) || 0, y: Number(n.position?.y) || 0 }, data: normalized };
    const parentId = n.parentId || n.parentNode; if (parentId) output.parentId = String(parentId);
    if (kind === 'group') { output.width = Math.max(280, pixelSize(n.style?.width || n.width || n.measured?.width, 740)); output.height = Math.max(180, pixelSize(n.style?.height || n.height || n.measured?.height, 470)); output.style = { width: output.width, height: output.height }; output.zIndex = -1; }
    return output;
  });
  const edges = raw.edges.map(e => ({ id: String(e.id || id()), source: String(e.source), target: String(e.target), ...(e.sourceHandle ? { sourceHandle: e.sourceHandle } : {}), ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}), ...(e.data?.curve ? { data:{curve:structuredClone(e.data.curve)} } : {}) }));
  const project = { id: id(), title: String(raw.title || raw.name || '原站导入画布').slice(0, 100), schemaVersion: 2, revision: 1, nodes: sortParentFirst(nodes), edges, viewport: raw.viewport || { x: 0, y: 0, zoom: 0.8 }, createdAt: now, updatedAt: now, importWarnings: warnings };
  validateGraph(project); return { project, warnings };
}
