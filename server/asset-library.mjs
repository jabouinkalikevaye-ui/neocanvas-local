import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {id} from './domain.mjs';

export const mimeTypes={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.mp4':'video/mp4','.webm':'video/webm','.weba':'audio/webm','.mov':'video/quicktime','.mp3':'audio/mpeg','.wav':'audio/wav','.ogg':'audio/ogg','.m4a':'audio/mp4','.aac':'audio/aac','.flac':'audio/flac','.m4v':'video/mp4','.mkv':'video/x-matroska','.avi':'video/x-msvideo','.mpeg':'video/mpeg','.mpg':'video/mpeg','.ts':'video/mp2t','.m2ts':'video/mp2t','.mts':'video/mp2t','.3gp':'video/3gpp','.bmp':'image/bmp','.avif':'image/avif','.aif':'audio/aiff','.aiff':'audio/aiff','.opus':'audio/ogg'};
const key=a=>a.sha256?`${a.mime}:${a.sha256}`:a.id;
function mediaUrls(value,found=new Set()) {
  if(typeof value==='string'&&value.startsWith('/media/'))found.add(value);
  else if(Array.isArray(value))for(const item of value)mediaUrls(item,found);
  else if(value&&typeof value==='object')for(const item of Object.values(value))mediaUrls(item,found);
  return found;
}
export class AssetLibrary {
  constructor(store){this.store=store;this.tail=Promise.resolve();}
  file(a){return path.join(this.store.root,'assets',path.basename(a.url));}
  async init(){
    this.store.data.assetCollections||=[];
    const pending=this.store.data.assets.filter(a=>!a.sha256);
    if(pending.length){
      // Metadata backup only; old media URLs and files remain valid after grouping.
      await fs.copyFile(path.join(this.store.root,'workspace.json'),path.join(this.store.root,'workspace-before-asset-library.json'),fs.constants.COPYFILE_EXCL).catch(e=>{if(!['EEXIST','ENOENT'].includes(e.code))throw e;});
      const updates=[];
      for(const a of pending){try{const hash=createHash('sha256');for await(const chunk of createReadStream(this.file(a)))hash.update(chunk);updates.push({id:a.id,sha256:hash.digest('hex'),available:true});}catch(e){if(e.code!=='ENOENT')throw e;updates.push({id:a.id,available:false});}}
      await this.store.transaction(()=>{for(const u of updates)Object.assign(this.store.data.assets.find(a=>a.id===u.id),u);});
    }
    return this;
  }
  save(buffer,name,mime,metadata={}){
    const run=this.tail.then(()=>this.saveOne(buffer,name,mime,metadata));this.tail=run.catch(()=>{});return run;
  }
  async saveStream(stream,name,metadata={},maxBytes=512*1024*1024){
    const original=String(name||''),ext=path.extname(original).toLowerCase();if(!mimeTypes[ext]){stream.resume?.();throw Error('不支持的素材格式，请选择常见图片、视频或音频文件');}
    name=path.basename(original).slice(0,200);const mime=mimeTypes[ext],tmp=path.join(this.store.root,'assets','.upload-'+id()+'.tmp'),hash=createHash('sha256');let size=0,handle;
    try{
      handle=await fs.open(tmp,'wx');for await(const chunk of stream){size+=chunk.length;if(size>maxBytes){stream.resume?.();throw Object.assign(Error('单个素材不能超过 512 MB；请先压缩或分段'),{status:413});}hash.update(chunk);await handle.writeFile(chunk);}await handle.close();handle=null;
      if(!size)throw Error('素材文件为空，请重新选择');const sha256=hash.digest('hex');
      const commit=this.tail.then(async()=>{const existing=this.store.data.assets.filter(a=>a.sha256===sha256&&a.mime===mime&&a.available!==false).sort((a,b)=>a.createdAt-b.createdAt);for(const a of existing){try{await fs.access(this.file(a));}catch{continue;}await this.store.transaction(()=>{a.aliases=[...new Set([...(a.aliases||[]),a.name,name])];a.lastImportedAt=Date.now();a.trashed=false;});return {...a,reused:true};}
      const asset={id:id(),name,mime,sha256,bytes:size,createdAt:Date.now(),available:true,origin:metadata.origin||'upload',...metadata};asset.url=`/media/${asset.id}${ext}`;const destination=this.file(asset);await fs.rename(tmp,destination);try{await this.store.transaction(()=>this.store.data.assets.unshift(asset));}catch(e){await fs.unlink(destination).catch(()=>{});throw e;}return {...asset,reused:false};});this.tail=commit.catch(()=>{});return await commit;
    }finally{if(handle)await handle.close().catch(()=>{});await fs.unlink(tmp).catch(()=>{});}
  }
  async saveOne(buffer,name,mime,metadata){
    if(!buffer.length||buffer.length>100*1024*1024)throw Error('素材大小应在 1 字节到 100 MB 之间');
    const ext=path.extname(String(name)).toLowerCase();if(!mimeTypes[ext])throw Error('支持 PNG、JPG、WebP、GIF、MP4、WebM、MOV 和常见音频格式');
    name=path.basename(String(name)).slice(0,200);mime=mimeTypes[ext];
    const sha256=createHash('sha256').update(buffer).digest('hex');
    const existing=this.store.data.assets.filter(a=>a.sha256===sha256&&a.mime===mime&&a.available!==false).sort((a,b)=>a.createdAt-b.createdAt);
    for(const a of existing){
      try{await fs.access(this.file(a));}catch{continue;}
      await this.store.transaction(()=>{a.aliases=[...new Set([...(a.aliases||[]),a.name,name])];a.lastImportedAt=Date.now();a.trashed=false;});
      return {...a,reused:true};
    }
    const asset={id:id(),name,mime,sha256,bytes:buffer.length,createdAt:Date.now(),available:true,origin:metadata.origin||'upload',...metadata};asset.url=`/media/${asset.id}${ext}`;
    await fs.writeFile(this.file(asset),buffer,{flag:'wx'});
    try{await this.store.transaction(()=>this.store.data.assets.unshift(asset));}catch(e){await fs.unlink(this.file(asset)).catch(()=>{});throw e;}
    return {...asset,reused:false};
  }
  list(projectId,trash=false){
    const groups=new Map(),usage=new Map();
    for(const p of this.store.data.projects)for(const n of p.nodes)for(const url of mediaUrls(n.data)){if(!usage.has(url))usage.set(url,new Set());usage.get(url).add(p.id);}
    for(const p of this.store.data.projects)for(const item of [...p.editing?.clips||[],...p.editing?.overlays||[],...p.editing?.audio||[],...p.editing?.result?[p.editing.result]:[]]){const a=this.store.data.assets.find(x=>x.id===item.assetId);if(a){if(!usage.has(a.url))usage.set(a.url,new Set());usage.get(a.url).add(p.id);}}
    for(const j of this.store.data.jobs)for(const url of mediaUrls(j.result)){if(!usage.has(url))usage.set(url,new Set());usage.get(url).add(j.projectId);}
    const testProjects=new Set(this.store.data.projects.filter(p=>/连接验收|稳定性验收/.test(this.store.data.folders.find(f=>f.id===p.folderId)?.name||'')).map(p=>p.id));
    for(const a of [...this.store.data.assets].filter(a=>!!a.trashed===trash).sort((a,b)=>a.createdAt-b.createdAt)){
      const k=key(a);if(!groups.has(k))groups.set(k,{...a,recordIds:[],names:[],projectIds:[],copyCount:0});const g=groups.get(k);
      g.recordIds.push(a.id);g.copyCount++;g.names.push(a.name,...a.aliases||[]);g.projectIds.push(...usage.get(a.url)||[]);
      if(a.favorite)g.favorite=true;if(a.displayName)g.displayName=a.displayName;if(a.collectionId)g.collectionId=a.collectionId;
      if(g.available===false&&a.available!==false){g.id=a.id;g.url=a.url;g.available=true;}
      g.lastImportedAt=Math.max(g.lastImportedAt||g.createdAt,a.lastImportedAt||a.createdAt);
    }
    const items=[...groups.values()].map(g=>({...g,name:g.displayName||g.name,names:[...new Set(g.names)],projectIds:[...new Set(g.projectIds)],inCurrent:g.projectIds.includes(projectId),testOnly:g.projectIds.length>0&&g.projectIds.every(p=>testProjects.has(p))})).sort((a,b)=>b.createdAt-a.createdAt);
    return {items,collections:this.store.data.assetCollections,stats:{records:this.store.data.assets.length,unique:items.length,duplicates:this.store.data.assets.length-items.length,testOnly:items.filter(a=>a.testOnly).length,logicalBytes:items.reduce((s,a)=>s+a.bytes,0)}};
  }
  async edit(ids,patch){
    if(!Array.isArray(ids)||!ids.length||ids.length>2000)throw Error('请选择素材');
    const chosen=this.store.data.assets.filter(a=>ids.includes(a.id));if(chosen.length!==new Set(ids).size)throw Error('素材不存在');
    if(patch.collectionId&&!this.store.data.assetCollections.some(c=>c.id===patch.collectionId))throw Error('分类不存在');
    const changes={};if('favorite'in patch)changes.favorite=!!patch.favorite;
    if('trashed'in patch){if(typeof patch.trashed!=='boolean')throw Error('删除状态无效');changes.trashed=patch.trashed;}
    if('collectionId'in patch)changes.collectionId=patch.collectionId||'';
    if('displayName'in patch){if(typeof patch.displayName!=='string'||!patch.displayName.trim())throw Error('请输入素材名称');changes.displayName=patch.displayName.trim().slice(0,200);}
    const keys=new Set(chosen.map(key));await this.store.transaction(()=>{for(const a of this.store.data.assets)if(keys.has(key(a)))Object.assign(a,changes);});
    return {updated:true};
  }
  async removeCollection(collectionId){return this.store.transaction(()=>{const collection=this.store.data.assetCollections.find(c=>c.id===collectionId);if(!collection)throw Error('分类不存在');let unclassified=0;for(const asset of this.store.data.assets)if(asset.collectionId===collectionId){asset.collectionId='';unclassified++;}this.store.data.assetCollections=this.store.data.assetCollections.filter(c=>c.id!==collectionId);return {removed:true,unclassified};});}
  async collection(name){if(typeof name!=='string'||!name.trim())throw Error('请输入分类名称');name=name.trim().slice(0,60);const old=this.store.data.assetCollections.find(c=>c.name===name);if(old)return old;const c={id:id(),name};await this.store.transaction(()=>this.store.data.assetCollections.push(c));return c;}
}
