import {editorAudioDuration} from './editor-audio.mjs';
import {editorTotalDuration,editorTransitionOverlap,OVERLAP_TRANSITIONS} from './editor-timing.mjs';

// Main-track start times include overlap: the transition belongs to the incoming clip.
export function locateEditorItem(doc,id,durations={}) {
 let at=0;
 for(const [index,c] of doc.clips.entries()) {at-=editorTransitionOverlap(doc.clips[index-1],c);const end=at+(c.end-c.start)/c.speed;if(c.id===id)return {kind:'clips',index,item:c,at,end};at=end;}
 for(const [index,c] of (doc.overlays||[]).entries())if(c.id===id)return {kind:'overlays',index,item:c,at:c.at,end:c.at+(c.end-c.start)/c.speed};
 for(const [index,c] of doc.subtitles.entries())if(c.id===id)return {kind:'subtitles',index,item:c,at:c.start,end:c.end};
 for(const [index,c] of doc.audio.entries())if(c.id===id)return {kind:'audio',index,item:c,at:c.start,end:c.start+editorAudioDuration(c,durations[c.assetId])};
 return null;
}
export function editorItemTrackId(doc,id,durations={}) {const x=locateEditorItem(doc,id,durations);return !x?null:x.kind==='clips'?'main':x.kind==='overlays'?'overlay'+x.item.layer:x.kind==='subtitles'?'subtitle':'audio';}

function ensureMainSafe(doc){
 const total=editorTotalDuration(doc.clips);
 if((doc.overlays||[]).some(c=>c.at+(c.end-c.start)/c.speed>total+.0001))throw Error('操作后叠加片段会超出主轨，请先调整叠加片段');
 for(let i=1;i<doc.clips.length;i++)if(OVERLAP_TRANSITIONS.includes(doc.clips[i].transition)&&editorTransitionOverlap(doc.clips[i-1],doc.clips[i])<.08)throw Error('转场两侧片段太短，请先调整转场');
}

// Mutates a draft. split keeps both portions, trim-left/right keep one side.
export function editEditorItem(doc,id,playhead,action,{durations={},newId=()=>crypto.randomUUID()}={}){
 const source=locateEditorItem(doc,id,durations);
 if(!source)throw Error('请先选择时间线片段');
 if(action==='delete'){
  const result=structuredClone(doc);result[source.kind].splice(source.index,1);if(source.kind==='clips')ensureMainSafe(result);
  doc[source.kind]=result[source.kind];return null;
 }
 const {kind,index,item:c,at,end}=source;
 if(!['split','trim-left','trim-right'].includes(action))throw Error('不支持的时间线操作');
 if(!Number.isFinite(playhead)||playhead<=at+.05||playhead>=end-.05)throw Error('请把播放头移到所选片段内部');
 if(kind==='audio'&&(!Number.isFinite(end)||end<=at))throw Error('音频时长尚未读取完成');
 const left={...c},right={...c,id:newId()};
 if(kind==='subtitles'){left.end=playhead;right.start=playhead;}
 else if(kind==='audio'){
  const split=(c.sourceStart||0)+(playhead-at),sourceEnd=c.sourceEnd??durations[c.assetId];
  if(!Number.isFinite(sourceEnd))throw Error('音频时长尚未读取完成');
  left.sourceEnd=split;right.sourceStart=split;right.sourceEnd=sourceEnd;right.start=playhead;
  const leftDuration=split-(c.sourceStart||0),rightDuration=sourceEnd-split;
  left.fadeIn=Math.min(c.fadeIn||0,leftDuration);left.fadeOut=0;right.fadeIn=0;right.fadeOut=Math.min(c.fadeOut||0,rightDuration);
 } else {const split=c.start+(playhead-at)*c.speed;left.end=split;right.start=split;if(kind==='overlays')right.at=playhead;else right.transition='cut';}
 const selected=action==='trim-left'?right: left;
 if(action==='trim-left')selected.id=c.id;
 const result=structuredClone(doc);result[kind].splice(index,1,...(action==='split'?[left,right]:[selected]));
 if(kind==='clips')ensureMainSafe(result);
 if(result.clips.length>40||result.overlays?.length>40||result.subtitles.length>100||result.audio.length>12)throw Error('片段数量已达上限');
 doc[kind]=result[kind];return action==='split'?right.id:selected.id;
}
