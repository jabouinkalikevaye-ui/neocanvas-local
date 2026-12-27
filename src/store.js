import {normalizeMediaFiles} from './media-transfer';
import {copyGraph,pasteGraph} from '../shared/canvas-clipboard.mjs';
import {clearNodeSize,normalizeNodeSize} from '../shared/node-size.mjs';
import { useSyncExternalStore } from 'react';
const uid = () => crypto.randomUUID();
let state = { loaded: false, project: null, projects: [], folders: [], historyNode: null, assets: [], skills: [], jobs: [], settings: {}, selected: [], panel: null, saveState: 'saved', toast: null, error: null, undoCount: 0, redoCount: 0 };
const listeners = new Set(); let token = '', pending = [], processing = false, toastTimer, undoStack = [], redoStack = [], lastHistoryAt = 0;
export const getState = () => state;
export const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn); };
export const setState = patch => { state = { ...state, ...patch }; for (const fn of listeners) fn(); };
export function useApp() { return useSyncExternalStore(subscribe, getState); }
export async function api(route, options = {}) {
  const { body, ...rest } = options;
  const response = await fetch(`/api${route}`, { ...rest, headers: { Authorization: `Bearer ${token}`, ...(body && !(body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}), ...rest.headers }, ...(body !== undefined ? { body: body instanceof Blob ? body : JSON.stringify(body) } : {}) });
  const result = await response.json(); if (!response.ok) throw Object.assign(new Error(result.error || '操作失败'), { status: response.status }); return result;
}
export function toast(message, error = false) { clearTimeout(toastTimer); setState({ toast: { message, error } }); toastTimer = setTimeout(() => setState({ toast: null }), 4200); }
export async function guard(fn) { try { return await fn(); } catch (e) { toast(e.message, true); return null; } }
export async function refresh() {
  const data = await api('/state'); setState(data);
  if (state.project && !processing && !pending.length) { const project = await api(`/projects/${state.project.id}`).catch(() => null); if (project && !processing && !pending.length && project.id === state.project?.id) setState({ project }); }
}
export async function init() {
  try { const r = await fetch('/api/session').then(r => r.json()); token = r.token; await refresh(); const chosen = localStorage.getItem('neocanvas-project'); const first = state.projects.find(p => p.id === chosen) || state.projects[0]; if (first) await openProject(first.id); setState({ loaded: true }); events(); }
  catch (e) { setState({ loaded: true, error: e.message }); }
}
async function events() {
  let queued;
  for (;;) {
    try {
      const r = await fetch('/api/events', { headers: { Authorization: `Bearer ${token}` } }); if (!r.ok) throw new Error('连接中断'); const reader = r.body.getReader(), decoder = new TextDecoder();
      for (;;) { const { value, done } = await reader.read(); if (done) break; if (decoder.decode(value).includes('data:')) { clearTimeout(queued); queued = setTimeout(() => refresh().catch(() => {}), 180); } }
    } catch {} await new Promise(r => setTimeout(r, 2500));
  }
}
export async function settled() { while (processing || pending.length) await new Promise(r => setTimeout(r, 30)); if (state.saveState === 'error') throw new Error('有更改未保存，请重试保存后继续'); }
export async function openProject(key) { await settled(); const project = await api(`/projects/${key}`); undoStack = []; redoStack = []; lastHistoryAt = 0; localStorage.setItem('neocanvas-project', key); setState({ project, selected: [], panel: null, historyNode: null, undoCount: 0, redoCount: 0 }); }
export async function createProject(title = '未命名画布', starter = false) { const p = await api('/projects', { method: 'POST', body: { title, starter } }); await refresh(); await openProject(p.id); toast('新画布已创建'); }
function optimistic(p, ops) {
  p = structuredClone(p);
  for (const op of ops) {
    if (op.type === 'paste-nodes') {p.nodes.push(...structuredClone(op.nodes));p.edges.push(...structuredClone(op.edges));}
    if (op.type === 'rename') p.title = op.title;
    if(op.type==='set-skills')p.skillIds=op.skillIds;
    if (op.type === 'add-node') p.nodes.push({ id: op.id, type: 'creative', position: op.position, ...(op.kind === 'group' ? { zIndex: -1, width: 740, height: 470, style: { width: 740, height: 470 } } : {}), data: { kind: op.kind, title: labels[op.kind], prompt: '', content: '', status: 'idle', aspectRatio: '16:9', duration: 5, ...op.data } });
    if (op.type === 'update-node') { const n = p.nodes.find(n => n.id === op.id); if (n) { if (op.data) Object.assign(n.data, op.data); if (op.position) n.position = op.position; if (op.size) { const size=normalizeNodeSize(n.data.kind,op.size);Object.assign(n,size);n.style={...n.style,...size}; } } }
    if(op.type==='reset-size'){const n=p.nodes.find(n=>n.id===op.id);if(n)clearNodeSize(n);}
    if (op.type === 'remove-nodes') { p.nodes = p.nodes.filter(n => !op.ids.includes(n.id)); p.edges = p.edges.filter(e => !op.ids.includes(e.source) && !op.ids.includes(e.target)); }
    if (op.type === 'add-edge' && !p.edges.some(e => e.source === op.source && e.target === op.target)) p.edges.push({ id: op.id, source: op.source, target: op.target });
    if (op.type === 'remove-edges') p.edges = p.edges.filter(e => !op.ids.includes(e.id));
    if(op.type==='update-edge'){const e=p.edges.find(e=>e.id===op.id);if(e)e.data={...e.data,...op.data};}
    if (op.type === 'restore-graph') { p.nodes = op.nodes; p.edges = op.edges; }
    if (op.type === 'viewport') p.viewport = op.viewport;
  } return p;
}
function checkpoint(force = false) { if (!force && Date.now() - lastHistoryAt < 650) return; lastHistoryAt = Date.now(); undoStack.push({ nodes: structuredClone(state.project.nodes), edges: structuredClone(state.project.edges) }); if (undoStack.length > 50) undoStack.shift(); redoStack = []; }
export function command(ops, history = true) {
  if (!state.project) return;
  if (history) checkpoint(!ops.every(op => op.type === 'update-node' && op.data && !op.position));
  setState({ project: optimistic(state.project, ops), saveState: 'saving', undoCount: undoStack.length, redoCount: redoStack.length });
  const last = pending.at(-1); if (last && ops.length === 1 && last.ops.length === 1 && ops[0].type === 'update-node' && last.ops[0].type === 'update-node' && ops[0].id === last.ops[0].id && state.project.id === last.projectId) { const old = last.ops[0]; last.ops = [{ ...old, ...ops[0], data: { ...old.data, ...ops[0].data } }]; }
  else pending.push({ projectId: state.project.id, ops });
  flush();
}
async function flush() {
  if (processing) return; processing = true;
  while (pending.length) {
    const current = pending.shift();
    try { let project = await api(`/projects/${current.projectId}/ops`, { method: 'POST', body: { operations: current.ops } }); for (const item of pending.filter(x => x.projectId === project.id)) project = optimistic(project, item.ops); if (state.project?.id === project.id) setState({ project }); }
    catch (e) { pending = []; toast(`保存失败：${e.message}。本地编辑仍保留，可重试保存。`, true); setState({ saveState: 'error' }); processing = false; return; }
  } processing = false; setState({ saveState: 'saved' }); refresh().catch(() => {});
}
export const labels = { text: '文本灵感', image: '图像生成', video: '视频生成', audio: '音频生成', media: '参考素材', note: '创作便笺', group: '节点分组' };
export function addNode(kind, position = { x: 80, y: 80 }, data = {}) { const id = uid(); command([{ type: 'add-node', id, kind, position, data }]); setState({ selected: [id] }); return id; }
export function addConnectedNode(kind,position,origin,handleType='source') {if(!state.project?.nodes.some(n=>n.id===origin))return;const nodeId=uid(),edgeId=uid(),source=handleType==='target'?nodeId:origin,target=handleType==='target'?origin:nodeId;command([{type:'add-node',id:nodeId,kind,position,data:{}},{type:'add-edge',id:edgeId,source,target}]);setState({selected:[nodeId]});return nodeId;}
export function updateNode(id, data) { command([{ type: 'update-node', id, data }]); }
export function connect(source, target) { if (source === target) return; const edges = state.project.edges, visited = new Set(); function reaches(key) { if (key === source) return true; if (visited.has(key)) return false; visited.add(key); return edges.filter(e => e.source === key).some(e => reaches(e.target)); } if (reaches(target)) { toast('不能创建循环连接，请保持工作流从上游流向下游', true); return; } command([{ type: 'add-edge', id: uid(), source, target }]); }
export function removeSelected() { if (state.selected.length) { checkpoint(true); command([{ type: 'remove-nodes', ids: state.selected }], false); setState({ selected: [] }); } }
export function descendants(ids) { const selected = new Set(ids); let changed = true; while(changed) { changed = false; for(const n of state.project.nodes) if(n.parentId && selected.has(n.parentId) && !selected.has(n.id)) { selected.add(n.id); changed = true; } } return selected; }
export function duplicateSelected() { const chosen = descendants(state.selected), idMap = Object.fromEntries([...chosen].map(key=>[key,uid()])); if (!chosen.size) return; command([{type:'duplicate-nodes',ids:state.selected,idMap}]); setState({selected:state.selected.map(key=>idMap[key])}); }
export function groupSelected() { if (state.selected.length < 2) {toast('请选择至少两个节点再组合');return;} const id=uid();command([{type:'group-nodes',id,ids:state.selected,title:'创作分组'}]);setState({selected:[id]}); }
export function ungroupSelected(ids=state.selected) { command([{type:'ungroup-nodes',ids}]);setState({selected:[]}); }
export async function runGroup(groupId) { const ids=descendants([groupId]); return run(state.project.nodes.filter(n=>ids.has(n.id)&&['text','image','video','audio'].includes(n.data.kind)).map(n=>n.id)); }
export function layoutGroup(groupId) { const nodes=state.project.nodes.filter(n=>n.parentId===groupId),columns=Math.max(1,Math.ceil(Math.sqrt(nodes.length))),ops=nodes.map((n,i)=>({type:'update-node',id:n.id,position:{x:40+(i%columns)*370,y:70+Math.floor(i/columns)*500}})); ops.push({type:'update-node',id:groupId,size:{width:columns*370+40,height:Math.ceil(nodes.length/columns)*500+70}});command(ops); }
export function undo() { if (!undoStack.length) return; const p = undoStack.pop(); redoStack.push({ nodes: state.project.nodes, edges: state.project.edges }); command([{ type: 'restore-graph', ...p }], false); setState({ undoCount: undoStack.length, redoCount: redoStack.length }); }
export function redo() { if (!redoStack.length) return; const p = redoStack.pop(); undoStack.push({ nodes: state.project.nodes, edges: state.project.edges }); command([{ type: 'restore-graph', ...p }], false); setState({ undoCount: undoStack.length, redoCount: redoStack.length }); }
export async function run(nodeIds) { await settled(); const jobs = await api(`/projects/${state.project.id}/run`, { method: 'POST', body: { nodeIds } }); await refresh(); toast(`已提交 ${jobs.length} 个生成任务`); }
export async function upload(files) { files=normalizeMediaFiles(files);if(!files.length)throw Error('没有选中素材');const result=[];for(const file of files){try{result.push(await api(`/assets?name=${encodeURIComponent(file.name)}`,{method:'POST',body:file}));}catch(error){if(result.length)await refresh().catch(()=>{});throw Error((result.length?`已导入 ${result.length} 个素材；`:'')+`“${file.name}”导入失败：${error.message}`);}}await refresh();toast(`已导入 ${result.length} 个素材${result.some(a=>a.reused)?`，其中 ${result.filter(a=>a.reused).length} 个相同文件已复用`:``}`);return result; }
export async function exportProject() { await settled(); const bundle = await api(`/projects/${state.project.id}/export`); download(JSON.stringify(bundle, null, 2), `${state.project.title}.neocanvas`, 'application/json'); toast('项目已导出，包含使用的本地素材'); }
export function download(content, filename, type = 'text/plain') { const url = URL.createObjectURL(new Blob([content], { type })); const a = document.createElement('a'); a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000); }
export async function importProject(file) { const p = await api('/projects/import', { method: 'POST', body: JSON.parse(await file.text()) }); await refresh(); await openProject(p.id); toast(p.importWarnings?.length ? `已导入，${p.importWarnings.length} 个高级节点保留为待迁移便笺` : '项目与素材已导入'); }
export async function retrySave() { const p = state.project; setState({ saveState: 'saving' }); try { const saved = await api(`/projects/${p.id}/ops`, { method: 'POST', body: { operations: [{ type: 'restore-graph', nodes: p.nodes, edges: p.edges }, { type: 'rename', title: p.title }] } }); setState({ project: saved, saveState: 'saved' }); } catch (e) { setState({ saveState: 'error' }); throw e; } }

