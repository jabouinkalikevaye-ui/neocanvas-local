// Independent production tools. No model submission or vendor code execution.
const num=(v,lo,hi,label)=>{v=Number(v);if(!Number.isFinite(v)||v<lo||v>hi)throw Error(label+'无效');return v};
const txt=(v,max=20000)=>{if(v==null)return '';if(typeof v!=='string'||v.length>max)throw Error('文本过长或格式无效');return v};
const vec=(v,fallback)=>Array.from({length:3},(_,i)=>num(v?.[i]??fallback[i],-1000,1000,'坐标'));
const uid=()=>globalThis.crypto.randomUUID();
export function normalizeStudio(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('制作工具数据无效');
 const scene=input.scene||{},objects=scene.objects||[],documents=input.documents||[];
 if(!Array.isArray(objects)||objects.length>100||!Array.isArray(documents)||documents.length>100)throw Error('对象或资料数量超限');
 const camera=c=>({position:vec(c?.position,[6,4,9]),target:vec(c?.target,[0,1,0]),fov:num(c?.fov??45,10,120,'视角')});
 const keys=scene.keys||[];if(!Array.isArray(keys)||keys.length>100)throw Error('机位关键帧过多');
 const duration=num(scene.duration??5,.001,60,'运镜时长');
 const result={schemaVersion:1,documents:documents.map(d=>({id:txt(d.id,100)||uid(),name:txt(d.name,120),kind:['knowledge','template'].includes(d.kind)?d.kind:'knowledge',text:txt(d.text,100000),tags:txt(d.tags,300)})),scene:{duration,ratio:['16:9','9:16','1:1'].includes(scene.ratio)?scene.ratio:'16:9',camera:camera(scene.camera),objects:objects.map(o=>({id:txt(o.id,100)||uid(),name:txt(o.name,120),kind:['person','box','sphere','plane'].includes(o.kind)?o.kind:'box',position:vec(o.position,[0,0,0]),rotation:num(o.rotation??0,-360,360,'旋转'),scale:num(o.scale??1,.05,20,'缩放'),color:/^#[0-9a-f]{6}$/i.test(o.color)?o.color:'#bfc8d4'})),keys:keys.map(k=>({time:num(k.time,0,duration,'关键帧时间'),...camera(k)})).sort((a,b)=>a.time-b.time)}};
 for(const a of [result.documents,result.scene.objects])if(new Set(a.map(x=>x.id)).size!==a.length)throw Error('编号重复');
 if(result.scene.keys.some((k,i,a)=>i&&k.time-a[i-1].time<.001))throw Error('关键帧时间重复');return result;
}
export function cameraAt(scene,time){
 const keys=scene.keys||[];if(!keys.length)return scene.camera;
 if(time<=keys[0].time)return keys[0];if(time>=keys.at(-1).time)return keys.at(-1);
 const i=keys.findIndex(k=>k.time>=time),a=keys[i-1],b=keys[i],t=(time-a.time)/(b.time-a.time),mix=(x,y)=>x+(y-x)*t;
 return {position:a.position.map((v,i)=>mix(v,b.position[i])),target:a.target.map((v,i)=>mix(v,b.target[i])),fov:mix(a.fov,b.fov)};
}
export function projectPoint(point,camera,w,h){
 const subtract=(a,b)=>a.map((v,i)=>v-b[i]),norm=a=>{const n=Math.hypot(...a);return n>a.length*1e-9?a.map(v=>v/n):[0,0,-1]},cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
 const f=norm(subtract(camera.target,camera.position)),right=norm(cross(f,Math.abs(f[1])>.999?[0,0,1]:[0,1,0])),up=cross(right,f),p=subtract(point,camera.position),z=dot(p,f);if(z<.05)return null;
 const focal=h/(2*Math.tan(camera.fov*Math.PI/360));return {x:w/2+dot(p,right)*focal/z,y:h/2-dot(p,up)*focal/z,z};
}
export function productionOverview(project,assets=[],jobs=[]){
 const p=project.production||{},shots=(p.episodes||[]).flatMap(e=>e.shots||[]),nodes=new Map(project.nodes.map(n=>[n.id,n])),local=new Set(assets.filter(a=>a.available!==false).map(a=>a.id));
 const complete=role=>shots.filter(s=>{const n=nodes.get(s.nodeIds?.[role]);return n?.data?.result?.assetId&&local.has(n.data.result.assetId)&&!n.data.productionStale}).length;
 const images=complete('image'),videos=complete('video'),ownJobs=jobs.filter(j=>j.projectId===project.id),counts={};for(const j of ownJobs)counts[j.status]=(counts[j.status]||0)+1;
 const ready=shots.filter(s=>['image','video'].some(role=>{const n=nodes.get(s.nodeIds?.[role]);return n?.data?.result?.assetId&&local.has(n.data.result.assetId)&&!n.data.productionStale})).length;
 const checks=[['source','原稿',!!p.sourceText?.trim()],['script','剧本',(p.episodes||[]).some(e=>e.script?.trim())],['shots','分镜',shots.length>0],['entities','角色与场景',(p.assets||[]).length>0],['assets','分镜素材',shots.length>0&&ready===shots.length],['editing','剪辑',(project.editing?.clips||[]).length>0],['export','成片',!!project.editing?.result?.assetId&&local.has(project.editing.result.assetId)&&project.editing.result.revision===project.editing.revision]];
 return {episodes:p.episodes?.length||0,shots:shots.length,characters:(p.assets||[]).filter(a=>a.kind==='character').length,scenes:(p.assets||[]).filter(a=>a.kind==='scene').length,props:(p.assets||[]).filter(a=>a.kind==='prop').length,words:[p.sourceText,...(p.episodes||[]).map(e=>e.script||'')].join('').replace(/\s/g,'').length,images,videos,missingReferences:(p.assets||[]).filter(a=>a.nodeId&&!nodes.has(a.nodeId)).length,jobs:counts,stages:checks.map(([id,label,done])=>({id,label,done})),duration:Math.round(shots.reduce((n,s)=>n+(Number(s.duration)||0),0)*1000)/1000};
}
export function importEntityLibrary(production,input,nodes=[]){
 const list=Array.isArray(input)?input:input?.entities;if(!Array.isArray(list)||list.length>300)throw Error('实体资料应是最多 300 项的 JSON 清单');
 const existing=production.assets||[],validNodes=new Set(nodes.map(n=>n.id)),keys=new Set(existing.map(a=>a.kind+'\0'+a.name.trim())),result=structuredClone(existing);let skipped=0;
 for(const e of list){if(!e||!['character','scene','prop','voice'].includes(e.kind)||!txt(e.name,120).trim())throw Error('实体名称或类型无效');const key=e.kind+'\0'+e.name.trim();if(keys.has(key)){skipped++;continue}keys.add(key);result.push({id:uid(),name:e.name.trim(),kind:e.kind,description:txt(e.description),...(validNodes.has(e.nodeId)?{nodeId:e.nodeId}:{})});}
 if(result.length>300)throw Error('实体资料总数不能超过 300');return {assets:result,added:result.length-existing.length,skipped};
}
export function editProductionShots(production,episodeId,shotId,action,options={}){
 const next=structuredClone(production),episode=next.episodes.find(e=>e.id===episodeId);if(!episode)throw Error('分集不存在');const i=episode.shots.findIndex(s=>s.id===shotId);if(i<0)throw Error('镜头不存在');const shot=episode.shots[i];
 const fresh=s=>{const n={...s,id:uid(),nodeIds:{}};delete n.materializedSignature;delete n.materializedNodeSignatures;return n;};
 if(action==='duplicate')episode.shots.splice(i+1,0,{...fresh(shot),title:shot.title+' · 副本'});
 else if(action==='remove')episode.shots.splice(i,1);
 else if(action==='split'){const at=num(options.at,1,14,'拆分秒数');if(!Number.isInteger(at)||!shot.duration||at>=shot.duration)throw Error('拆分点应为镜头内部的整数秒');episode.shots.splice(i,1,{...fresh(shot),duration:at,title:shot.title+' · 前段'},{...fresh(shot),duration:shot.duration-at,title:shot.title+' · 后段'});}
 else if(action==='merge'){const b=episode.shots[i+1];if(!b)throw Error('没有下一个镜头');if(!shot.duration||!b.duration||shot.duration+b.duration>15||shot.aspectRatio!==b.aspectRatio)throw Error('合并镜头需同画幅、确定时长且合计不超过 15 秒');episode.shots.splice(i,2,{...fresh(shot),duration:shot.duration+b.duration,title:shot.title+' / '+b.title,description:[shot.description,b.description].filter(Boolean).join('\n'),camera:[shot.camera,b.camera].filter(Boolean).join('\n'),dialogue:[shot.dialogue,b.dialogue].filter(Boolean).join('\n'),assetNodeIds:[...new Set([...shot.assetNodeIds,...b.assetNodeIds])]});}
 else throw Error('未知镜头操作');return next;
}
