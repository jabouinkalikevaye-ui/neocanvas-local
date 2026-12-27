import { id, topological, upstreamInputs } from './domain.mjs';
import { createHash } from 'node:crypto';
import {webPlan,processResult,prepareAudioReferences} from './media-tools.mjs';
import {repairVideoCorner} from './video-corner-repair.mjs';
import {reserveVideoBudget,settleVideoBudget,rebaseVideoBudget,budgetDay} from './video-budget.mjs';
import {compilePromptReferences,validatePromptBindings} from './prompt-references.mjs';
import {applySkillSnapshot,composeCanvasPrompt} from './skills.mjs';
import {applyImageStyle,imageStyleById} from '../shared/image-styles.mjs';
import {recordWebOutcome,pendingWebReview,hasWebSendEvidence,webReviewMessage} from '../shared/web-reliability.mjs';
const webMode=mode=>['doubao-web','chatgpt-web'].includes(mode);
const generationKinds = ['text', 'image', 'video', 'audio'];
const snapshotKeys = ['aspectRatio', 'duration', 'quality', 'voice', 'speed', 'systemPrompt', 'temperature', 'maxTokens', 'videoMode', 'resolution', 'generateAudio', 'outputFormat', 'bitrateMode', 'webModel', 'imageStyle', 'repairWatermark','parallelSession'];
const delay = (ms, signal) => new Promise((resolve, reject) => { const done = () => { signal.removeEventListener('abort', abort); resolve(); }; const t = setTimeout(done, ms); const abort = () => { clearTimeout(t); signal.removeEventListener('abort', abort); reject(new Error('任务已取消')); }; if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); });
async function boundedBuffer(response, maxBytes = 50 * 1024 * 1024) {
  const chunks = []; let size = 0;
  for await (const value of response.body) { size += value.length; if (size > maxBytes) throw new Error('接口响应超过大小限制'); chunks.push(Buffer.from(value)); }
  return Buffer.concat(chunks);
}
export async function readJSON(response) {
  if (!response.ok) throw new Error(`模型接口返回 ${response.status}，请检查地址、模型、密钥或额度`);
  const text = (await boundedBuffer(response)).toString('utf8');
  let data; try { data = JSON.parse(text); } catch { throw new Error('接口未返回 JSON，请检查完整接口地址'); }
  if (data.error) throw new Error('模型服务拒绝了请求，请检查接口配置与请求参数'); return data;
}
function numberOption(value, name, min, max) {
  if (value === '' || value === undefined || value === null) return undefined;
  const n = Number(value); if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name}应在 ${min} 到 ${max} 之间`); return n;
}
function nodeModel(profile, data) { if (webMode(profile.mode)) return profile.mode==='chatgpt-web'?'ChatGPT 网页':'豆包网页'; return typeof data.model === 'string' && data.model.trim() ? data.model.trim().slice(0, 200) : profile.model; }
function safeParameters(data) { return Object.fromEntries(snapshotKeys.filter(key => ['string', 'number', 'boolean'].includes(typeof data[key])).map(key => [key, data[key]])); }
export function expandInputs(inputs) {
  const expanded = [], seenRefs = new Set(), seenText = new Set();
  for (const [index, input] of inputs.entries()) {
    const sourceId = input.id ?? input.sourceNodeId ?? `input-${index}`;
    const text = !seenText.has(sourceId) && typeof input.text === 'string' ? input.text : '';
    const { refs, urls, imageUrls, videoUrls, audioUrls, ...source } = input;
    const media = Array.isArray(refs) && refs.length ? refs : input.url ? [{ url: input.url, kind: input.kind, mime: input.mime }] : [];
    let emitted = false;
    for (const reference of media) {
      if (typeof reference?.url !== 'string' || !reference.url) continue;
      const mime = reference.mime || input.mime || '';
      const declaredKind = reference.kind || input.kind;
      const kind = declaredKind === 'media' ? mime.split('/')[0] || 'media' : declaredKind;
      const key = `${kind}:${reference.url}`;
      if (seenRefs.has(key)) continue;
      seenRefs.add(key);
      expanded.push({ ...source, sourceKind: input.kind, id: input.id, title: input.title, kind, mime, url: reference.url, text: emitted ? '' : text, ...(reference.sourceHandle !== undefined ? { sourceHandle: reference.sourceHandle } : {}), ...(reference.targetHandle !== undefined ? { targetHandle: reference.targetHandle } : {}) });
      emitted = true;
    }
    if (!emitted && text) expanded.push({ ...source, sourceKind: input.kind, kind: 'text', url: '', text });
    if (text) seenText.add(sourceId);
  }
  return expanded;
}
export async function generate(profile, data, inputs, signal, assetBase) {
  profile = { ...profile, model: nodeModel(profile, data) };
  const context = inputs.filter(x => x.text).map(x => `【${x.title}】\n${x.text}`).join('\n\n');
  const prompt = [context, data.prompt].filter(Boolean).join('\n\n');
  if (!prompt.trim()) throw new Error('请输入提示词，或连接有文本内容的上游节点');
  const headers = { 'Content-Type': 'application/json', ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}) };
  const post = body => fetch(profile.endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal }).then(readJSON);
  const inputUrl = x => x.url.startsWith('/') ? `${assetBase}${x.url}` : x.url;
  const imageInputs = inputs.filter(x => x.url && (x.kind === 'image' || (x.kind === 'media' && (x.mime || '').startsWith('image/'))));
  const referenceImages = imageInputs.map(x => ({ type: 'image_url', image_url: { url: inputUrl(x) } }));
  if (data.kind === 'audio') {
    if(inputs.some(x=>x.url))throw new Error('当前语音模型不支持媒体参考，请更换支持参考素材的生成服务');
    const speed = numberOption(data.speed ?? 1, '语速', 0.25, 4);
    const voice = String(data.voice || profile.voice || 'alloy').trim().slice(0, 100);
    const response = await fetch(profile.endpoint, { method: 'POST', headers, body: JSON.stringify({ input: prompt, model: profile.model, voice, speed, response_format: 'mp3' }), signal });
    if (!response.ok) throw new Error(`语音接口返回 ${response.status}，请检查地址、模型、音色或密钥`);
    const mime = (response.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    if (!['audio/mpeg', 'audio/mp3', 'application/octet-stream'].includes(mime)) throw new Error('语音接口应返回 MP3 二进制音频，请检查接口是否支持 response_format:mp3');
    const bytes = await boundedBuffer(response); if (!bytes.length) throw new Error('语音接口返回了空音频');
    return { bytes, mime: 'audio/mpeg', extension: 'mp3', model: profile.model, voice, speed };
  }
  if (data.kind === 'text') {
    if(inputs.some(x=>x.url&&!imageInputs.includes(x)))throw new Error('当前文字模型仅支持图片参考，视频或音频请使用支持多媒体参考的模型');
    const temperature = numberOption(data.temperature, '温度', 0, 2), maxTokens = numberOption(data.maxTokens, '最大输出长度', 1, 65536);
    const systemPrompt = typeof data.systemPrompt === 'string' ? data.systemPrompt.trim() : '';
    const localImages = referenceImages.map(x => x.image_url.url).filter(url => url.startsWith('data:image/')).map(url => url.split(',')[1]);
    if (profile.mode === 'ollama' && referenceImages.length !== localImages.length) throw new Error('本地 Ollama 图像理解需要先将图片导入素材库');
    const options = { ...(temperature !== undefined ? { temperature } : {}), ...(maxTokens !== undefined ? { num_predict: Math.round(maxTokens) } : {}) };
    const r = profile.mode === 'ollama' ? await post({ model: profile.model, prompt, stream: false, ...(systemPrompt ? { system: systemPrompt } : {}), ...(Object.keys(options).length ? { options } : {}), ...(localImages.length ? { images: localImages } : {}) }) : await post({ model: profile.model, messages: [...(systemPrompt ? [{ role: 'system', content: systemPrompt }] : []), { role: 'user', content: referenceImages.length ? [{ type: 'text', text: prompt }, ...referenceImages] : prompt }], stream: false, ...(temperature !== undefined ? { temperature } : {}), ...(maxTokens !== undefined ? { max_tokens: Math.round(maxTokens) } : {}) });
    const text = profile.mode === 'ollama' ? r.response : r.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('接口没有返回文本，请检查模型是否兼容'); return { text, model: profile.model };
  }
  if (data.kind === 'image') {
    if(inputs.some(x=>x.url&&!imageInputs.includes(x)))throw new Error('当前图片接口不支持视频或音频参考');
    const sizes = { '1:1': '1024x1024', '16:9': '1536x1024', '9:16': '1024x1536' };
    const quality = typeof data.quality === 'string' ? data.quality.trim() : '';
    let r;
    if (referenceImages.length) {
      if (!/\/images\/edits\/?$/i.test(new URL(profile.endpoint).pathname)) {
        throw new Error('当前图像接口为文生图地址；如需参考图生图/编辑，请将接口地址配置为兼容的 /v1/images/edits');
      }
      const form = new FormData();
      form.append('model', profile.model);
      form.append('prompt', prompt);
      form.append('n', '1');
      form.append('size', sizes[data.aspectRatio] || '1024x1024');
      if (quality) form.append('quality', quality);
      for (const [idx, ref] of referenceImages.entries()) {
        const refUrl = ref.image_url.url;
        const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(refUrl);
        if (!m) throw new Error('参考图编辑接口需要本地素材库中的图片节点');
        const ext = m[1] === 'image/jpeg' ? 'jpg' : (m[1].split('/')[1] || 'png');
        const blob = new Blob([Buffer.from(m[2], 'base64')], { type: m[1] });
        form.append(referenceImages.length > 1 ? 'image[]' : 'image', blob, `ref-${idx + 1}.${ext}`);
      }
      const editHeaders = { ...(profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {}) };
      r = await fetch(profile.endpoint, { method: 'POST', headers: editHeaders, body: form, signal }).then(readJSON);
    } else {
      r = await post({ model: profile.model, prompt, n: 1, size: sizes[data.aspectRatio] || '1024x1024', ...(quality ? { quality } : {}) });
    }
    const result = r.data?.[0]; if (result?.b64_json) return { base64: result.b64_json, mime: 'image/png', extension: 'png', model: profile.model };
    if (typeof result?.url === 'string' && /^https?:\/\//.test(result.url)) return { url: result.url, model: profile.model };
    throw new Error('接口没有返回图片 URL 或 b64_json');
  }
  if (data.kind !== 'video') throw new Error('不支持的生成节点类型');
  const imageUrls = referenceImages.map(x => x.image_url.url);
  if (profile.mode === 'volcengine') {
    const content = [{ type: 'text', text: prompt }, ...imageUrls.map(url => ({ type: 'image_url', image_url: { url } }))];
    let r = await post({ model: profile.model, content, ratio: data.aspectRatio || '16:9', duration: Number(data.duration) || 5, ...(data.resolution ? { resolution: String(data.resolution) } : {}) });
    const taskId = r.id || r.task_id || r.data?.id;
    const pollTemplate = profile.pollEndpoint || `${profile.endpoint.replace(/\/$/, '')}/{id}`;
    const extractVolcVideo = x => x.content?.video_url || x.output?.video_url || x.video_url || x.data?.video_url;
    for (let count = 0; !extractVolcVideo(r) && count < 180; count++) {
      const st = String(r.status || r.data?.status || '').toLowerCase();
      if (['failed', 'error', 'cancelled', 'expired'].includes(st)) throw new Error('火山方舟视频任务失败：' + (r.error?.message || st));
      if (!taskId) throw new Error('火山方舟未返回任务 ID');
      await delay(3000, signal);
      r = await fetch(pollTemplate.replace('{id}', encodeURIComponent(taskId)), { headers, signal }).then(readJSON);
    }
    const url = extractVolcVideo(r);
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('火山方舟视频任务超时或未返回有效 URL');
    return { url, remoteTaskId: taskId, model: profile.model };
  }
  if (profile.mode === 'kling') {
    const payload = { model_name: profile.model, prompt, aspect_ratio: data.aspectRatio || '16:9', duration: String(Number(data.duration) || 5), ...(imageUrls[0] ? { image: imageUrls[0] } : {}), ...(imageUrls[1] ? { image_tail: imageUrls[1] } : {}) };
    let r = await post(payload);
    const taskId = r.data?.task_id || r.task_id || r.id;
    const pollTemplate = profile.pollEndpoint || `${profile.endpoint.replace(/\/$/, '')}/{id}`;
    const extractKlingVideo = x => x.data?.task_result?.videos?.[0]?.url || x.video_url || x.data?.video_url;
    for (let count = 0; !extractKlingVideo(r) && count < 180; count++) {
      const st = String(r.data?.task_status || r.status || '').toLowerCase();
      if (['failed', 'error', 'cancelled'].includes(st)) throw new Error('可灵视频任务失败：' + (r.data?.task_status_msg || st));
      if (!taskId) throw new Error('可灵未返回任务 ID');
      await delay(3000, signal);
      r = await fetch(pollTemplate.replace('{id}', encodeURIComponent(taskId)), { headers, signal }).then(readJSON);
    }
    const url = extractKlingVideo(r);
    if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('可灵视频任务超时或未返回有效 URL');
    return { url, remoteTaskId: taskId, model: profile.model };
  }
  if (referenceImages.some(x => x.image_url.url.includes('/media/'))) throw new Error('视频服务无法读取本地参考文件，请先使用供应商可访问的图片地址');
  const mode = data.videoMode || '';
  if (mode && !['text', 'firstLastFrame', 'reference', 'universal'].includes(mode)) throw new Error('视频生成模式无效');
  if (mode && profile.mode !== 'generic') throw new Error('多模式视频参数仅适用于本应用约定的 generic 网关');
  if (['firstLastFrame', 'reference'].includes(mode) && !imageUrls.length) throw new Error('当前视频模式需要连接参考图片节点');
  const videoUrls = inputs.filter(x => x.url && (x.kind === 'video' || (x.mime || '').startsWith('video/'))).map(inputUrl);
  const audioUrls = inputs.filter(x => x.url && (x.kind === 'audio' || (x.mime || '').startsWith('audio/'))).map(inputUrl);
  if (mode === 'universal' && [...videoUrls, ...audioUrls].some(url => url.includes('/media/'))) throw new Error('全能参考中的本地视频或音频需先接入供应商上传适配');
  const modeFields = mode === 'firstLastFrame' ? { first_frame_image_url: imageUrls[0], ...(imageUrls[1] ? { last_frame_image_url: imageUrls[1] } : {}) } : mode === 'reference' ? { reference_images: imageUrls } : mode === 'universal' ? { references: { images: imageUrls, videos: videoUrls, audios: audioUrls } } : !mode && imageUrls.length ? { image_url: imageUrls[0] } : {};
  const extras = profile.mode === 'generic' ? { ...(mode ? { mode } : {}), ...(data.resolution ? { resolution: String(data.resolution) } : {}), ...(typeof data.generateAudio === 'boolean' ? { generate_audio: data.generateAudio } : {}), ...(data.outputFormat ? { output_format: String(data.outputFormat) } : {}), ...(data.bitrateMode ? { bitrate_mode: String(data.bitrateMode) } : {}) } : {};
  let r = await post({ model: profile.model, prompt, duration: Number(data.duration) || 5, aspect_ratio: data.aspectRatio || '16:9', ...modeFields, ...extras });
  const media = x => x.video_url || x.url || x.data?.video_url || x.output?.video_url;
  const task = r.task_id || r.id || r.data?.task_id;
  for (let count = 0; !media(r) && count < 180; count++) {
    if (['failed', 'error', 'cancelled'].includes(r.status || r.data?.status)) throw new Error('视频供应商返回任务失败');
    if (!task || !profile.pollEndpoint?.includes('{id}')) throw new Error('视频任务已提交，但缺少轮询地址。请配置带 {id} 的查询地址后在供应商处查询本次任务');
    await delay(3000, signal); r = await fetch(profile.pollEndpoint.replace('{id}', encodeURIComponent(task)), { headers, signal }).then(readJSON);
  }
  const url = media(r); if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('视频任务超时或未返回有效 URL，可在供应商处查看任务');
  return { url, remoteTaskId: task, model: profile.model };
}
export class Runner {
  constructor(store, saveAsset, origin = '', resolveInput = async x => x) { this.store = store; this.saveAsset = saveAsset; this.origin = origin; this.resolveInput = resolveInput; this.webTimeoutMs={text:180000,image:600000,video:600000};this.pausedProjects=new Map();this.active = new Map(); this.batchProjects = new Set();this.batchCounts=new Map();this.claims=new Map();this.lanes=new Map();this.slotCount=0;this.slotQueue=[]; }
  profileFor(data, frozenMode) {
    const mode=frozenMode||(['doubao','chatgpt'].includes(data.webProvider)?data.webProvider+'-web':null);
    if(mode&&webMode(mode)){if(mode==='chatgpt-web'&&!['text','image'].includes(data.kind))throw new Error('ChatGPT 网页连接目前支持文字和生图，视频请选择豆包');return {...this.store.settings[data.kind],mode,enabled:true,model:mode==='chatgpt-web'?'ChatGPT 网页':'豆包网页'};}
    return this.store.profile(data.kind);
  }
  connection(mode){return mode==='chatgpt-web'?this.chatgpt:this.doubao;}
  release(job){this.connection(job.provider)?.releaseTask(job.id);}
  async saveResult(job, result, signal) {
    // Preserve the source before any trimming or local interpolation. This is
    // deliberately opt-in and limited to a single Doubao video output.
    const repair=job.kind==='video'&&job.provider==='doubao-web'&&job.parameters?.repairWatermark===true&&!result.items&&(result.bytes||result.base64);
    let originalAsset;
    if(repair){originalAsset=await this.saveAsset(result.bytes||Buffer.from(result.base64,'base64'),`${job.title} · 原始生成.mp4`,result.mime,{origin:'generated-original',projectId:job.projectId,nodeId:job.nodeId,jobId:job.id,aiGenerated:true});}
    if(webMode(job.provider)&&!result.items)result=await processResult(job,result,signal);
    if(repair){
      try{result=await repairVideoCorner(result,{signal});}
      catch(e){if(signal?.aborted)throw e;result={...result,cornerRepaired:false,repairWarning:'局部处理未完成，已保留原始生成视频：'+String(e.message||'处理失败').slice(0,160)};}
      result={...result,originalUrl:originalAsset.url,originalAssetId:originalAsset.id,aiGenerated:true};
    }
    if (result.items) {
      if (!Array.isArray(result.items) || !result.items.length || result.items.length > 16) throw new Error('生成结果数量无效');
      const seen = new Set(), saved = [];
      for (const original of result.items) {
        const item=webMode(job.provider)?await processResult(job,original,signal):original;
        const bytes = item.bytes || Buffer.from(item.base64 || '', 'base64'), digest = createHash('sha256').update(bytes).digest('hex');
        if (seen.has(digest)) continue; seen.add(digest);
        const asset = await this.saveAsset(bytes, `${job.title}.${item.extension || 'png'}`, item.mime,{origin:'generated',projectId:job.projectId,nodeId:job.nodeId,jobId:job.id}); saved.push({ url: asset.url, assetId: asset.id, mime: asset.mime,...item.width?{width:item.width,height:item.height,parameters:job.parameters}:{} });
      }
      const { items, ...metadata } = result; return { ...metadata, ...saved[0], urls: saved.map(x=>x.url), items: saved };
    }
    if (result.base64 || result.bytes) {
      const a = await this.saveAsset(result.bytes || Buffer.from(result.base64, 'base64'), `${job.title}${result.cornerRepaired?' · 右下角局部处理':''}.${result.extension || 'png'}`, result.mime,{origin:'generated',projectId:job.projectId,nodeId:job.nodeId,jobId:job.id,...result.cornerRepaired?{aiGenerated:true,processingLabel:'右下角局部处理',originalAssetId:originalAsset.id}:{}}); const { bytes, base64, extension, ...metadata } = result; return { ...metadata, url: a.url, assetId: a.id };
    }
    return result;
  }
  async previewWebVideo(projectId,nodeId) {
    if(this.batchProjects.has(projectId))throw new Error('请等待当前画布任务结束');
    const p=this.store.project(projectId),n=p.nodes.find(n=>n.id===nodeId);
    if(n?.data.kind!=='video'||this.store.profile('video').mode!=='doubao-web')throw new Error('请选择使用豆包网页的视频节点');
    const taskId='preview-'+id(),accountId=this.doubao.reserveTask(taskId);
    try {
      const compiled=compilePromptReferences(p,n,upstreamInputs(p,n.id)),expanded=expandInputs(compiled.inputs);const refs=await Promise.all(expanded.filter(x=>x.url).map(x=>this.resolveWebInput(x)));const prepared=await prepareAudioReferences(refs,AbortSignal.timeout(120000));const references=prepared.references;
      const snapshot=this.skills?await this.skills.snapshot(p,n):null,prompt=composeCanvasPrompt(compiled,n.data,snapshot,prepared.note);
      await this.doubao.generate(taskId,{...safeParameters(n.data),...webPlan({...n.data,kind:'video'}),kind:'video',prompt,references,prepareOnly:true},{signal:AbortSignal.timeout(150000)});
      return {preparedOnly:true,accountId};
    } finally {this.doubao.releaseTask(taskId);}
  }
  async run(projectId, nodeIds) {
    if(this.batchProjects.has(projectId)&&!this.batchCounts.has(projectId))throw new Error('这张画布正在取回原任务，请等待完成');
    if (!this.batchProjects.has(projectId) && this.batchProjects.size >= 4) throw new Error('已有 4 张画布在运行，请等待其中一张结束');
    const p = this.store.project(projectId); const requested = nodeIds || p.nodes.filter(n => generationKinds.includes(n.data.kind)).map(n => n.id);
    const ids = topological(p, requested); if (!ids.length) throw new Error('没有可运行的生成节点');
    const generated = ids.map(key => p.nodes.find(n => n.id === key)).filter(n => generationKinds.includes(n.data.kind)&&!n.data.referenceOnly);
    if (!generated.length) throw new Error('请选择文本、图像、视频或音频生成节点');
    if (generated.length > 100) throw new Error('单次最多运行 100 个生成节点，请分批选择节点');
    if(generated.some(n=>this.claims.has(projectId+':'+n.id)))throw new Error('所选节点已有工作流任务，请等待完成');
    const selected=new Set(generated.map(n=>n.id));
    const ancestors=key=>{const pending=p.edges.filter(e=>e.target===key).map(e=>e.source),seen=new Set();while(pending.length){const x=pending.pop();if(seen.has(x))continue;seen.add(x);pending.push(...p.edges.filter(e=>e.target===x).map(e=>e.source));}return seen;};
    for(const n of generated)if([...ancestors(n.id)].some(x=>!selected.has(x)&&this.claims.has(projectId+':'+x)))throw new Error('上游节点仍在生成，请等待完成后再运行');
    const unresolved = this.store.data.jobs.find(j => j.projectId === projectId && generated.some(n => n.id === j.nodeId) && pendingWebReview(j));
    if (unresolved) throw new Error(`“${unresolved.title || '该节点'}”的上次官网任务尚待核对，请在生成历史取回原结果，或明确放弃跟踪后再运行`);
    for (const n of generated) { this.profileFor(n.data);validatePromptBindings(p,n);if(n.data.kind==='image'&&n.data.imageStyle&&!imageStyleById(n.data.imageStyle))throw Error('所选图片风格不存在，请重新选择'); }
    const jobs = generated.map(n => { const profile = this.profileFor(n.data); return { id: id(), projectId, nodeId: n.id, dependencies:[...ancestors(n.id)].filter(x=>selected.has(x)), title: n.data.title, kind: n.data.kind, provider: profile.mode, prompt: String(n.data.prompt || ''), promptMentions:structuredClone(n.data.promptMentions||[]), model: nodeModel(profile, n.data), parameters: safeParameters(n.data), ...(n.data.productionSignature ? { productionSignature: n.data.productionSignature } : {}), status: 'queued', createdAt: Date.now() }; });
    for(const job of jobs)this.claims.set(projectId+':'+job.nodeId,job.id);this.batchCounts.set(projectId,(this.batchCounts.get(projectId)||0)+1);this.batchProjects.add(projectId);
    const releaseBatch=()=>{ for(const job of jobs)if(this.claims.get(projectId+':'+job.nodeId)===job.id)this.claims.delete(projectId+':'+job.nodeId);const n=(this.batchCounts.get(projectId)||1)-1;if(n>0)this.batchCounts.set(projectId,n);else{this.batchCounts.delete(projectId);this.batchProjects.delete(projectId);this.resumeProject(projectId);}};
    try { for(const job of jobs)job.skillSnapshot=this.skills?await this.skills.snapshot(p,generated.find(n=>n.id===job.nodeId)):{items:[],warnings:[]};for (const job of jobs) if (webMode(job.provider)&&!(job.provider==='doubao-web'&&job.kind==='video')) { const hub=this.connection(job.provider);if(!hub)throw new Error('所选网页连接服务未启动');const source=generated.find(n=>n.id===job.nodeId);job.accountId=hub.reserveTask(job.id,source.data.webAccountId||hub.snapshot().activeId);job.accountName=hub.snapshot().accounts.find(a=>a.id===job.accountId)?.name; } }
    catch (e) { for (const job of jobs) this.release(job);releaseBatch();throw e; }
    try { await this.store.transaction(() => { for(const job of jobs)if(job.provider==='doubao-web'&&job.kind==='video'){const hub=this.connection(job.provider),source=generated.find(n=>n.id===job.nodeId);job.accountId=reserveVideoBudget(this.store,hub,job,source.data.webAccountId||hub.snapshot().activeId);job.accountName=hub.snapshot().accounts.find(a=>a.id===job.accountId)?.name;} this.store.data.jobs.unshift(...jobs); this.store.data.jobs = this.store.data.jobs.filter((j, index) => index < 300 || ['queued', 'running'].includes(j.status) || pendingWebReview(j)); for (const j of jobs) { const n = this.store.project(projectId).nodes.find(n => n.id === j.nodeId); n.data.status = 'queued'; n.data.taskId = j.id; delete n.data.error; } }); }
    catch (e) { for (const job of jobs) this.release(job); releaseBatch(); throw e; }
    const controller = new AbortController(); for (const j of jobs) this.active.set(j.id, controller);
    this.execute(jobs, controller).catch(() => {}).finally(() => { for (const j of jobs) { this.active.delete(j.id); this.release(j); } releaseBatch(); }); return jobs;
  }
  async execute(jobs, controller) {
    const completed=new Map();
    for(const job of jobs){
      const deps=job.dependencies.map(id=>completed.get(id));if(deps.some(x=>!x))throw new Error('工作流依赖无法调度');
      const task=Promise.all(deps).then(async outcomes=>{
        if(outcomes.some(status=>status!=='success')){await this.finish(job,'cancelled',null,'上游任务失败，本节点未运行');return 'cancelled';}
        const baseKey=webMode(job.provider)?job.provider+':'+job.accountId:null;
        const isolated=!!(baseKey&&this.lanes.has(baseKey));
        if(isolated)await this.store.transaction(()=>{const j=this.store.data.jobs.find(x=>x.id===job.id);if(j)j.independentSession=true;job.independentSession=true;});
        const key=isolated?baseKey+':'+job.id:baseKey;
        const run=async()=>{await this.waitWhilePaused(job.projectId,controller.signal);await this.acquireSlot();try{await this.waitWhilePaused(job.projectId,controller.signal);return await this.executeSerial([job],controller);}finally{this.releaseSlot();}};
        try{if(key){const previous=this.lanes.get(key)||Promise.resolve(),task=previous.catch(()=>{}).then(run);this.lanes.set(key,task);try{await task;}finally{if(this.lanes.get(key)===task)this.lanes.delete(key);}}else await run();}catch(e){await this.finish(job,'failed',null,e.message||'生成调度失败');}
        return this.store.data.jobs.find(j=>j.id===job.id)?.status||'failed';
      });completed.set(job.nodeId,task);
    }
    await Promise.all(completed.values());
  }
  pauseProject(projectId){if(!this.batchProjects.has(projectId))throw Error('当前画布没有运行中的任务');if(!this.pausedProjects.has(projectId))this.pausedProjects.set(projectId,[]);}
  resumeProject(projectId){const waiters=this.pausedProjects.get(projectId);if(waiters){this.pausedProjects.delete(projectId);for(const wake of waiters)wake();}}
  async waitWhilePaused(projectId,signal){while(this.pausedProjects.has(projectId)&&!signal.aborted)await new Promise(resolve=>{const list=this.pausedProjects.get(projectId);if(!list)return resolve();let done=false;const wake=()=>{if(done)return;done=true;signal.removeEventListener('abort',wake);resolve();};list.push(wake);signal.addEventListener('abort',wake,{once:true});if(signal.aborted)wake();});}
  async acquireSlot(){if(this.slotCount<4){this.slotCount++;return;}await new Promise(resolve=>this.slotQueue.push(resolve));}
  releaseSlot(){const next=this.slotQueue.shift();if(next)next();else this.slotCount--;}
  async executeSerial(jobs, controller) {
    let blocked = false;
    for (const job of jobs) {
      if (controller.signal.aborted || blocked) { await this.finish(job, 'cancelled', null, blocked ? '上游任务失败，本次工作流已停止' : '任务已取消'); continue; }
      await this.store.transaction(() => { const j = this.store.data.jobs.find(x => x.id === job.id); j.status = 'running'; j.startedAt = Date.now(); const n = this.store.project(job.projectId).nodes.find(n => n.id === job.nodeId); if (!n) throw new Error('节点已删除'); n.data.status = 'running'; });
      try {
        const project = this.store.project(job.projectId), n = project.nodes.find(n => n.id === job.nodeId), compiled=compilePromptReferences(project,{...n,data:{...n.data,prompt:job.prompt,promptMentions:job.promptMentions}},upstreamInputs(project,n.id)),inputs=compiled.inputs;
        const failed = inputs.find(i => { const source = project.nodes.find(x => x.id === i.id); return !source?.data.referenceOnly && ['failed', 'cancelled', 'queued', 'running'].includes(source?.data.status) || (source?.data.kind === 'text' && !i.text); });
        if (failed) throw new Error('上游节点尚未成功完成，请先运行上游');
        const profile = this.profileFor(n.data,job.provider);
        let timeout=webMode(job.provider)?null:setTimeout(()=>controller.abort(),n.data.kind==='video'?600000:180000);
        let result; try {
          if (webMode(job.provider)) {
            const expanded = expandInputs(inputs), refs = await Promise.all(expanded.filter(x => x.url).map(x => this.resolveWebInput(x)));
            if (refs.reduce((n, x) => n + (x.data?.length || 0), 0) > 140 * 1024 * 1024) throw new Error('单次参考素材总大小超过限制，请减少素材');
            const context = expanded.filter(x => x.text).map(x => `【${x.title}】\n${x.text}`).join('\n\n');
            const prepared=job.kind==='video'?await prepareAudioReferences(refs,controller.signal):{references:refs,note:''};
            const plan=webPlan({...job.parameters,kind:job.kind});
            const nativeDurationNote=job.kind==='video'&&job.provider==='doubao-web'?`请生成视频。视频生成参数：${job.parameters.webModel?'模型 '+job.parameters.webModel+'，':''}时长 ${plan.duration||'自动'}${plan.duration?' 秒':''}，画幅 ${plan.aspectRatio}。请按这些参数生成完整视频。` : '';
            let prompt = composeCanvasPrompt(compiled,job.parameters,job.skillSnapshot,[prepared.note,nativeDurationNote].filter(Boolean).join('\n'));if(job.kind==='image')prompt=applyImageStyle(prompt,job.parameters.imageStyle);
            let sessionKey=job.provider+':'+job.accountId;let sessionUrl=job.independentSession?null:project.webSessions?.[sessionKey]?.url;const waiting=this.store.data.jobs.find(j=>j.id!==job.id&&j.projectId===job.projectId&&j.provider===job.provider&&j.accountId===job.accountId&&pendingWebReview(j));if(sessionUrl&&waiting){job.independentSession=true;sessionUrl=null;await this.store.transaction(()=>{const current=this.store.data.jobs.find(j=>j.id===job.id);if(current)current.independentSession=true;});}
            if (!prompt.trim()) throw new Error('请输入提示词或连接上游文本');
            for(;;){try{
              result = await this.connection(job.provider).generate(job.id, { ...job.parameters, duration:plan.duration,aspectRatio:plan.aspectRatio,kind: job.kind, prompt, references: prepared.references, ...job.independentSession?{independentSession:true}:{},...sessionUrl?{sessionUrl}:{} }, { signal: controller.signal, progress: async update => { if(update.stage==='opening'&&!timeout)timeout=setTimeout(()=>controller.abort(),this.webTimeoutMs[job.kind]||180000); await this.store.transaction(() => { const j = this.store.data.jobs.find(j => j.id === job.id); if (j) { if(update.sendIntent)rebaseVideoBudget(this.store,j); if(update.stage==='account_queue'||update.stage==='opening'){j.status=update.stage==='account_queue'?'queued':'running';const live=this.store.project(j.projectId).nodes.find(n=>n.id===j.nodeId);if(live?.data.taskId===j.id)live.data.status=j.status;} j.webProgress = { ...j.webProgress, ...update }; if(!job.independentSession&&(update.receivedAt||j.webProgress?.receivedAt)&&update.conversationUrl){try{const u=new URL(update.conversationUrl);const valid=job.provider==='chatgpt-web'?u.origin==='https://chatgpt.com'&&/^\/c\/(?!local_)[a-zA-Z0-9-]+\/?$/.test(u.pathname):u.origin==='https://www.doubao.com'&&/^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(u.pathname);if(valid){const p=this.store.project(j.projectId);p.webSessions||={};p.webSessions[sessionKey]={url:u.origin+u.pathname,updatedAt:Date.now()};}}catch{}} if (update.sendIntent) j.webSubmittedPrompt = prompt; } }); } });
              break;
            }catch(error){
              const current=this.store.data.jobs.find(x=>x.id===job.id);
              if(job.provider!=='doubao-web'||job.kind!=='video'||error.providerRejected!==true||current?.webProgress?.stage!=='quota_exhausted'||controller.signal.aborted)throw error;
              const hub=this.doubao,previousId=job.accountId;
              await this.store.transaction(()=>{const j=this.store.data.jobs.find(x=>x.id===job.id);j.webAttempts||=[];j.webAttempts.push({accountId:previousId,accountName:j.accountName,progress:structuredClone(j.webProgress),outcome:'quota_exhausted'});this.store.data.videoProviderExhausted||={};this.store.data.videoProviderExhausted[previousId]=budgetDay();const old=this.store.data.videoBudgetReservations?.[job.id];if(old)old.state='released';});
              hub.releaseTask(job.id);
              try{await this.store.transaction(()=>{const j=this.store.data.jobs.find(x=>x.id===job.id);j.accountId=reserveVideoBudget(this.store,hub,j,null);j.accountName=hub.snapshot().accounts.find(a=>a.id===j.accountId)?.name;job.accountId=j.accountId;job.accountName=j.accountName;j.webProgress={};delete j.webSubmittedPrompt;});}catch{throw error;}
              sessionKey=job.provider+':'+job.accountId;sessionUrl=job.independentSession?null:this.store.project(job.projectId).webSessions?.[sessionKey]?.url;
              if(sessionUrl&&this.store.data.jobs.some(j=>j.id!==job.id&&j.projectId===job.projectId&&j.provider===job.provider&&j.accountId===job.accountId&&pendingWebReview(j))){job.independentSession=true;sessionUrl=null;await this.store.transaction(()=>{const current=this.store.data.jobs.find(j=>j.id===job.id);if(current)current.independentSession=true;});}
            }}

          } else { const resolved = await Promise.all(expandInputs(inputs).map(input => this.resolveInput(input))); result = await generate(profile, { ...job.parameters, kind: job.kind, model: job.model, prompt: job.kind==='image'?applyImageStyle(applySkillSnapshot([compiled.prompt,compiled.referenceLegend].filter(Boolean).join('\n\n'),job.skillSnapshot),job.parameters.imageStyle):applySkillSnapshot([compiled.prompt,compiled.referenceLegend].filter(Boolean).join('\n\n'),job.skillSnapshot) }, resolved, controller.signal, this.origin); }
        } finally { clearTimeout(timeout); }
        result = await this.saveResult(job, result,controller.signal);
        await this.finish(job, 'success', result);
      } catch (e) { blocked = true; await this.finish(job, controller.signal.aborted ? 'cancelled' : 'failed', null, controller.signal.aborted ? '任务已取消或超时，已保留上次结果' : e.message, { providerRejected: e.providerRejected === true }); }
    }
  }
  async finish(job, status, result, error, outcome = {}) {
    await this.store.transaction(() => {
      const j = this.store.data.jobs.find(x => x.id === job.id); if (!j) return; Object.assign(j, { status, error, finishedAt: Date.now() }); recordWebOutcome(j, outcome); settleVideoBudget(this.store,j); if (pendingWebReview(j) && !String(error || '').includes(webReviewMessage)) j.error = [error, webReviewMessage].filter(Boolean).join('；'); if (result) { const { base64, bytes, ...safeResult } = result; j.result = structuredClone(safeResult); }
      const n = this.store.project(job.projectId).nodes.find(n => n.id === job.nodeId);
      if (n && n.data.taskId === job.id) { Object.assign(n.data, { status, error: j.error, lastRunAt: Date.now() }); if (result) { n.data.result = result; if (status === 'success' && job.productionSignature && n.data.productionSignature === job.productionSignature) { n.data.productionStale = false; n.data.productionResultSignature = job.productionSignature; } } }
    });
    this.release(job);
  }
  async recoverWeb(jobId, url) {
    const job = this.store.data.jobs.find(j => j.id === jobId);
    const refreshImage=job?.kind==='image'&&job.status==='success';
    if (!job || !webMode(job.provider) || !refreshImage&&!['failed', 'cancelled', 'interrupted'].includes(job.status)) throw new Error('此任务不需要恢复取回');
    if (!hasWebSendEvidence(job)) throw new Error('此任务尚未发送，不需要取回原结果');
    let parsed; try { parsed = new URL(url); } catch { throw new Error('请输入所选服务原会话的正式链接'); }
    if (job.provider==='chatgpt-web' ? parsed.origin!=='https://chatgpt.com'||!/^\/c\/[a-zA-Z0-9-]+\/?$/.test(parsed.pathname) : parsed.origin !== 'https://www.doubao.com' || !/^\/chat\/(?!local_)[a-zA-Z0-9_-]+\/?$/.test(parsed.pathname)) throw new Error('请输入所选服务原会话的正式链接');
    if (this.batchProjects.has(job.projectId)) throw new Error('这张画布仍有任务运行中');
    const p = this.store.project(job.projectId), n = p.nodes.find(n => n.id === job.nodeId); if (!n) throw new Error('原节点已删除');
    const inputs = expandInputs(upstreamInputs(p, n.id));
    const prompt = job.webSubmittedPrompt || [job.parameters.systemPrompt, inputs.filter(x=>x.text).map(x=>`【${x.title}】\n${x.text}`).join('\n\n'), job.prompt].filter(Boolean).join('\n\n');
    const hub=this.connection(job.provider); hub.reserveTask(job.id, job.accountId); this.batchProjects.add(job.projectId);
    const controller = new AbortController(); this.active.set(job.id, controller);
    try { await this.store.transaction(() => { if(refreshImage){job.recoveries||=[];job.recoveries.push({at:Date.now(),result:structuredClone(job.result)});} job.status = 'running'; delete job.error; n.data.status = 'running'; delete n.data.error; n.data.taskId = job.id; }); }
    catch(e) { this.active.delete(job.id); this.batchProjects.delete(job.projectId); hub.releaseTask(job.id); throw e; }
    const work = async () => {
      let timeout;
      try {
        const originalUrl=job.webProgress?.conversationUrl;let savedSession=false;try{const u=new URL(originalUrl);savedSession=u.origin===parsed.origin&&u.pathname.replace(/\/$/,'')===parsed.pathname.replace(/\/$/,'');}catch{}
        const autoConfirmRecovery=job.provider==='doubao-web'&&job.kind==='video'&&savedSession&&!!job.webSubmittedPrompt&&!job.webProgress?.confirmIntent;
        let result = await hub.generate(job.id, { ...job.parameters, ...webPlan({...job.parameters,kind:job.kind}), kind: job.kind, prompt, recoverUrl: parsed.href, references: [], confirmSent: !!job.webProgress?.confirmIntent, autoConfirmRecovery }, { signal: controller.signal, progress: async update => {if(update.stage==='opening'&&!timeout)timeout=setTimeout(()=>controller.abort(),this.webTimeoutMs[job.kind]||180000);return this.store.transaction(()=>{job.webProgress={...job.webProgress,...update};});} });
        result = await this.saveResult(job, result,controller.signal);
        await this.finish(job, 'success', result);
      } catch(e) { await this.finish(job, controller.signal.aborted ? 'cancelled' : 'failed', null, e.message, { providerRejected: e.providerRejected === true }); }
      finally { clearTimeout(timeout); this.active.delete(job.id); this.batchProjects.delete(job.projectId); hub.releaseTask(job.id); }
    };
    void work().catch(()=>{}); return { id: job.id, recovering: true };
  }
  cancel(jobId) { const c = this.active.get(jobId); if (!c) throw new Error('任务已经结束'); c.abort(); }
  async resolveWebReview(jobId, { confirm } = {}) {
    if (confirm !== true) throw new Error('请明确确认放弃本机跟踪；官网原任务仍可能继续，再次运行会创建新任务并重新消耗额度');
    if (this.active.has(jobId)) throw new Error('请等待当前查询结束后再放弃跟踪');
    return this.store.transaction(() => {
      const job = this.store.data.jobs.find(j => j.id === jobId);
      if (!job || !webMode(job.provider)) throw new Error('官网任务不存在');
      if (job.webReview?.state === 'released') return { id: job.id, released: true };
      if (!pendingWebReview(job)) throw new Error('此任务没有待核对结果');
      job.webReview = { ...job.webReview, state: 'released', releasedAt: Date.now(), reason: 'user_abandoned_tracking' };
      job.error = '已放弃本机跟踪。官网原任务仍可能继续；再次运行将创建新任务并重新消耗额度。';
      const n = this.store.project(job.projectId).nodes.find(n => n.id === job.nodeId);
      if (n?.data.taskId === job.id) n.data.error = job.error;
      return { id: job.id, released: true };
    });
  }
}