export function copySelectedGraph(){return state.project&&copyGraph(state.project,state.selected);}
export function pasteSelectedGraph(snapshot,position){if(!state.project)return;const pasted=pasteGraph(snapshot,state.project,position,uid);command([{type:'paste-nodes',nodes:pasted.nodes,edges:pasted.edges}]);setState({selected:pasted.selected});toast(pasted.missing?'节点已粘贴，部分外部引用请重新选择':'节点已粘贴');}

export async function importTransferredMedia(files,options={}){const projectId=state.project?.id;if(!projectId)throw Error('请先打开画布');const assets=await upload(files);if(state.project?.id!==projectId)throw Error('画布已切换，素材已保存到素材库，请在目标画布中重新添加');return placeTransferredAssets(assets,options);}
export function importLibraryAssets(ids,options={}){if(!Array.isArray(ids)||!ids.length||ids.length>20)throw Error('素材清单无效');const assets=ids.map(id=>state.assets.find(a=>a.id===id));if(assets.some(a=>!a||a.available===false))throw Error('素材不存在或文件已丢失');return placeTransferredAssets(assets,options);}
function placeTransferredAssets(assets,{position,targetId,range}={}){
 const projectId=state.project?.id;if(!projectId)throw Error('请先打开画布');const target=targetId&&state.project.nodes.find(n=>n.id===targetId);if(targetId&&!target)throw Error('目标节点不存在');const ops=[],sources=[];let base=position;if(targetId){const map=new Map(state.project.nodes.map(n=>[n.id,n]));let n=map.get(targetId),x=0,y=0;while(n){x+=n.position.x;y+=n.position.y;n=n.parentId?map.get(n.parentId):null;}base={x:x-380,y:y};}base ||= {x:80,y:80};assets.forEach((a,i)=>{const id=uid(),title=(a.name||'参考素材').replace(/\.[^.]+$/,'');sources.push({id,title});ops.push({type:'add-node',id,kind:'media',position:{x:base.x+i*40,y:base.y+i*60},data:{title,assetUrl:a.url,assetName:a.name,assetId:a.id,mime:a.mime}});});
 if(targetId){const current=state.project.nodes.find(n=>n.id===targetId);if(!current)throw Error('目标节点已删除，素材已保存在素材库');const prompt=current.data.prompt||'',existing=current.data.promptMentions||[],bindings=[...existing],tokens=[];for(const src of sources){let name=src.title.replace(/[@＠【】\n]/g,'').trim().slice(0,80)||'参考素材',token='@【'+name+'】',i=2;while(bindings.some(b=>b.token===token))token='@【'+name+' '+i+++'】';bindings.push({nodeId:src.id,token});tokens.push(token);ops.push({type:'add-edge',id:uid(),source:src.id,target:targetId});}const insert=tokens.join(' '),at=range&&range.text===prompt?Math.min(range.start,prompt.length):prompt.length,end=range&&range.text===prompt?Math.min(range.end,prompt.length):at;const prefix=at&&!/\s$/.test(prompt.slice(0,at))?' ':'';const suffix=end<prompt.length&&!/^\s/.test(prompt.slice(end))?' ':'';ops.push({type:'update-node',id:targetId,data:{prompt:prompt.slice(0,at)+prefix+insert+suffix+prompt.slice(end),promptMentions:bindings}});}
 command(ops);if(!targetId)setState({selected:sources.map(x=>x.id)});toast(targetId?`已添加 ${assets.length} 个参考素材`:`已添加 ${assets.length} 个素材节点`);
}
