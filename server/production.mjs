import {randomUUID} from 'node:crypto';
import {applyOperations} from './domain.mjs';
import {normalizeProduction,productionShotSignature,productionNodeSignature,productionDigest} from '../shared/production.mjs';

const token=(name,id)=>`@【${String(name||'参考').replace(/[@＠【】\r\n]/g,' ').trim().slice(0,50)} · ${id.slice(0,6)}】`;
const isImageReference=n=>n.data.kind==='image'||n.data.kind==='text'||n.data.kind==='note'||n.data.kind==='media'&&String(n.data.mime||'').startsWith('image/');
const owned=(n,episodeId,shotId,role)=>n?.data.productionEpisodeId===episodeId&&n.data.productionShotId===shotId&&n.data.productionRole===role&&n.data.kind===role;
export function materializeProduction(project,episodeId,shotIds){
 const production=normalizeProduction(project.production||{}),episode=production.episodes.find(e=>e.id===episodeId);if(!episode)throw Error('分集不存在');
 if(shotIds!==undefined&&(!Array.isArray(shotIds)||shotIds.some(id=>typeof id!=='string')))throw Error('镜头清单无效');
 const requested=new Set(shotIds||episode.shots.map(s=>s.id));if([...requested].some(id=>!episode.shots.some(s=>s.id===id)))throw Error('镜头不属于此分集');const selected=episode.shots.filter(s=>requested.has(s.id));if(!selected.length)throw Error('请先选择需要放入画布的镜头');if(selected.length>60)throw Error('单次最多同步 60 个镜头，请分批选择');
 const operations=[],createdNodeIds=[],updatedNodeIds=[],warnings=[],map=new Map(project.nodes.map(n=>[n.id,n])),startX=project.nodes.length?Math.max(...project.nodes.map(n=>n.position.x+(n.width||310)))+160:80,signatureContext={sourceDigest:productionDigest(production.sourceText),scriptDigests:new Map([[episode.id,productionDigest(episode.script)]])};
 for(const shot of selected){
  const index=episode.shots.indexOf(shot),signature=productionShotSignature(production,episode,shot,project,signatureContext),assets=shot.assetNodeIds.map(id=>map.get(id));
  if(assets.some(n=>!n))throw Error(`「${shot.title}」的参考节点已删除，请先重新绑定`);if(assets.some(n=>n.data.kind==='group'))throw Error('不能将整个分组作为生成参考，请选择分组内的素材');
  const ids={},existing={};for(const role of ['text','image','video']){const candidate=map.get(shot.nodeIds[role]);if(candidate&&!owned(candidate,episode.id,shot.id,role))warnings.push(`「${shot.title}」的${role}关联不是此镜头创建的节点，已另建，原节点保留。`);existing[role]=owned(candidate,episode.id,shot.id,role)?candidate:null;ids[role]=existing[role]?.id||randomUUID();}
  // An asset cannot reference the very generation node receiving that asset.
  if(assets.some(n=>Object.values(ids).includes(n.id)))throw Error('镜头不能将自己的文字、分镜图或视频作为循环参考');
  const definitions=production.assets.filter(a=>shot.assetNodeIds.includes(a.nodeId)).map(a=>`【${a.name||'未命名资产'}】${a.description}`).join('\n');
  const content=[production.style&&`【全片风格】\n${production.style}`,`【${episode.title} / ${shot.title||`镜头 ${index+1}`}】`,shot.description&&`【画面】\n${shot.description}`,shot.camera&&`【镜头设计】\n${shot.camera}`,shot.dialogue&&`【对白】\n${shot.dialogue}`,definitions&&`【角色场景设定】\n${definitions}`].filter(Boolean).join('\n\n');
  const textToken=token(shot.title||'镜头说明',ids.text),imageToken=token('本镜头分镜图',ids.image),imageAssets=assets.filter(isImageReference),videoAssets=assets;
  const bindings=refs=>refs.map(n=>({nodeId:n.id,token:token(n.data.title,n.id)}));
  const imageBindings=[{nodeId:ids.text,token:textToken},...bindings(imageAssets)],videoBindings=[{nodeId:ids.text,token:textToken},{nodeId:ids.image,token:imageToken},...bindings(videoAssets)];
  const imagePrompt=[`根据${textToken}绘制此镜头的分镜图。`,imageAssets.length?`参考 ${bindings(imageAssets).map(m=>m.token).join('、')}，保持角色外观、场景和道具一致。`:'',`画幅 ${shot.aspectRatio}。只输出画面，不添加说明文字或无关标识。`].filter(Boolean).join('\n');
  const videoPrompt=[`根据${textToken}，以${imageToken}作为本镜头的视觉依据生成视频。`,videoAssets.length?`参考 ${bindings(videoAssets).map(m=>m.token).join('、')}，保持主体和环境连续。`:'',shot.dialogue?`对白内容：${shot.dialogue}`:'',shot.camera?`镜头动作：${shot.camera}`:'',`画幅 ${shot.aspectRatio}；${shot.duration?`时长 ${shot.duration} 秒`:'时长由模型决定'}。`].filter(Boolean).join('\n');
  const data={text:{title:`${String(index+1).padStart(2,'0')} / ${shot.title||'镜头说明'}`,referenceOnly:true,prompt:'',content},image:{title:`${String(index+1).padStart(2,'0')} / 分镜图`,prompt:imagePrompt,promptMentions:imageBindings,aspectRatio:shot.aspectRatio},video:{title:`${String(index+1).padStart(2,'0')} / 视频`,prompt:videoPrompt,promptMentions:videoBindings,aspectRatio:shot.aspectRatio,duration:shot.duration}};
  for(const [column,role]of ['text','image','video'].entries()){
   const old=existing[role],patch={...data[role],productionEpisodeId:episode.id,productionShotId:shot.id,productionRole:role,productionSignature:signature};
   if(old){const changed=productionNodeSignature({...old,data:{...old.data,...patch}})!==productionNodeSignature(old);patch.productionStale=!!old.data.productionStale||!!old.data.result&&(changed||old.data.productionSignature!==signature);operations.push({type:'update-node',id:ids[role],data:patch});updatedNodeIds.push(ids[role]);}
   else {patch.productionStale=false;operations.push({type:'add-node',id:ids[role],kind:role,position:{x:startX+column*410,y:80+index*560},data:patch});createdNodeIds.push(ids[role]);}
  }
  const edge=(source,target)=>operations.push({type:'add-edge',source,target});edge(ids.text,ids.image);edge(ids.text,ids.video);edge(ids.image,ids.video);imageAssets.forEach(n=>edge(n.id,ids.image));videoAssets.forEach(n=>edge(n.id,ids.video));
  // Remove only obsolete reference edges previously owned by this shot. Other
  // manually drawn edges are retained, including independent user references.
  for(const role of ['image','video']){const old=existing[role];if(!old)continue;const previous=new Set((old.data.productionReferenceIds||[])),next=new Set((role==='image'?imageBindings:videoBindings).map(m=>m.nodeId)),removed=project.edges.filter(e=>e.target===old.id&&previous.has(e.source)&&!next.has(e.source));if(removed.length)operations.push({type:'remove-edges',ids:removed.map(e=>e.id)});operations.push({type:'update-node',id:old.id,data:{productionReferenceIds:[...next]}});}
  // New nodes need the same ownership list for subsequent explicit syncs.
  for(const role of ['image','video'])if(!existing[role])operations.find(op=>op.type==='add-node'&&op.id===ids[role]).data.productionReferenceIds=(role==='image'?imageBindings:videoBindings).map(m=>m.nodeId);
  shot.nodeIds=ids;shot.materializedSignature=signature;
 }
 if(operations.length>1000)throw Error('本次参考连接过多，请减少同时同步的镜头数');
 const preview=applyOperations(project,operations);for(const shot of selected)shot.materializedNodeSignatures=Object.fromEntries(['text','image','video'].map(role=>[role,productionNodeSignature(preview.nodes.find(n=>n.id===shot.nodeIds[role]))]));
 return {operations,production,createdNodeIds,updatedNodeIds,warnings};
}
