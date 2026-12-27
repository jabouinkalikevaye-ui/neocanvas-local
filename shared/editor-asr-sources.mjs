import {editorTransitionOverlap,editorTotalDuration} from './editor-timing.mjs';
import {editorAudioDuration} from './editor-audio.mjs';

export function editorAsrSources(doc, assets, durations={}) {
 const total=editorTotalDuration(doc.clips), find=id=>assets.find(a=>a.id===id&&a.available!==false), out=[];
 const add=(key,asset,c,sourceStart,duration,speed,at,label)=>{
   duration=Math.min(duration,180,(total-at)*speed);
   if(asset&&/^(audio|video)\//.test(asset.mime||'')&&duration>0&&at>=0&&at<total)out.push({key,label:`${label} · ${asset.displayName||asset.name} · ${at.toFixed(2)} 秒`,assetId:asset.id,sourceStart,duration,speed,at});
 };
 let at=0;
 doc.clips.forEach((c,i)=>{at-=editorTransitionOverlap(doc.clips[i-1],c);add('main:'+c.id,find(c.assetId),c,c.start,c.end-c.start,c.speed||1,at,'主画面');at+=(c.end-c.start)/(c.speed||1)});
 (doc.overlays||[]).forEach(c=>add('overlay:'+c.id,find(c.assetId),c,c.start,c.end-c.start,c.speed||1,c.at,'叠加画面'));
 (doc.audio||[]).forEach(c=>add('audio:'+c.id,find(c.assetId),c,c.sourceStart||0,editorAudioDuration(c,durations[c.assetId]),1,c.start,'音频'));
 return out;
}
