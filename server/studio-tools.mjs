import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {randomUUID} from 'node:crypto';
import {ffmpeg} from './media-tools.mjs';
import {probeEditorAsset} from './editor.mjs';
const number=(v,min,max)=>{v=Number(v);if(!Number.isFinite(v)||v<min||v>max)throw Error('处理参数超出范围');return v;};
export function normalizeToolSteps(steps){
 if(!Array.isArray(steps)||!steps.length||steps.length>10)throw Error('请选择 1–10 个处理步骤');
 const result=steps.map(s=>{switch(s.kind){case 'trim':{const start=number(s.start,0,36000),end=number(s.end,.001,36000);if(end<=start)throw Error('裁剪结束必须晚于开始');return {kind:s.kind,start,end}}case 'speed':return {kind:s.kind,value:number(s.value,.5,2)};case 'resize':return {kind:s.kind,value:[480,720,1080].includes(Number(s.value))?Number(s.value):(()=>{throw Error('尺寸无效')})()};case 'snapshot':return {kind:s.kind,time:number(s.time??0,0,36000)};case 'mirror':case 'mute':case 'denoise':case 'normalize':case 'extract-audio':return {kind:s.kind};default:throw Error('不支持的处理步骤');}});
 if(result.some((s,i)=>s.kind==='snapshot'&&i!==result.length-1))throw Error('截图必须是最后一步');return result;
}
export async function processLocalMedia(store,assetIds,steps,saveAsset,signal,{mergeAudio=false}={}){
 const assets=assetIds.map(id=>{const a=store.data.assets.find(a=>a.id===id&&a.available!==false);if(!a||!/^\/(?:media)\/[a-zA-Z0-9_.-]+$/.test(a.url))throw Error('素材不存在或路径无效');return a;});
 if(!assets.length||assets.length>20)throw Error('请选择最多 20 个本地素材');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'neo-studio-'));try{
 const local=a=>path.join(store.root,'assets',path.basename(a.url));let current=local(assets[0]),kind=assets[0].mime.split('/')[0],info=await probeEditorAsset(store,assets[0].id),resultName=assets[0].name.replace(/\.[^.]+$/,'');
 if(mergeAudio){if(assets.length<2)throw Error('至少选择两个音频素材');const infos=await Promise.all(assets.map(a=>probeEditorAsset(store,a.id)));if(infos.some(i=>!i.hasAudio))throw Error('所有合并素材必须有音轨');if(infos.reduce((s,i)=>s+(i.duration||0),0)>3600)throw Error('音频合并最长 60 分钟');const output=path.join(dir,'merged.m4a'),args=assets.flatMap(a=>['-i',local(a)]),filter=assets.map((a,i)=>`[${i}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${i}]`).join(';')+';'+assets.map((a,i)=>`[a${i}]`).join('')+`concat=n=${assets.length}:v=0:a=1[out]`;await ffmpeg([...args,'-filter_complex',filter,'-map','[out]','-c:a','aac','-b:a','192k',output],signal);current=output;kind='audio';resultName='按顺序合并音频';}
 else {steps=normalizeToolSteps(steps);for(const [i,step] of steps.entries()){
  if(signal?.aborted)throw Error('已取消');let outKind=kind,ext=kind==='audio'?'m4a':kind==='image'?'png':'mp4',args=['-i',current],video=[],audio=[];
  if(step.kind==='trim'){if(kind==='image'||!info.duration||step.end>info.duration+.05)throw Error('裁剪范围超过素材实际时长');args=['-ss',String(step.start),'-i',current,'-t',String(step.end-step.start)];info={...info,duration:step.end-step.start};}
  if(step.kind==='snapshot'){if(kind!=='video')throw Error('截图仅支持视频');if(!info.duration||step.time>=info.duration)throw Error('截图时间超出视频');args=['-ss',String(step.time),'-i',current,'-frames:v','1'];outKind='image';ext='png';}
  if(step.kind==='speed'){if(kind==='image')throw Error('图片不能变速');video.push(`setpts=PTS/${step.value}`);audio.push(`atempo=${step.value}`);info={...info,duration:info.duration/step.value};}
  if(step.kind==='resize')video.push(`scale=-2:${step.value}:flags=lanczos`);
  if(step.kind==='mirror')video.push('hflip');
  if(step.kind==='mute'){if(kind!=='video')throw Error('静音仅支持视频');args.push('-an');info={...info,hasAudio:false};}
  if(['denoise','normalize','extract-audio'].includes(step.kind)&&!info.hasAudio)throw Error('素材没有音频轨道');
  if(step.kind==='denoise')audio.push('afftdn=nf=-25');if(step.kind==='normalize')audio.push('loudnorm=I=-16:TP=-1.5:LRA=11');
  if(step.kind==='extract-audio'){outKind='audio';ext='m4a';args.push('-vn');}
  if(kind==='audio'&&video.length&&step.kind!=='speed')throw Error('当前处理步骤仅支持画面素材');
  if(outKind!=='audio'&&video.length)args.push('-vf',video.join(','));if(info.hasAudio&&outKind!=='image'&&audio.length)args.push('-af',audio.join(','));
  const output=path.join(dir,`step-${i}.${ext}`);if(outKind==='video')args.push('-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p',...(info.hasAudio?['-c:a','aac','-b:a','192k']:[]),'-movflags','+faststart');else if(outKind==='audio')args.push('-c:a','aac','-b:a','192k');else if(step.kind!=='snapshot')args.push('-frames:v','1');await ffmpeg([...args,output],signal);current=output;kind=outKind;
 }}
 if(signal?.aborted)throw Error('已取消');const stat=await fs.stat(current);if(stat.size>512*1024*1024)throw Error('处理结果超过 512 MB');const ext=kind==='image'?'png':kind==='audio'?'m4a':'mp4';return await saveAsset(await fs.readFile(current),resultName+'-处理结果.'+ext,kind==='image'?'image/png':kind==='audio'?'audio/mp4':'video/mp4',{origin:'generated'});
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
export class StudioTools {
 constructor(store,saveAsset){this.store=store;this.saveAsset=saveAsset;this.controllers=new Map();this.active=0;}
 async init(){await this.store.transaction(()=>{this.store.data.toolJobs||=[];for(const j of this.store.data.toolJobs)if(['queued','running'].includes(j.status)){j.status='interrupted';j.error='本地处理在关闭时中断，可继续未完成项';for(const item of j.items)if(['queued','running'].includes(item.status))item.status='interrupted';}});return this;}
 list(projectId){return this.store.data.toolJobs.filter(j=>j.projectId===projectId).map(j=>structuredClone(j));}
 async submit(projectId,input){this.store.project(projectId);const ids=[...new Set(input.assetIds||[])];if(!ids.length||ids.length>20||ids.some(id=>!this.store.data.assets.some(a=>a.id===id&&a.available!==false)))throw Error('请选择 1–20 个存在的素材');const mergeAudio=input.mode==='merge-audio',steps=mergeAudio?[]:normalizeToolSteps(input.steps);const job={id:randomUUID(),projectId,status:'queued',createdAt:Date.now(),mode:mergeAudio?'merge-audio':'batch',steps,items:(mergeAudio?[ids]:ids.map(id=>[id])).map(assetIds=>({assetIds,status:'queued'}))};await this.store.transaction(()=>{this.store.data.toolJobs=this.store.data.toolJobs.filter(j=>['queued','running'].includes(j.status)||this.store.data.toolJobs.indexOf(j)>=this.store.data.toolJobs.length-100);this.store.data.toolJobs.push(job);});this.pump();return structuredClone(job);}
 async cancel(id,projectId){this.controllers.get(id)?.abort();await this.store.transaction(()=>{const j=this.store.data.toolJobs.find(j=>j.id===id&&j.projectId===projectId);if(!j)throw Error('任务不存在');if(['queued','running'].includes(j.status)){j.status='cancelled';j.finishedAt=Date.now();for(const item of j.items)if(item.status==='queued')item.status='cancelled';}});}
 async retry(id,projectId){const j=this.list(projectId).find(j=>j.id===id);if(!j||['queued','running'].includes(j.status))throw Error('该任务不能重试');const ids=j.items.filter(i=>i.status!=='success').flatMap(i=>i.assetIds);return this.submit(projectId,{assetIds:ids,steps:j.steps,mode:j.mode});}
 pump(){while(this.active<2){const job=this.store.data.toolJobs.find(j=>j.status==='queued'&&!this.controllers.has(j.id));if(!job)break;const controller=new AbortController();this.controllers.set(job.id,controller);this.active++;this.execute(job.id,controller.signal).catch(()=>{}).finally(()=>{this.controllers.delete(job.id);this.active--;this.pump();});}}
 async execute(id,signal){const find=()=>this.store.data.toolJobs.find(j=>j.id===id);await this.store.transaction(()=>{if(find().status==='queued')find().status='running';});try{for(let i=0;i<find().items.length;i++){if(signal.aborted||find().status==='cancelled')break;const item=structuredClone(find().items[i]);await this.store.transaction(()=>{find().items[i].status='running';});try{const asset=await processLocalMedia(this.store,item.assetIds,find().steps,this.saveAsset,signal,{mergeAudio:find().mode==='merge-audio'});await this.store.transaction(()=>{Object.assign(find().items[i],{status:'success',assetId:asset.id,url:asset.url,name:asset.name});});}catch(e){await this.store.transaction(()=>{Object.assign(find().items[i],{status:signal.aborted?'cancelled':'failed',error:e.message});});}}await this.store.transaction(()=>{const j=find();j.status=signal.aborted||j.status==='cancelled'?'cancelled':j.items.every(i=>i.status==='success')?'success':'failed';j.finishedAt=Date.now();});}catch(e){await this.store.transaction(()=>{Object.assign(find(),{status:signal.aborted?'cancelled':'failed',error:e.message,finishedAt:Date.now()});});}}
 close(){for(const c of this.controllers.values())c.abort();}
}
