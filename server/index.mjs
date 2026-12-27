import http from 'node:http';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { Store } from './store.mjs';
import { Runner } from './generation.mjs';
import { dispatchMcp } from './mcp.mjs';
import { id, validateGraph, applyOperations } from './domain.mjs';
import {normalizeProduction,draftProduction,productionAudit,remapProduction} from '../shared/production.mjs';
import {materializeProduction} from './production.mjs';
import {prepareProductionAI,applyProductionAI} from './production-ai.mjs';
import {projectMediaUrls,remapProjectMedia} from '../shared/project-media.mjs';
import { normalizeProjectImport } from './compatibility.mjs';
import { createDoubaoAccounts } from './doubao-accounts.mjs';
import {AssetLibrary} from './asset-library.mjs';
import {SkillLibrary} from './skills.mjs';
import {budgetSummary,reconcileVideoBudgets} from './video-budget.mjs';
import {createActionWorkflow} from './action-workflow.mjs';
import {CanvasAssistant} from './canvas-assistant.mjs';
import {validateEditor,renderEditor,probeEditorAsset,extractEditorAudio,makeEditorSoundEffect} from './editor.mjs';
import {renderCurveSpeed} from './editor-curve-speed.mjs';
import {listVoices,synthesizeVoice} from './editor-voice.mjs';
import {asrStatus,transcribeEditorAsset} from './editor-asr.mjs';
import {normalizeStudio,productionOverview,importEntityLibrary,editProductionShots} from '../shared/studio.mjs';
import {StudioTools} from './studio-tools.mjs';
import {exportFcp7} from './studio-export.mjs';
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secureEqual = (a, b) => { if (typeof a !== 'string' || typeof b !== 'string') return false; const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
async function body(req, max = 12 * 1024 * 1024) { const chunks = []; let size = 0; for await (const chunk of req) { size += chunk.length; if (size > max) throw Object.assign(new Error('文件或请求超过容量限制'), { status: 413 }); chunks.push(chunk); } return Buffer.concat(chunks); }
async function jsonBody(req, max) { try { return JSON.parse((await body(req, max)).toString()); } catch (e) { if (e.status) throw e; throw new Error('请求 JSON 无效'); } }
function json(res, value, status = 200) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
export async function createApp({ dataDir = process.env.NEOCANVAS_DATA || path.join(appRoot, '.local-data'), port = Number(process.env.PORT || 43127), seal, dev = false, doubaoDriver, chatgptDriver, doubaoPort = 43128, chatgptPort = chatgptDriver ? 43129 : 0 } = {}) {
  const store = await new Store(dataDir, seal).init(); let origin;
  const clients = new Set(); store.listeners.add(() => { for (const client of clients) client.write(`data: changed\n\n`); });
  if(doubaoDriver&&chatgptDriver&&!store.data.webDefaultsV1){await store.saveSettings({text:{mode:'chatgpt-web',model:'ChatGPT 网页',endpoint:'https://chatgpt.com/',enabled:true},image:{mode:'chatgpt-web',model:'ChatGPT 网页',endpoint:'https://chatgpt.com/',enabled:true},video:{mode:'doubao-web',model:'豆包网页',endpoint:'https://www.doubao.com/chat/',enabled:true}});await store.transaction(()=>{store.data.webDefaultsV1=true;});}
  await store.transaction(()=>reconcileVideoBudgets(store));
  const assetLibrary=await new AssetLibrary(store).init();
  const skills=await new SkillLibrary(store,path.join(appRoot,'skills')).init();
  const saveAsset=(...args)=>assetLibrary.save(...args);
  const runner = new Runner(store, saveAsset, '', async input => {
    if (!input.url.startsWith('/media/')) return input;
    const asset = store.data.assets.find(a => a.url === input.url); if (!asset || !asset.mime.startsWith('image/')) return input;
    if (asset.bytes > 20 * 1024 * 1024) throw new Error('参考图片超过 20 MB，请先压缩后再发送到模型');
    const buffer = await fs.readFile(path.join(dataDir, 'assets', path.basename(asset.url))); return { ...input, mime: asset.mime, url: `data:${asset.mime};base64,${buffer.toString('base64')}` };
  });
  const assistant=new CanvasAssistant(store,runner);const editorBusy=new Set();
  const studioTools=await new StudioTools(store,saveAsset).init();
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('X-Frame-Options', 'DENY');
    const host = req.headers.host, current = origin || `http://${host}`;
    const allowed = new Set([current, ...(dev ? ['http://127.0.0.1:5173'] : [])]);
    if (!host || !/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return json(res, { error: 'Host rejected' }, 403);
    if (req.headers.origin && !allowed.has(req.headers.origin)) return json(res, { error: 'Origin rejected' }, 403);
    if (req.headers['sec-fetch-site'] === 'cross-site') return json(res, { error: 'Cross-site request rejected' }, 403);
    let url; try { url = new URL(req.url, current); } catch { return json(res, { error: 'Invalid URL' }, 400); }
    const parts = url.pathname.split('/').filter(Boolean);
    try {
      if (url.pathname === '/api/session' && req.method === 'GET') return json(res, { token: store.sessionToken });
      if (url.pathname === '/mcp') {
        if (!secureEqual(req.headers.authorization, `Bearer ${store.mcpToken}`)) return json(res, { error: 'Unauthorized' }, 401);
        if (req.method === 'GET') { res.writeHead(405); return res.end(); }
        if (req.method !== 'POST') return json(res, { error: 'Method not allowed' }, 405);
        const message = await jsonBody(req); if (!message || message.jsonrpc !== '2.0' || Array.isArray(message) || typeof message.method !== 'string') return json(res, { error: 'Invalid JSON-RPC request' }, 400);
        const result = await dispatchMcp(message, store, runner); if (!result) { res.writeHead(202); return res.end(); } return json(res, result);
      }
      if (parts[0] === 'api') {
        if (!secureEqual(req.headers.authorization, `Bearer ${store.sessionToken}`)) return json(res, { error: 'Unauthorized' }, 401);
        if (parts[1] === 'events' && req.method === 'GET') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.write('data: connected\n\n'); clients.add(res);
          const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 15000); req.on('close', () => { clearInterval(heartbeat); clients.delete(res); }); return;
        }
        if (parts[1] === 'state' && req.method === 'GET') return json(res, { projects: store.summary(), folders: store.data.folders, assets: store.data.assets, skills:skills.list(), jobs: store.data.jobs, settings: store.publicSettings(), doubao: doubao.snapshot(), chatgpt: chatgpt.snapshot() });
        if (['doubao','chatgpt'].includes(parts[1])) {
          const hub = parts[1] === 'chatgpt' ? chatgpt : doubao;
          if (parts[2] === 'enable' && parts.length === 3 && req.method === 'POST') {
            if (!hub.snapshot().generationReady) throw new Error('请在支持网页生成的新版桌面程序中启用');
            if (!hub.snapshot().activeId) throw new Error('请先添加并选择模型账号');
            const isChatGPT=parts[1]==='chatgpt';
            const patch = Object.fromEntries((isChatGPT?['text','image']:['text','image','video']).map(kind => [kind, { mode: parts[1]+'-web', model: isChatGPT?'ChatGPT 网页':'豆包网页', endpoint: isChatGPT?'https://chatgpt.com/':'https://www.doubao.com/chat/', enabled: true }]));
            return json(res, { settings: await store.saveSettings(patch), [parts[1]]: hub.snapshot() });
          }
          if (parts.length === 2 && req.method === 'GET') {const snap=hub.snapshot();if(parts[1]==='doubao')snap.accounts=snap.accounts.map(a=>({...a,videoBudget:budgetSummary(store,a.id)}));return json(res,snap);}
          if(parts[1]==='doubao'&&parts.length===4&&parts[3]==='video-budget'&&req.method==='PUT'){const d=await jsonBody(req);if(!hub.snapshot().accounts.some(a=>a.id===parts[2]))throw Error('账号不存在');if(!Number.isInteger(d.limit)||d.limit<0||d.limit>86400)throw Error('每日预算应为 0 到 86400 秒');await store.transaction(()=>{store.data.videoBudgetLimits||={};store.data.videoBudgetLimits[parts[2]]=d.limit;});const snap=hub.snapshot();snap.accounts=snap.accounts.map(a=>({...a,videoBudget:budgetSummary(store,a.id)}));return json(res,snap);}
          if (parts.length === 2 && req.method === 'POST') return json(res, await hub.add((await jsonBody(req)).name), 201);
          if (parts.length === 3 && req.method === 'PUT') return json(res, await hub.rename(parts[2], (await jsonBody(req)).name));
          if (parts.length === 3 && req.method === 'DELETE') return json(res, await hub.remove(parts[2]));
          if (parts.length === 4 && req.method === 'POST' && ['open', 'select', 'check','diagnostics'].includes(parts[3])) return json(res, await hub[parts[3]](parts[2]));
          return json(res, { error: '模型账号操作不存在' }, 404);
        }
        if(parts[1]==='action-workflow'&&req.method==='POST'){const d=await jsonBody(req);const made=await createActionWorkflow(store,skills,d);try{const jobs=await runner.run(made.projectId,made.nodeIds);return json(res,{...made,jobs},201);}catch(e){return json(res,{...made,runError:e.message},201);}}
        if(parts[1]==='assistant-config'&&parts[2]==='reuse-text'&&req.method==='POST'){const p=store.profile('text');if(p.mode!=='compatible')throw Error('当前文字模型不是兼容 API；请在助手中单独配置');return json(res,await store.saveSettings({assistant:{mode:'compatible',endpoint:p.endpoint,model:p.model,apiKey:p.apiKey,enabled:true}}));}
        if(parts[1]==='assistant'&&parts[2]){const projectId=parts[2];if(parts.length===3&&req.method==='GET')return json(res,assistant.snapshot(projectId));if(parts[3]==='send'&&req.method==='POST'){const body=await jsonBody(req);return json(res,await assistant.send(projectId,body.message,body.references),202);}if(parts[3]==='stop'&&req.method==='POST')return json(res,await assistant.interrupt(projectId));}
        if (parts[1] === 'folders') {
          if (parts.length === 2 && req.method === 'POST') return json(res, await store.createFolder((await jsonBody(req)).name), 201);
          if (parts.length === 3 && req.method === 'PUT') return json(res, await store.renameFolder(parts[2], (await jsonBody(req)).name));
          if (parts.length === 3 && req.method === 'DELETE') { await store.removeFolder(parts[2]); return json(res, { removed: true }); }
        }
        if (parts[1] === 'settings' && parts.length === 2 && req.method === 'PUT') return json(res, await store.saveSettings(await jsonBody(req)));
        if (parts[1] === 'settings' && parts[2] === 'test' && req.method === 'POST') {
          const d = await jsonBody(req);
          const kind = d.kind;
          if (!['text', 'image', 'video', 'audio', 'assistant'].includes(kind)) throw new Error('请选择有效的模型类型');
          const saved = store.settings[kind] || {};
          const mode = String(d.mode ?? saved.mode ?? '').trim();
          const endpoint = String(d.endpoint ?? saved.endpoint ?? '').trim();
          const model = String(d.model ?? saved.model ?? '').trim();
          const apiKey = d.apiKey !== undefined ? String(d.apiKey) : (saved.secret ? store.seal.decrypt(saved.secret) : '');
          if (['doubao-web', 'chatgpt-web'].includes(mode)) {
            const hub = mode === 'chatgpt-web' ? chatgpt : doubao;
            const snap = hub.snapshot();
            return json(res, { ok: !!snap.desktopAvailable && snap.accounts.length > 0, kind, mode, endpoint, message: snap.desktopAvailable ? (snap.accounts.length ? `已检测到 ${snap.accounts.length} 个网页账号` : '请先添加并登录网页账号') : '网页自动登录仅在 Electron 桌面版可用' });
          }
          let parsed;
          try { parsed = new URL(endpoint); } catch { throw new Error('请输入有效的 HTTP(S) 接口地址'); }
          if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error('请输入有效的 HTTP(S) 接口地址');
          const headers = { ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) };
          let probeUrl = parsed.href;
          if (mode === 'ollama') probeUrl = new URL('/api/tags', parsed.origin).href;
          else if (/\/v1\/(chat\/completions|images\/generations|audio\/speech)\/?$/i.test(parsed.pathname)) probeUrl = new URL(parsed.pathname.replace(/\/(chat\/completions|images\/generations|audio\/speech)\/?$/i, '/models'), parsed.origin).href;
          try {
            const probe = await fetch(probeUrl, { method: 'GET', headers, signal: AbortSignal.timeout(10000) });
            const reachable = probe.status >= 200 && probe.status < 500 && probe.status !== 401 && probe.status !== 403;
            const message = probe.ok ? `连接成功 (HTTP ${probe.status})` : (probe.status === 401 || probe.status === 403) ? `鉴权失败 (HTTP ${probe.status})，请检查 API Key` : probe.status === 404 || probe.status === 405 ? `服务可达 (HTTP ${probe.status})，请确认具体模型路径与模型名 ${model || '(未填)'}` : `服务返回 HTTP ${probe.status}`;
            return json(res, { ok: reachable, status: probe.status, kind, mode, endpoint, probeUrl, message });
          } catch (err) {
            return json(res, { ok: false, status: 0, kind, mode, endpoint, probeUrl, message: `无法连接到接口：${err.message || '网络超时或地址不可达'}` });
          }
        }
        if (parts[1] === 'mcp-config' && req.method === 'GET') return json(res, { url: `${origin}/mcp`, token: store.mcpToken, config: { mcpServers: { neocanvas: { url: `${origin}/mcp`, headers: { Authorization: `Bearer ${store.mcpToken}` } } } } });
        if(parts[1]==='assets'&&parts[2]==='library'&&req.method==='GET')return json(res,assetLibrary.list(url.searchParams.get('projectId'),url.searchParams.get('trash')==='1'));
        if(parts[1]==='assets'&&parts[2]==='organize'&&req.method==='POST'){const d=await jsonBody(req);return json(res,await assetLibrary.edit(d.ids,d.patch||{}));}
        if(parts[1]==='asset-collections'&&parts.length===3&&req.method==='DELETE')return json(res,await assetLibrary.removeCollection(parts[2]));
        if(parts[1]==='asset-collections'&&parts.length===2&&req.method==='POST')return json(res,await assetLibrary.collection((await jsonBody(req)).name),201);
        if (parts[1] === 'assets' && parts.length===2 && req.method === 'POST') {const declared=Number(req.headers['content-length']);if(Number.isFinite(declared)&&declared>512*1024*1024){req.resume();throw Object.assign(Error('单个素材不能超过 512 MB；请先压缩或分段'),{status:413});}return json(res, await assetLibrary.saveStream(req, url.searchParams.get('name') || 'image.png'), 201);} 
        if(parts[1]==='skills'){
          if(parts[2]==='import'&&req.method==='POST')return json(res,await skills.importBuffer(await body(req,20*1024*1024),url.searchParams.get('name')||'SKILL.md'),201);
          if(parts[2]==='import-files'&&req.method==='POST'){const d=await jsonBody(req,45*1024*1024);if(!Array.isArray(d.files)||d.files.length>500)throw Error('技能文件清单无效');const files={};for(const f of d.files){if(typeof f.path!=='string'||typeof f.base64!=='string')throw Error('技能文件无效');files[f.path]=Buffer.from(f.base64,'base64');}return json(res,await skills.importFiles(files),201);}
          if(parts.length===2&&req.method==='POST'){const d=await jsonBody(req);const source=`---\nname: ${JSON.stringify(d.name)}\ndescription: ${JSON.stringify(d.description)}\n---\n\n${d.body||''}`;return json(res,await skills.importBuffer(Buffer.from(source),'SKILL.md'),201);}
          if(parts.length===3&&req.method==='GET')return json(res,skills.detail(parts[2]));
          if(parts.length===3&&req.method==='PUT')return json(res,await skills.edit(parts[2],await jsonBody(req)));
        }
        if (parts[1] === 'projects') {
          if (parts.length === 2 && req.method === 'POST') { const data = await jsonBody(req); return json(res, await store.create(data.title, !!data.starter), 201); }
          if (parts[2] === 'import' && req.method === 'POST') {
            const imported = await jsonBody(req, 160 * 1024 * 1024), normalized = normalizeProjectImport(imported), p = normalized.project; validateGraph(p);
            const mapping = new Map(),assetIds=new Map();
            if (imported.assets) { if (!Array.isArray(imported.assets) || imported.assets.length > 2000) throw new Error('导入素材清单无效'); for (const a of imported.assets) { if (typeof a.base64 !== 'string' || typeof a.url !== 'string' || typeof a.name !== 'string') throw new Error('导入素材格式无效'); const saved = await saveAsset(Buffer.from(a.base64, 'base64'), a.name); mapping.set(a.url, saved); if(a.id)assetIds.set(a.id,saved.id); } }
            remapProjectMedia(p,mapping);
            if(p.editing){for(const item of [...p.editing.clips||[],...p.editing.overlays||[],...p.editing.audio||[]]){if(!assetIds.has(item.assetId))throw Error('导入文件缺少剪辑素材');item.assetId=assetIds.get(item.assetId);}if(p.editing.result?.assetId){if(!assetIds.has(p.editing.result.assetId))throw Error('导入文件缺少剪辑成片');p.editing.result.assetId=assetIds.get(p.editing.result.assetId);if(p.editing.result.url)p.editing.result.url=mapping.get(p.editing.result.url)?.url||p.editing.result.url;}}
            if(p.production)p.production=normalizeProduction(p.production,p);
            await skills.importProject(p,imported.skills);
            return json(res, { ...await store.importProject(p), importWarnings: normalized.warnings }, 201);
          }
          const projectId = parts[2];
          if(parts[3]==='studio'){
            const project=store.project(projectId);
            if(parts.length===4&&req.method==='GET')return json(res,{data:normalizeStudio(project.studio||{}),revision:project.studioRevision||0,overview:productionOverview(project,store.data.assets,store.data.jobs)});
            if(parts.length===4&&req.method==='PUT'){const d=await jsonBody(req);return json(res,await store.transaction(()=>{const p=store.project(projectId);if(d.expectedRevision!==(p.studioRevision||0))throw Error('制作工具已在其他窗口修改，请重新打开后再保存');p.studio=normalizeStudio(d.data);p.studioRevision=(p.studioRevision||0)+1;p.revision++;p.updatedAt=Date.now();return {data:p.studio,revision:p.studioRevision};}));}
            if(parts[4]==='jobs'&&parts.length===5&&req.method==='GET')return json(res,studioTools.list(projectId));
            if(parts[4]==='jobs'&&parts.length===5&&req.method==='POST')return json(res,await studioTools.submit(projectId,await jsonBody(req)),202);
            if(parts[4]==='jobs'&&parts[5]&&req.method==='POST'&&parts[6]==='cancel'){await studioTools.cancel(parts[5],projectId);return json(res,{cancelled:true});}
            if(parts[4]==='jobs'&&parts[5]&&req.method==='POST'&&parts[6]==='retry')return json(res,await studioTools.retry(parts[5],projectId),202);
            if(parts[4]==='fcp7'&&req.method==='GET')return json(res,exportFcp7(project,store));
            if(['entities','shots'].includes(parts[4])&&req.method==='POST'){const d=await jsonBody(req);return json(res,await store.transaction(()=>{const p=store.project(projectId);if(runner.batchProjects.has(projectId))throw Error('请等待画布任务结束后再修改制作计划');if(d.expectedRevision!==(p.productionRevision||0))throw Error('制作计划已变化，请刷新后重试');const old=structuredClone(p.production||{});let extra={};if(parts[4]==='entities'){extra=importEntityLibrary(normalizeProduction(old),d.library,p.nodes);p.production=normalizeProduction({...old,assets:extra.assets},p);delete extra.assets;}else p.production=normalizeProduction(editProductionShots(normalizeProduction(old),d.episodeId,d.shotId,d.action,d.options),p);p.productionHistory=[...(p.productionHistory||[]),{id:id(),createdAt:Date.now(),production:old}].slice(-20);p.productionRevision=(p.productionRevision||0)+1;p.revision++;p.updatedAt=Date.now();return {project:p,...extra};}));}
            return json(res,{error:'制作工具操作不存在'},404);
          }
          if(parts[3]==='editor'){
            const project=store.project(projectId);
            if(parts[4]==='metadata'&&parts[5]&&req.method==='GET')return json(res,await probeEditorAsset(store,parts[5]));
            if(parts[4]==='sound-effect'&&req.method==='POST'){const input=await jsonBody(req);return json(res,await makeEditorSoundEffect(input.kind,saveAsset),201);}
            if(parts[4]==='extract-audio'&&req.method==='POST'){const input=await jsonBody(req);return json(res,await extractEditorAudio(store,input.assetId,saveAsset),201);}
            if(parts[4]==='curve-speed'&&req.method==='POST'){if(editorBusy.has(projectId))throw Error('该剪辑正在处理');editorBusy.add(projectId);try{return json(res,await renderCurveSpeed(store,await jsonBody(req),saveAsset),201)}finally{editorBusy.delete(projectId)}}
            if(parts[4]==='voices'&&req.method==='GET')return json(res,await listVoices());
            if(parts[4]==='asr-status'&&req.method==='GET')return json(res,await asrStatus());
            if(parts[4]==='transcribe'&&req.method==='POST')return json(res,await transcribeEditorAsset(store,await jsonBody(req)));
            if(parts[4]==='voice'&&req.method==='POST'){const input=await jsonBody(req);return json(res,await synthesizeVoice(input.text,input.voice,input.rate,saveAsset),201);}
            if(parts.length===4&&req.method==='GET')return json(res,{...(project.editing||{clips:[],audio:[],subtitles:[],ratio:'16:9',revision:0}),busy:editorBusy.has(projectId)});
            if(parts.length===4&&req.method==='PUT'){const input=await jsonBody(req);return json(res,await store.transaction(()=>{const p=store.project(projectId);if((p.editing?.revision||0)!==input.revision)throw Error('剪辑内容已在其他窗口更改，请重新打开');const next=validateEditor(input,store);next.result=p.editing?.result||null;next.revision=(p.editing?.revision||0)+1;p.editing=next;return next;}));}
            if(parts[4]==='render'&&req.method==='POST'){if(editorBusy.has(projectId))throw Error('该剪辑正在导出');editorBusy.add(projectId);try{const input=structuredClone(project.editing||{}),asset=await renderEditor(input,store,saveAsset);await store.transaction(()=>{const p=store.project(projectId);if(p.editing)p.editing.result={assetId:asset.id,url:asset.url,revision:input.revision};});return json(res,asset,201);}finally{editorBusy.delete(projectId);}}
          }
          if(parts[3]==='production'){
            const check=()=>{if(runner.batchProjects.has(projectId))throw Error('请等待这张画布的生成任务结束，再同步制作计划');};
            if(parts[4]==='prepare-ai'&&req.method==='POST'){
              const data=await jsonBody(req);check();runner.profileFor({kind:'text',webProvider:data.provider||'doubao'});
              return json(res,await store.transaction(()=>{const p=store.project(projectId),built=prepareProductionAI(p,{provider:data.provider,accountId:data.accountId}),next=applyOperations(p,built.operations);store.data.projects[store.data.projects.findIndex(x=>x.id===projectId)]=next;return {project:next,nodeId:built.nodeId,sourceNodeId:built.sourceNodeId};}));
            }
            if(parts[4]==='history'&&req.method==='GET')return json(res,(store.project(projectId).productionHistory||[]).map(h=>({id:h.id,createdAt:h.createdAt,episodes:h.production?.episodes?.length||0})));
            if(parts[4]==='restore'&&req.method==='POST'){
              const data=await jsonBody(req);check();return json(res,await store.transaction(()=>{const p=store.project(projectId);if(data.expectedRevision!==undefined&&data.expectedRevision!==(p.productionRevision||0))throw Error('制作计划已变化，请重新打开后恢复');const h=(p.productionHistory||[]).find(h=>h.id===data.historyId);if(!h)throw Error('制作历史不存在');const old=structuredClone(p.production||{});p.production=normalizeProduction(h.production,p);p.productionHistory=[...(p.productionHistory||[]),{id:id(),createdAt:Date.now(),production:old}].slice(-20);p.productionRevision=(p.productionRevision||0)+1;p.revision++;p.updatedAt=Date.now();return p;}));
            }
            if(parts[4]==='audit'&&req.method==='GET')return json(res,productionAudit(store.project(projectId)));
            if(parts.length===4&&req.method==='GET')return json(res,{production:normalizeProduction(store.project(projectId).production||{}),revision:store.project(projectId).productionRevision||0});
            if((parts.length===4&&req.method==='PUT')||(['draft','materialize','apply-ai'].includes(parts[4])&&req.method==='POST')){
              const data=await jsonBody(req);check();
              const result=await store.transaction(()=>{
                const original=store.project(projectId);
                if(data.expectedRevision!==undefined&&data.expectedRevision!==(original.productionRevision||0))throw Error('制作计划已在其他窗口修改，请保留当前文本后重新打开工作台');
                let p=original,extra={};const old=structuredClone(p.production||{});
                if(parts[4]==='materialize'){
                  const built=materializeProduction(p,data.episodeId,data.shotIds);p=applyOperations(p,built.operations);p.production=built.production;extra={createdNodeIds:built.createdNodeIds,updatedNodeIds:built.updatedNodeIds,warnings:built.warnings};
                }else if(parts[4]==='draft'){
                  const current=normalizeProduction(p.production||{}),draft=draftProduction(data.sourceText??current.sourceText,{style:current.style,title:'第 '+(current.episodes.length+1)+' 集'});
                  p.production=normalizeProduction({...current,sourceText:draft.sourceText,draftMethod:'rules',draftWarnings:draft.draftWarnings,episodes:[...current.episodes,...draft.episodes]},p);
                }else if(parts[4]==='apply-ai'){
                  const source=p.nodes.find(n=>n.id===data.nodeId);if(source?.data.productionAIImported)throw Error('此 AI 分镜已经导入，请编辑现有分镜');const imported=applyProductionAI(p,data.nodeId);p.production=normalizeProduction({...imported.production,draftWarnings:imported.warnings},p);source.data.productionAIImported=true;extra={warnings:imported.warnings};
                }else p.production=normalizeProduction(data.production,p);
                p.productionHistory=[...(p.productionHistory||[]),{id:id(),createdAt:Date.now(),production:old}].slice(-20);
                p.productionRevision=(p.productionRevision||0)+1;p.revision++;p.updatedAt=Date.now();
                store.data.projects[store.data.projects.findIndex(x=>x.id===projectId)]=p;
                return parts[4]==='materialize'?{project:p,...extra}:p;
              });return json(res,result);
            }
          }
          if(parts[3]==='web-sessions'&&parts[4]==='reset'&&req.method==='POST'){if(runner.batchProjects.has(projectId))throw Error('请等待画布任务结束后再开始新会话');return json(res,await store.transaction(()=>{const p=store.project(projectId);p.webSessions={};p.revision++;p.updatedAt=Date.now();return p;}));}
          if (parts[3] === 'clone' && req.method === 'POST') return json(res, await store.cloneProject(projectId), 201);
          if (parts[3] === 'move' && req.method === 'POST') return json(res, await store.moveProject(projectId, (await jsonBody(req)).folderId));
          if (parts[3] === 'nodes' && parts[5] === 'history' && req.method === 'GET') return json(res, store.history(projectId, parts[4]));
          if(parts[3]==='nodes'&&parts[5]==='prompt-preview'&&req.method==='GET'){const p=store.project(projectId),n=p.nodes.find(n=>n.id===parts[4]);if(!n)throw Error('节点不存在');return json(res,await skills.preview(p,n));}
          if (parts[3] === 'nodes' && parts[5] === 'web-preview' && req.method === 'POST') return json(res,await runner.previewWebVideo(projectId,parts[4]));
          if (parts[3] === 'nodes' && parts[5] === 'restore' && req.method === 'POST') { if (runner.batchProjects.has(projectId)) throw new Error('请先停止工作流，再恢复历史结果'); return json(res, await store.restoreResult(projectId, parts[4], (await jsonBody(req)).jobId)); }
          if (parts.length === 3 && req.method === 'GET') return json(res, store.project(projectId));
          if (parts.length === 3 && req.method === 'DELETE') { if (runner.batchProjects.has(projectId)) throw new Error('请先停止这张画布的任务'); await store.transaction(() => { store.project(projectId); store.data.projects = store.data.projects.filter(p => p.id !== projectId); }); return json(res, { deleted: true }); }
          if (parts[3] === 'ops' && req.method === 'POST') {
            const { operations } = await jsonBody(req); if (runner.batchProjects.has(projectId) && operations?.some(op => ['remove-nodes', 'restore-graph'].includes(op.type))) throw new Error('请先停止任务，再删除节点或撤销画布'); return json(res, await store.ops(projectId, operations));
          }
          if (parts[3] === 'run' && req.method === 'POST') { const { nodeIds } = await jsonBody(req); if (nodeIds !== undefined && (!Array.isArray(nodeIds) || nodeIds.some(x => typeof x !== 'string'))) throw new Error('节点清单无效'); return json(res, await runner.run(projectId, nodeIds), 202); }
          if (parts[3] === 'export' && req.method === 'GET') {
            const p = store.project(projectId), references = projectMediaUrls(p);if(p.editing){for(const item of [...p.editing.clips||[],...p.editing.overlays||[],...p.editing.audio||[],...p.editing.result?[p.editing.result]:[]]){const asset=store.data.assets.find(a=>a.id===item.assetId);if(!asset)throw Error('剪辑素材不存在，无法导出项目');references.add(asset.url);}}
            const assets = []; let total = 0;
            for (const a of store.data.assets.filter(a => references.has(a.url))) { total += a.bytes; if (total > 100 * 1024 * 1024) throw new Error('项目内素材超过 100 MB，请拆分画布后导出'); assets.push({ ...a, base64: (await fs.readFile(path.join(dataDir, 'assets', path.basename(a.url)))).toString('base64') }); }
            return json(res, { format: 'neocanvas', version: 1, project: p, assets,skills:await skills.export(p) });
          }
        }
        if(parts[1]==='projects'&&parts[2]&&parts[3]==='queue-pause'&&req.method==='POST'){store.project(parts[2]);runner.pauseProject(parts[2]);return json(res,{paused:true});}
        if(parts[1]==='projects'&&parts[2]&&parts[3]==='queue-resume'&&req.method==='POST'){store.project(parts[2]);runner.resumeProject(parts[2]);return json(res,{paused:false});}
        if(parts[1]==='projects'&&parts[2]&&parts[3]==='queue-status'&&req.method==='GET'){store.project(parts[2]);return json(res,{paused:runner.pausedProjects.has(parts[2])});}
        if (parts[1] === 'jobs' && parts[3] === 'cancel' && req.method === 'POST') { runner.cancel(parts[2]); return json(res, { cancelled: true }); }
        if(parts[1]==='jobs'&&parts[3]==='web-diagnostics'&&req.method==='POST'){const j=store.data.jobs.find(j=>j.id===parts[2]);if(!j||j.provider!=='doubao-web'||!j.webProgress?.conversationUrl)throw Error('没有可核对的豆包原会话');if(runner.active.has(j.id))throw Error('请等待当前任务结束');return json(res,await doubao.diagnostics(j.accountId,{conversationUrl:j.webProgress.conversationUrl}));}
        if(parts[1]==='jobs'&&parts[3]==='web-resolve'&&req.method==='POST')return json(res,await runner.resolveWebReview(parts[2],await jsonBody(req)));
        if (parts[1] === 'jobs' && parts[3] === 'web-recover' && req.method === 'POST') return json(res, await runner.recoverWeb(parts[2], (await jsonBody(req)).url));
        return json(res, { error: '接口不存在' }, 404);
      }
      if (parts[0] === 'media') {
        const a = store.data.assets.find(a => a.url === url.pathname); if (!a) return json(res, { error: '素材不存在' }, 404);
        const file = path.join(dataDir, 'assets', path.basename(a.url)); const stat = await fs.stat(file); res.setHeader('Content-Type', a.mime); res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox"); res.setHeader('Accept-Ranges', 'bytes');
        if (req.headers.range) { const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range); if (!m) { res.writeHead(416); return res.end(); } const start = Number(m[1]), end = m[2] ? Math.min(Number(m[2]), stat.size - 1) : stat.size - 1; if (start > end || start >= stat.size) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); } res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 }); createReadStream(file, { start, end }).pipe(res); return; }
        res.writeHead(200, { 'Content-Length': stat.size }); createReadStream(file).pipe(res); return;
      }
      if (req.method !== 'GET') return json(res, { error: 'Method not allowed' }, 405);
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; media-src 'self' blob: https: http:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'");
      const root = path.join(appRoot, 'dist'); let file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
      if (!file.startsWith(root + path.sep) && file !== root) throw new Error('无效路径');
      try { if (!(await fs.stat(file)).isFile()) file = path.join(root, 'index.html'); } catch { file = path.join(root, 'index.html'); }
      const buffer = await fs.readFile(file); const ext = path.extname(file); res.writeHead(200, { 'Content-Type': ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' })[ext] || 'application/octet-stream' }); res.end(buffer);
    } catch (e) { if (!res.headersSent) json(res, { error: e.message || '操作失败' }, e.status || 400); else res.end(); }
  });
  const doubao = await createDoubaoAccounts({ root: path.join(dataDir, 'doubao'), driver: doubaoDriver, port: doubaoPort, onChange: () => store.emit() });
  const chatgpt = await createDoubaoAccounts({ root: path.join(dataDir, 'chatgpt'), driver: chatgptDriver, port: chatgptPort, provider:'chatgpt', onChange: () => store.emit() });
  runner.doubao = doubao; runner.chatgpt = chatgpt;runner.skills=skills;
  runner.resolveWebInput = async input => {
    if (!input.url?.startsWith('/media/')) {
      if (input.url?.startsWith('data:')) return { ...input, data: input.url };
      if (input.url) throw new Error('豆包参考素材请先下载并导入本地素材库，再连接节点');
      return input;
    }
    const asset = store.data.assets.find(a => a.url === input.url); if (!asset) throw new Error('参考素材不存在');
    const bytes = await fs.readFile(path.join(dataDir, 'assets', path.basename(asset.url)));
    return { ...input, data: `data:${asset.mime};base64,${bytes.toString('base64')}`, mime: asset.mime };
  };
  try { await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); }); }
  catch (e) { await Promise.all([doubao.close(),chatgpt.close()]); throw e; }
  origin = `http://127.0.0.1:${server.address().port}`; runner.origin = origin;
  return { server, store, runner, origin, doubao, chatgpt,assetLibrary,skills,assistant,editorBusy, close: async () => { await assistant.close(); for (const c of runner.active.values()) c.abort(); for (const res of clients) res.end(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await Promise.all([doubao.close(),chatgpt.close()]); await assetLibrary.tail;await skills.tail;await store.tail; } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const app = await createApp({ dev: process.env.NODE_ENV === 'development' }); console.log(`NeoCanvas ready: ${app.origin}`);
  process.on('SIGINT', () => app.close().then(() => process.exit(0))); process.on('SIGTERM', () => app.close().then(() => process.exit(0)));
}
