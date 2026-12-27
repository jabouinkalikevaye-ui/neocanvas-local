// Production documents are data. Drafting below only segments explicit text;
// it never executes imported instructions or claims to infer a screenplay.
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const uid = () => globalThis.crypto.randomUUID();
const text = (v,max,label) => { if(v == null)return ''; if(typeof v!=='string'||v.length>max)throw Error(`${label}超过长度限制或格式无效`);return v; };
const ident = (v,label) => { if(typeof v!=='string'||!v||v.length>100||/[\x00-\x1f]/.test(v))throw Error(`${label}编号无效`);return v; };
const list = (v,max,label) => {if(v==null)return [];if(!Array.isArray(v)||v.length>max)throw Error(`${label}数量超过限制或格式无效`);return v;};
const unique = (values,label) => {if(new Set(values).size!==values.length)throw Error(`${label}编号重复`);};
export const productionAssetKinds = ['character','scene','prop','voice'];
export function validProductionRatio(value){return typeof value==='string'&&/^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/.test(value)&&value.split(':').every(x=>Number(x)>0&&Number(x)<=10000);}
export function stableJSON(value){if(Array.isArray(value))return '['+value.map(stableJSON).join(',')+']';if(plain(value))return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stableJSON(value[k])).join(',')+'}';return JSON.stringify(value??null);}
// Synchronous SHA-256 keeps the same change signature in the browser and Node.
export function productionDigest(value){
 const input=new TextEncoder().encode(typeof value==='string'?value:stableJSON(value)),size=Math.ceil((input.length+9)/64)*64,bytes=new Uint8Array(size);bytes.set(input);bytes[input.length]=128;const view=new DataView(bytes.buffer);view.setUint32(size-8,Math.floor(input.length/0x20000000));view.setUint32(size-4,input.length*8>>>0);
 const k=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2],h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],w=new Uint32Array(64),rot=(n,b)=>(n>>>b)|(n<<(32-b));
 for(let p=0;p<size;p+=64){for(let i=0;i<16;i++)w[i]=view.getUint32(p+i*4);for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(rot(a,7)^rot(a,18)^(a>>>3))+w[i-7]+(rot(b,17)^rot(b,19)^(b>>>10)))>>>0;}let [a,b,c,d,e,f,g,j]=h;for(let i=0;i<64;i++){const t1=(j+(rot(e,6)^rot(e,11)^rot(e,25))+((e&f)^(~e&g))+k[i]+w[i])>>>0,t2=((rot(a,2)^rot(a,13)^rot(a,22))+((a&b)^(a&c)^(b&c)))>>>0;j=g;g=f;f=e;e=(d+t1)>>>0;d=c;c=b;b=a;a=(t1+t2)>>>0;}[a,b,c,d,e,f,g,j].forEach((n,i)=>h[i]=(h[i]+n)>>>0);}
 return h.map(n=>n.toString(16).padStart(8,'0')).join('');
}
export function normalizeProduction(value={},project){
 if(!plain(value))throw Error('剧本分镜格式无效');
 const nodeMap=project?new Map(project.nodes.map(n=>[n.id,n])):null;
 const ref=(id,label,{missing=false}={})=>{ident(id,label);if(nodeMap&&!nodeMap.has(id)&&!missing)throw Error(`${label}关联的画布节点不存在`);return id;};
 const result={schemaVersion:1,sourceText:text(value.sourceText,2000000,'原稿'),style:text(value.style,20000,'风格说明'),draftMethod:value.draftMethod==='rules'?'rules':'manual',draftWarnings:list(value.draftWarnings,30,'草稿说明').map(x=>text(x,1000,'草稿说明')),assets:list(value.assets,300,'角色场景资产').map(a=>{
  if(!plain(a)||!productionAssetKinds.includes(a.kind))throw Error('角色场景资产类型无效');
  return {id:ident(a.id,'资产'),name:text(a.name,120,'资产名称'),kind:a.kind,description:text(a.description,20000,'资产说明'),...a.nodeId?{nodeId:ref(a.nodeId,'资产',{missing:true})}:{}};
 }),episodes:list(value.episodes,100,'集数').map(e=>{
  if(!plain(e))throw Error('分集格式无效');
  return {id:ident(e.id,'分集'),title:text(e.title,120,'分集名称'),script:text(e.script,500000,'本集剧本'),shots:list(e.shots,300,'镜头').map(s=>{
   if(!plain(s))throw Error('镜头格式无效');const duration=s.duration==null?5:Number(s.duration);if(!Number.isInteger(duration)||duration<0||duration>15)throw Error('镜头时长应为 0–15 的整数秒');const aspectRatio=s.aspectRatio||'16:9';if(!validProductionRatio(aspectRatio))throw Error('镜头画幅比例无效');
   const nodeIds={};if(s.nodeIds!=null&&!plain(s.nodeIds))throw Error('镜头节点关联无效');for(const role of ['text','image','video'])if(s.nodeIds?.[role])nodeIds[role]=ref(s.nodeIds[role],'镜头节点',{missing:true});
   const assetNodeIds=[...new Set(list(s.assetNodeIds,50,'参考素材').map(id=>ref(id,'参考素材',{missing:true})))];
   const signatures={};for(const role of ['text','image','video'])if(s.materializedNodeSignatures?.[role])signatures[role]=text(s.materializedNodeSignatures[role],64,'节点签名');
   return {id:ident(s.id,'镜头'),title:text(s.title,120,'镜头名称'),description:text(s.description,30000,'画面描述'),dialogue:text(s.dialogue,20000,'对白'),camera:text(s.camera,4000,'镜头设计'),duration,aspectRatio,assetNodeIds,nodeIds,...s.materializedSignature?{materializedSignature:text(s.materializedSignature,64,'同步签名')}: {},...Object.keys(signatures).length?{materializedNodeSignatures:signatures}: {}};
  })};
 })};
 unique(result.episodes.map(e=>e.id),'分集');unique(result.assets.map(a=>a.id),'资产');unique(result.episodes.flatMap(e=>e.shots.map(s=>s.id)),'镜头');if(result.episodes.reduce((n,e)=>n+e.shots.length,0)>500)throw Error('单张画布最多管理 500 个镜头');
 return result;
}
export function productionShotSignature(production,episode,shot,project,context={}){
 const nodes=new Map((project?.nodes||[]).map(n=>[n.id,n]));
 return productionDigest({style:production.style,script:context.scriptDigests?.get(episode.id)||productionDigest(episode.script),source:context.sourceDigest||productionDigest(production.sourceText),shot:{title:shot.title,description:shot.description,dialogue:shot.dialogue,camera:shot.camera,duration:shot.duration,aspectRatio:shot.aspectRatio},assets:shot.assetNodeIds.map(id=>{const n=nodes.get(id),a=production.assets.filter(a=>a.nodeId===id);return {id,definitions:a,node:n?{title:n.data.title,content:n.data.content,prompt:n.data.referenceOnly?n.data.prompt:undefined,assetUrl:n.data.assetUrl,assetUrls:n.data.assetUrls,result:n.data.result}:null};})});
}
export function productionNodeSignature(node){if(!node)return '';const d=node.data;return productionDigest({kind:d.kind,title:d.title,prompt:d.prompt,content:d.content,referenceOnly:d.referenceOnly,promptMentions:d.promptMentions,aspectRatio:d.aspectRatio,duration:d.duration});}
export function draftProduction(sourceText,options={}){
 sourceText=text(sourceText,2000000,'原稿');const source=sourceText.replaceAll('\r\n','\n'),episodeChunks=[],episodeHeading=/^(?:第[零〇一二三四五六七八九十百\d]+集|EP(?:ISODE)?\s*\d+)\s*[^\n]*$/gim;let match,last=0,lastTitle=options.title||'第 1 集';
 while((match=episodeHeading.exec(source))){if(match.index>last&&source.slice(last,match.index).trim())episodeChunks.push({title:lastTitle,script:source.slice(last,match.index).trim()});lastTitle=match[0].trim();last=match.index+match[0].length;}if(source.slice(last).trim())episodeChunks.push({title:lastTitle,script:source.slice(last).trim()});
 if(!episodeChunks.length)episodeChunks.push({title:lastTitle,script:source.trim()});
 const warnings=['这是按标题和空行拆出的规则草稿，请逐镜头检查画面、对白、顺序和参考；没有调用模型。'];let count=0;
 const episodes=episodeChunks.slice(0,100).map(({title,script})=>{const parts=script.split(/\n\s*\n|\n(?=(?:镜头\s*\d+|第[一二三四五六七八九十百\d]+场|场景\s*\d+|(?:INT|EXT)\.))/i).map(s=>s.trim()).filter(Boolean);const shots=[];for(const part of parts){if(count>=200||shots.length>=300)break;const lines=part.split('\n'),head=/^(?:镜头\s*\d+|第[一二三四五六七八九十百\d]+场|场景\s*\d+|(?:INT|EXT)\.)/i.test(lines[0]),dialogue=lines.filter(x=>/^[^：:\n]{1,20}[：:]\s*[“"「]/.test(x)).join('\n');shots.push({id:uid(),title:head?lines[0].slice(0,120):`镜头 ${String(shots.length+1).padStart(2,'0')}`,description:part,dialogue,camera:'',duration:5,aspectRatio:'16:9',assetNodeIds:[],nodeIds:{}});count++;}return {id:uid(),title,script,shots};});
 if(count>=200||episodeChunks.length>100)warnings.push('自动草稿最多拆出 200 个镜头、100 集；完整原稿仍已保留，其余请手动补充或拆成多张画布。');
 return normalizeProduction({sourceText,style:options.style||'',draftMethod:'rules',draftWarnings:warnings,assets:[],episodes});
}
export function productionAudit(project){
 const production=normalizeProduction(project.production||{}),map=new Map(project.nodes.map(n=>[n.id,n])),issues=[],shots=[],signatureContext={sourceDigest:productionDigest(production.sourceText),scriptDigests:new Map(production.episodes.map(e=>[e.id,productionDigest(e.script)]))};const issue=(code,message,episodeId,shotId,severity='warning')=>issues.push({code,message,episodeId,shotId,severity});
 for(const a of production.assets)if(a.nodeId&&!map.has(a.nodeId))issue('asset_node_missing',`资产「${a.name}」的节点已删除`);else if(!a.nodeId)issue('asset_unbound',`资产「${a.name}」尚未绑定画布素材`,undefined,undefined,'info');
 for(const e of production.episodes){const dialogueLines=e.script.split('\n').filter(line=>/^[^：:\n]{1,20}[：:]\s*[“"「]/.test(line.trim()));for(const line of dialogueLines)if(!e.shots.some(s=>s.dialogue.includes(line.trim())||s.description.includes(line.trim())))issue('dialogue_unassigned',`剧本中的这句明确对白未出现在分镜：${line.trim().slice(0,80)}`,e.id,undefined);if(e.script.trim()&&!e.shots.length)issue('script_without_shots','本集已有剧本，但还没有镜头',e.id,undefined);}
 for(const e of production.episodes)for(const [index,s]of e.shots.entries()){
  if(!s.description.trim())issue('description_missing','尚未填写画面描述',e.id,s.id);
  const bound=s.assetNodeIds.map(id=>map.get(id)).filter(Boolean);for(const id of s.assetNodeIds)if(!map.has(id))issue('reference_missing','关联参考节点已删除，请重新绑定',e.id,s.id,'error');
  if(!bound.some(n=>n.data.kind==='image'||n.data.mime?.startsWith('image/')))issue('image_reference_missing','尚未绑定图像参考；可使用纯文本生成',e.id,s.id,'info');
  const generated=Object.fromEntries(['text','image','video'].map(role=>[role,map.get(s.nodeIds[role])]));
  if(!Object.keys(s.nodeIds).length)issue('not_materialized','尚未放入画布',e.id,s.id,'info');
  else for(const role of ['text','image','video'])if(!generated[role])issue('node_missing',`${{text:'文字',image:'分镜图',video:'视频'}[role]}节点已删除或未创建`,e.id,s.id);
  const signature=productionShotSignature(production,e,s,project,signatureContext),configChanged=!!s.materializedSignature&&signature!==s.materializedSignature;
  if(configChanged)issue('draft_changed','剧本、风格、镜头或参考已修改，需要显式同步到画布',e.id,s.id);
  const nodeChanged=['text','image','video'].some(role=>generated[role]&&s.materializedNodeSignatures?.[role]&&productionNodeSignature(generated[role])!==s.materializedNodeSignatures[role]);
  if(nodeChanged)issue('canvas_changed','画布节点已单独编辑；同步分镜会更新这些提示词',e.id,s.id);
  if(s.duration===0)issue('duration_auto','时长由模型决定；未返回实际时长前无法确定字幕时间',e.id,s.id,'info');
  if(generated.image?.data.result&&(!generated.image.data.productionResultSignature||generated.image.data.productionResultSignature!==signature)&&generated.image.data.productionStale)issue('image_result_stale','分镜已更新，现有图片仍来自旧配置',e.id,s.id);
  if(generated.video?.data.result&&generated.video.data.productionStale)issue('video_result_stale','分镜已更新，现有视频仍来自旧配置',e.id,s.id);
  shots.push({episodeId:e.id,shotId:s.id,index:index+1,configChanged,nodeChanged,status:generated.video?.data.status||'idle',imageStatus:generated.image?.data.status||'idle',materialized:!!generated.text&&!!generated.image&&!!generated.video});
 }
 return {episodes:production.episodes.length,shots:shots.length,assets:production.assets.length,issues,shotStates:shots};
}
export function remapProduction(production,idMap){if(!production)return production;const mapping=idMap instanceof Map?idMap:new Map(Object.entries(idMap||{})),p=normalizeProduction(production);for(const a of p.assets)if(a.nodeId)a.nodeId=mapping.get(a.nodeId)||a.nodeId;for(const e of p.episodes)for(const s of e.shots){s.assetNodeIds=s.assetNodeIds.map(id=>mapping.get(id)||id);for(const role of Object.keys(s.nodeIds))s.nodeIds[role]=mapping.get(s.nodeIds[role])||s.nodeIds[role];delete s.materializedSignature;delete s.materializedNodeSignatures;}return p;}
const escCSV=v=>'"'+String(v??'').replaceAll('"','""')+'"';
const srtTime=n=>{const ms=Math.round(n*1000),hours=Math.floor(ms/3600000),minutes=Math.floor(ms/60000)%60,seconds=Math.floor(ms/1000)%60;return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')},${String(ms%1000).padStart(3,'0')}`;};
export function exportProduction(project,format='markdown',episodeId){
 const p=normalizeProduction(project.production||{}),episodes=p.episodes.filter(e=>!episodeId||e.id===episodeId),map=new Map(project.nodes.map(n=>[n.id,n]));if(episodeId&&!episodes.length)throw Error('分集不存在');if(!['csv','srt','markdown'].includes(format))throw Error('不支持的分镜导出格式');const warnings=[];
 if(format==='csv'){const rows=[['分集','镜号','名称','画面','对白','镜头','时长秒','比例','参考节点','图片','视频']];for(const e of episodes)e.shots.forEach((s,i)=>rows.push([e.title,i+1,s.title,s.description,s.dialogue,s.camera,s.duration||'自动',s.aspectRatio,s.assetNodeIds.join(' / '),map.get(s.nodeIds.image)?.data.result?.url||'',map.get(s.nodeIds.video)?.data.result?.url||'']));return {text:'\uFEFF'+rows.map(row=>row.map(escCSV).join(',')).join('\r\n'),mime:'text/csv;charset=utf-8',extension:'csv',warnings};}
 if(format==='srt'){const rows=[];let cursor=0,unknown=false;for(const e of episodes)for(const s of e.shots){const video=map.get(s.nodeIds.video)?.data,result=video?.productionStale?null:video?.result;const actual=Number(result?.durationSeconds||result?.duration||result?.parameters?.actualDuration),duration=Number.isFinite(actual)&&actual>0?actual:s.duration;if(!duration){unknown=true;warnings.push(`「${e.title} / ${s.title}」为自动时长且尚无实际时长；此镜及后续字幕未导出，请确定时长后重试。`);}if(!unknown&&s.dialogue.trim())rows.push(`${rows.length+1}\n${srtTime(cursor)} --> ${srtTime(cursor+duration)}\n${s.dialogue.trim()}`);if(!unknown)cursor+=duration;}return {text:rows.join('\n\n')+(rows.length?'\n':''),mime:'application/x-subrip;charset=utf-8',extension:'srt',warnings};}
 const rows=[`# ${project.title||'剧本分镜'}`,p.style?`风格：${p.style}`:''];for(const e of episodes){rows.push(`## ${e.title}`);for(const [i,s]of e.shots.entries())rows.push(`### ${i+1}. ${s.title}`,s.description,s.camera?`镜头：${s.camera}`:'',s.dialogue?`对白：${s.dialogue}`:'',`时长：${s.duration||'自动'}${s.duration?' 秒':''} · 比例：${s.aspectRatio}`,s.assetNodeIds.length?`参考节点：${s.assetNodeIds.join('、')}`:'');}return {text:rows.filter(Boolean).join('\n\n')+'\n',mime:'text/markdown;charset=utf-8',extension:'md',warnings};
}
