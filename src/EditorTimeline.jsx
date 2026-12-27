import {positionAt} from '../shared/editor-keyframes.mjs';
import {textStyles,textStyleCss,textAnimationPosition} from '../shared/editor-text-presets.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {Lock,Unlock,Eye,EyeOff,Volume2,VolumeX} from 'lucide-react';
import {trackState,trackAudible} from '../shared/editor-tracks.mjs';
import './editor-tracks.css';
import {snapEditorTime,moveEditorRange} from '../shared/editor-timeline.mjs';
import {editorAudioDuration,editorAudioState} from '../shared/editor-audio.mjs';
import {editorTransitionOverlap,editorTotalDuration} from '../shared/editor-timing.mjs';
import {EditorTransitionPreview} from './EditorTransitionPreview.jsx';
import {EditorTimelineDisplay,EditorWaveform} from './EditorTimelineDisplay.jsx';
export function clipPositions(clips){let time=0;return clips.map((c,i)=>{time-=editorTransitionOverlap(clips[i-1],c);const at=time;time+=(c.end-c.start)/c.speed;return {...c,at,duration:(c.end-c.start)/c.speed};});}
function frameAt(clip,time){return Math.max(clip.start,Math.min(clip.end-.02,clip.start+Math.max(0,time-clip.at)*clip.speed));}
function Layer({clip,asset,time,playing,overlay=false,filter,audioGain=1,visible=true}){const ref=useRef();useEffect(()=>{const el=ref.current;if(!el||!asset?.mime?.startsWith('video/'))return;const sync=()=>{const t=frameAt(clip,time);if(Math.abs(el.currentTime-t)>.18)try{el.currentTime=t}catch{};el.playbackRate=clip.speed;el.volume=Math.max(0,Math.min(1,audioGain*(clip.volume??1)));if(playing){if(el.paused)el.play().catch(()=>{});}else if(!el.paused)el.pause();};if(el.readyState)sync();else el.addEventListener('loadedmetadata',sync,{once:true});return()=>el.removeEventListener('loadedmetadata',sync)},[time,clip,asset,playing,audioGain]);if(!asset)return null;const pos=positionAt(clip,frameAt(clip,time));const style={position:'absolute',width:(clip.scale??1)*100+'%',height:(clip.scale??1)*100+'%',left:(50+pos.x)+'%',top:(50+pos.y)+'%',transform:`translate(-50%,-50%) rotate(${clip.rotation||0}deg)`,opacity:clip.opacity??1,visibility:visible?'visible':'hidden',objectFit:'contain',clipPath:clip.mask==='rect'?'inset(10% 10%)':clip.mask==='ellipse'?'ellipse(45% 45% at 50% 50%)':undefined,filter:`${filter||''} brightness(${1+(clip.brightness??0)}) contrast(${clip.contrast??1}) saturate(${clip.saturation??1})`};return asset.mime.startsWith('image/')?<img src={asset.url} alt={overlay?'叠加画面':'时间线画面'} style={style}/>:<video ref={ref} src={asset.url} preload="auto" playsInline style={style}/>;}
function AudioLayer({clip,asset,time,playing}){
 const ref=useRef();
 useEffect(()=>{
  const el=ref.current;if(!el||!asset)return;
  const sync=()=>{
   const state=editorAudioState(clip,time,Number.isFinite(el.duration)?el.duration:undefined);
   el.volume=Math.min(1,state.gain);
   if(Math.abs(el.currentTime-state.sourceTime)>.18)try{el.currentTime=state.sourceTime}catch{}
   if(playing&&state.active){if(el.paused)el.play().catch(()=>{});}else if(!el.paused)el.pause();
  };
  if(el.readyState)sync();else el.addEventListener('loadedmetadata',sync,{once:true});
  return()=>el.removeEventListener('loadedmetadata',sync);
 },[time,clip,asset,playing]);
 return asset?<audio ref={ref} src={asset.url} preload="auto" style={{display:'none'}}/>:null;
}
export function EditorPreview({doc,assets,time,playing,setPlaying,setTime,total,effects}){const clips=clipPositions(doc.clips),active=(doc.overlays||[]).filter(c=>time>=c.at&&time<c.at+(c.end-c.start)/c.speed).sort((a,b)=>a.layer-b.layer),find=id=>assets.find(a=>a.id===id);useEffect(()=>{if(!playing)return;let start=performance.now(),origin=time,raf;const tick=now=>{const next=origin+(now-start)/1000;if(next>=total){setTime(total);setPlaying(false);return;}setTime(next);raf=requestAnimationFrame(tick)};raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf)},[playing,total]);return <><div className="editor-composite" style={{aspectRatio:doc.ratio.replace(':','/')}}>{<EditorTransitionPreview clips={clips} time={time} renderLayer={(clip,audioGain)=><Layer clip={clip} asset={find(clip.assetId)} time={time} playing={playing} audioGain={audioGain*(trackAudible(doc,'main')?1:0)} visible={!trackState(doc,'main').hidden} filter={effects.find(x=>x.id===clip.effect)?.filter}/>} />}{active.map(c=><Layer key={c.id} clip={c} asset={find(c.assetId)} time={time} playing={playing} audioGain={trackAudible(doc,'overlay'+c.layer)?1:0} visible={!trackState(doc,'overlay'+c.layer).hidden} overlay/>)}{doc.audio.filter(()=>trackAudible(doc,'audio')).map(c=><AudioLayer key={c.id} clip={c} asset={find(c.assetId)} time={time} playing={playing}/>)}{doc.subtitles.filter(s=>!trackState(doc,'subtitle').hidden&&s.text&&time>=s.start&&time<s.end).map(s=>{const style=textStyles.find(x=>x.id===s.style),motion=textAnimationPosition(s.style,time-s.start);return <span className={'editor-preview-caption '+(s.style||'classic')} style={style?{...textStyleCss(style),...(style.group==='文字模板'?{top:(50+motion.y)+'%',left:(5+motion.x)+'%',right:'auto',width:'90%',opacity:motion.opacity,bottom:'auto',transform:'translateY(-50%)'}:{})}:undefined} key={s.id}>{s.text}</span>})}</div><div className="editor-preview-controls"><button type="button" aria-label={playing?'暂停预览':'播放预览'} onClick={()=>{if(time>=total)setTime(0);setPlaying(!playing)}} disabled={!total}>{playing?'❚❚':'▶'}</button><input aria-label="预览播放头" type="range" min="0" max={Math.max(.01,total)} step={1/([24,25,30,60].includes(Number(doc.exportSettings?.fps))?Number(doc.exportSettings.fps):25)} value={Math.min(time,total)} onChange={e=>{setPlaying(false);setTime(Number(e.target.value))}}/><span>{time.toFixed(2)} / {total.toFixed(2)} 秒</span></div><small className="editor-preview-note">叠化、闪黑、闪白及淡入淡出可预览；其他转场、字幕样式和大于 1 的音量以导出成片为准。</small></>}
export function EditorTimeline({doc,total,assets,audioDurations,onDropAsset,selected,onSelect,onEdit,time,onSeek}) {
 const surface=useRef(), [snapping,setSnapping]=useState(true), [snapActive,setSnapActive]=useState(false),[zoom,setZoom]=useState(70),[trackHeight,setTrackHeight]=useState(32),[waveform,setWaveform]=useState('medium');
 const clips=clipPositions(doc.clips), width=Math.max(900,total*zoom), scale=zoom;
 const fps=[24,25,30,60].includes(Number(doc.exportSettings?.fps))?Number(doc.exportSettings.fps):25;
 const frame=1/fps;
 const pointsFor=id=>[
  0,total,time,
  ...clips.filter(c=>c.id!==id).flatMap(c=>[c.at,c.at+c.duration]),
  ...(doc.overlays||[]).filter(c=>c.id!==id).flatMap(c=>[c.at,c.at+(c.end-c.start)/c.speed]),
  ...doc.subtitles.filter(c=>c.id!==id).flatMap(c=>[c.start,c.end]),
  ...doc.audio.filter(c=>c.id!==id).flatMap(c=>[c.start,c.start+editorAudioDuration(c,audioDurations?.[c.assetId])])
 ];
 const snap=(value,id,min,max,event)=>{
  const result=snapEditorTime(value,pointsFor(id),{scale,enabled:snapping&&!event?.altKey,min,max,fps});
  setSnapActive(result.snapped);return result.time;
 };
 const listen=(move,finish)=>{
  const stop=e=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',cancel);setSnapActive(false);finish?.(e)};
  const cancel=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',cancel);setSnapActive(false)};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',cancel);
 };
 const begin=(event,clip,mode)=>{
  if(event.button!==0)return;event.preventDefault();event.stopPropagation();onSelect(clip.id);if(trackState(doc,'overlay'+clip.layer).locked)return;
  const initial=event.clientX,at=clip.at,end=clip.end,gesture=crypto.randomUUID(),length=(clip.end-clip.start)/clip.speed,source=assets.find(a=>a.id===clip.assetId),sourceMax=source?.mime?.startsWith('image/')?Math.min(36000,clip.start+120):(audioDurations?.[clip.assetId]??end);
  const move=e=>{const delta=(e.clientX-initial)/scale;
   if(mode==='move'){
    const result=moveEditorRange(at+delta,length,pointsFor(clip.id),{scale,enabled:snapping&&!e.altKey,max:total,fps});setSnapActive(result.snapped);
    onEdit(d=>{const c=(d.overlays||[]).find(o=>o.id===clip.id);if(c)c.at=result.time},gesture);
   }else if(mode==='left'){
    const edge=snap(at+delta,clip.id,Math.max(0,at-clip.start/clip.speed),at+length-frame,e);
    onEdit(d=>{const c=(d.overlays||[]).find(o=>o.id===clip.id);if(c){c.at=edge;c.start=Math.max(0,clip.start+(edge-at)*clip.speed)}},gesture);
   }else{
    const edge=snap(at+length+delta,clip.id,at+frame,Math.min(total,at+(sourceMax-clip.start)/clip.speed),e),next=Math.max(clip.start+frame*clip.speed,clip.start+(edge-at)*clip.speed);
    onEdit(d=>{const c=(d.overlays||[]).find(o=>o.id===clip.id);if(c)c.end=Math.min(sourceMax,next)},gesture);
   }
  };listen(move);
 };
 const beginMain=(event,clip,mode)=>{
  if(event.button!==0)return;event.preventDefault();event.stopPropagation();onSelect(clip.id);if(trackState(doc,'main').locked)return;
  const initial=event.clientX,originalStart=clip.start,originalEnd=clip.end,gesture=crypto.randomUUID(),source=assets.find(a=>a.id===clip.assetId),sourceMax=source?.mime.startsWith('image/')?Math.min(36000,originalStart+120):audioDurations?.[clip.assetId]??originalEnd;let changed=false;
  const move=e=>{const delta=(e.clientX-initial)/scale;if(Math.abs(e.clientX-initial)>3)changed=true;if(mode==='move')return;
   // Main clips remain adjacent. Check overlays before accepting a trim that shortens the project.
   const frameDelta=Math.round(delta*fps)/fps*clip.speed;
   const value=(mode==='left'?originalStart:originalEnd)+frameDelta;
   onEdit(d=>{const c=d.clips.find(x=>x.id===clip.id);if(!c)return;const oldStart=c.start,oldEnd=c.end;
    if(mode==='left')c.start=Math.max(0,Math.min(originalEnd-frame*clip.speed,value));
    else c.end=Math.max(originalStart+frame*clip.speed,Math.min(sourceMax,value));
    if((d.overlays||[]).some(o=>o.at+(o.end-o.start)/o.speed>editorTotalDuration(d.clips)+.0001)){c.start=oldStart;c.end=oldEnd;}
   },gesture);
  };
  listen(move,e=>{if(mode==='move'&&changed){const destination=clip.at+clip.duration/2+(e.clientX-initial)/scale,others=clips.filter(x=>x.id!==clip.id),index=others.filter(x=>x.at+x.duration/2<destination).length;onEdit(d=>{const old=d.clips.findIndex(c=>c.id===clip.id);if(old<0)return;const [item]=d.clips.splice(old,1);d.clips.splice(index,0,item);});}});
 };
 const beginAux=(event,clip,kind,mode='move')=>{
  if(event.button!==0)return;event.preventDefault();event.stopPropagation();onSelect(clip.id);if(trackState(doc,kind==='subtitle'?'subtitle':'audio').locked)return;
  const initial=event.clientX,start=clip.start,end=clip.end,length=kind==='subtitle'?end-start:Math.min(editorAudioDuration(clip,audioDurations?.[clip.assetId])||frame,Math.max(frame,total-start)),gesture=crypto.randomUUID();
  const move=e=>{const delta=(e.clientX-initial)/scale;let next;
   if(mode==='move'&&kind==='audio'){next=snap(start+delta,clip.id,0,Math.max(0,total-frame),e);}
   else if(mode==='move'){const result=moveEditorRange(start+delta,length,pointsFor(clip.id),{scale,enabled:snapping&&!e.altKey,max:total,fps});setSnapActive(result.snapped);next=result.time;}
   else next=snap((mode==='left'?start:end)+delta,clip.id,mode==='left'?0:start+frame,mode==='left'?end-frame:total,e);
   onEdit(d=>{const item=(kind==='subtitle'?d.subtitles:d.audio).find(x=>x.id===clip.id);if(!item)return;
    if(mode==='move'){item.start=next;if(kind==='subtitle')item.end=Math.min(total,next+length);}
    else if(mode==='left')item.start=next;else item.end=next;
   },gesture);
  };listen(move);
 };
 const beginAudioTrim=(event,clip,mode)=>{
  if(event.button!==0)return;event.preventDefault();event.stopPropagation();onSelect(clip.id);if(trackState(doc,'audio').locked)return;
  const duration=Number(audioDurations?.[clip.assetId]);
  if(!Number.isFinite(duration)||duration<=0)return;
  const initial=event.clientX,originalStart=clip.start,sourceStart=Math.max(0,Number(clip.sourceStart)||0),sourceEnd=clip.sourceEnd==null?duration:Math.min(duration,Number(clip.sourceEnd));
  const minLength=Math.ceil(.05*fps)/fps, visibleEnd=Math.min(total,originalStart+sourceEnd-sourceStart),gesture=crypto.randomUUID();
  if(!(sourceEnd>sourceStart)||visibleEnd<=originalStart)return;
  const move=e=>{
   const delta=(e.clientX-initial)/scale;
   if(mode==='left'){
    // Moving the left edge changes timeline and source start together, so
    // the audio at every unchanged timeline position remains identical.
    const edge=snap(originalStart+delta,clip.id,Math.max(0,originalStart-sourceStart),visibleEnd-minLength,e);
    const nextSourceStart=Math.max(0,sourceStart+(edge-originalStart));
    onEdit(d=>{const c=d.audio.find(x=>x.id===clip.id);if(!c)return;c.start=edge;c.sourceStart=nextSourceStart;const len=sourceEnd-nextSourceStart;c.fadeIn=Math.min(Number(c.fadeIn)||0,len);c.fadeOut=Math.min(Number(c.fadeOut)||0,len)},gesture);
   }else{
    const edge=snap(visibleEnd+delta,clip.id,originalStart+minLength,Math.min(total,originalStart+duration-sourceStart),e);
    const nextSourceEnd=Math.min(duration,sourceStart+edge-originalStart);
    onEdit(d=>{const c=d.audio.find(x=>x.id===clip.id);if(!c)return;c.sourceEnd=nextSourceEnd;const len=nextSourceEnd-sourceStart;c.fadeIn=Math.min(Number(c.fadeIn)||0,len);c.fadeOut=Math.min(Number(c.fadeOut)||0,len)},gesture);
   }
  };listen(move);
 };
 const beginSeek=event=>{if(event.button!==0)return;event.preventDefault();event.stopPropagation();const ruler=surface.current?.querySelector('.editor-ruler');if(!ruler)return;const seek=e=>{const r=ruler.getBoundingClientRect();onSeek(snapEditorTime((e.clientX-r.left-100)/scale,[],{min:0,max:total,fps}).time)};seek(event);listen(seek);};
 const names=id=>assets.find(a=>a.id===id)?.name||'素材不存在';
 const ticks=Array.from({length:Math.min(181,Math.floor(total)+1)},(_,i)=>i);
 const trackLabel=(id,label,hasVisual=true,hasAudio=false)=>{const state=trackState(doc,id),toggle=key=>onEdit(d=>{d.trackStates||={};d.trackStates[id]||={};d.trackStates[id][key]=!trackState(d,id)[key]});return <span className="editor-track-label editor-track-controls"><span title={label}>{label}</span><button type="button" aria-label={(state.locked?'解锁':'锁定')+label} aria-pressed={!!state.locked} onClick={()=>toggle('locked')}>{state.locked?<Lock size={12}/>:<Unlock size={12}/>}</button>{hasVisual&&<button type="button" aria-label={(state.hidden?'显示':'隐藏')+label} aria-pressed={!!state.hidden} onClick={()=>toggle('hidden')}>{state.hidden?<EyeOff size={12}/>:<Eye size={12}/>}</button>}{hasAudio&&<><button type="button" aria-label={(state.muted?'取消静音':'静音')+label} aria-pressed={!!state.muted} onClick={()=>toggle('muted')}>{state.muted?<VolumeX size={12}/>:<Volume2 size={12}/>}</button><button type="button" aria-label={(state.solo?'取消独奏':'独奏')+label} aria-pressed={!!state.solo} onClick={()=>toggle('solo')}>S</button></>}</span>};
 const dropProps=lane=>({onDragOver:e=>{if([...e.dataTransfer.types].includes('application/x-neocanvas-editor-asset')){e.preventDefault();e.dataTransfer.dropEffect='copy';}},onDrop:e=>{const id=e.dataTransfer.getData('application/x-neocanvas-editor-asset');if(!id)return;if(trackState(doc,lane==='main'?'main':lane==='audio'?'audio':'overlay'+lane).locked){e.preventDefault();e.stopPropagation();return;}e.preventDefault();e.stopPropagation();const rect=e.currentTarget.getBoundingClientRect(),at=Math.max(0,Math.min(total,(e.clientX-rect.left-100)/scale));onDropAsset(id,lane,at);}});
 return <><div className="editor-snap-bar"><button type="button" aria-pressed={snapping} onClick={()=>setSnapping(v=>!v)} title="拖动时吸附播放头和片段边缘；按住 Alt 暂时关闭">{snapping?'● 自动吸附已开启':'○ 自动吸附已关闭'}</button><span>{snapActive?'已吸附':'按住 Alt 暂时关闭吸附'} · {fps} 帧/秒</span></div><EditorTimelineDisplay zoom={zoom} setZoom={setZoom} trackHeight={trackHeight} setTrackHeight={setTrackHeight} waveform={waveform} setWaveform={setWaveform}/><div className="editor-timeline-scroll"><div className="editor-timeline-surface" ref={surface} style={{width:width+100,'--editor-track-height':trackHeight+'px'}}>
  <div className="editor-ruler" onPointerDown={beginSeek}><span className="editor-track-label">时间</span>{ticks.map(i=><span className="editor-tick" key={i} style={{left:100+i*scale}}>{i.toFixed(0)}s</span>)}</div>
  <div className="editor-playhead" role="slider" aria-label="时间线播放头" aria-valuemin={0} aria-valuemax={total} aria-valuenow={time} tabIndex={0} onPointerDown={beginSeek} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();onSeek(Math.max(0,Math.min(total,time+(e.key==='ArrowLeft'?-frame:frame))))}}} style={{left:100+time*scale}}/>
  <div className="editor-lane" {...dropProps('main')}>{trackLabel('main','主画面',true,true)}{clips.map(c=><button type="button" key={c.id} aria-label={'主轨片段 '+names(c.assetId)} className={'editor-timeline-clip editor-main-clip '+(selected===c.id?'selected':'')} style={{left:100+c.at*scale,width:Math.max(8,c.duration*scale)}} title={names(c.assetId)+' · 拖动排序，两端裁剪'} onPointerDown={e=>beginMain(e,c,'move')} onClick={()=>onSelect(c.id)}>{assets.find(a=>a.id===c.assetId)?.mime?.startsWith('video/')&&<EditorWaveform asset={assets.find(a=>a.id===c.assetId)} clip={{sourceStart:c.start,sourceEnd:c.end}} visibleDuration={c.end-c.start} waveform={waveform} silentFailure label="视频音频波形"/>}<span className="editor-trim editor-trim-left" title="拖动裁剪起点" onPointerDown={e=>beginMain(e,c,'left')}/><span className="editor-audio-name">{names(c.assetId)}</span><span className="editor-trim" title="拖动裁剪终点" onPointerDown={e=>beginMain(e,c,'right')}/></button>)}</div>
  {[1,2,3,4].map(layer=><div className="editor-lane" key={layer} {...dropProps(layer)}>{trackLabel('overlay'+layer,'叠加 '+layer,true,true)}{(doc.overlays||[]).filter(c=>c.layer===layer).map(c=><div role="button" tabIndex={0} aria-label={'叠加片段 '+names(c.assetId)} key={c.id} className={'editor-timeline-clip overlay '+(selected===c.id?'selected':'')} style={{left:100+c.at*scale,width:Math.max(8,(c.end-c.start)/c.speed*scale)}} onPointerDown={e=>begin(e,c,'move')} onKeyDown={e=>{if(e.key==='Enter')onSelect(c.id)}}>{assets.find(a=>a.id===c.assetId)?.mime?.startsWith('video/')&&<EditorWaveform asset={assets.find(a=>a.id===c.assetId)} clip={{sourceStart:c.start,sourceEnd:c.end}} visibleDuration={c.end-c.start} waveform={waveform} silentFailure label="视频音频波形"/>}<span className="editor-audio-name">{names(c.assetId)}</span><span className="editor-trim editor-trim-left" title="拖动裁剪起点" onPointerDown={e=>begin(e,c,'left')}/><span className="editor-trim" title="拖动裁剪终点" onPointerDown={e=>begin(e,c,'end')}/></div>)}</div>)}
  <div className="editor-lane">{trackLabel('subtitle','字幕',true,false)}{doc.subtitles.map(c=><div key={c.id} className={'editor-timeline-clip subtitle '+(selected===c.id?'selected':'')} onPointerDown={e=>beginAux(e,c,'subtitle')} title="拖动调整字幕时间，两端调整长度" style={{left:100+c.start*scale,width:Math.max(8,(c.end-c.start)*scale)}}><span className="editor-trim editor-trim-left" title="拖动字幕起点" onPointerDown={e=>beginAux(e,c,'subtitle','left')}/>{c.text||'字幕'}<span className="editor-trim" title="拖动字幕终点" onPointerDown={e=>beginAux(e,c,'subtitle','right')}/></div>)}</div>
  <div className="editor-lane" {...dropProps('audio')}>{trackLabel('audio','音频',false,true)}{doc.audio.map(c=>{const known=Number.isFinite(audioDurations?.[c.assetId])&&audioDurations[c.assetId]>0;return <div key={c.id} role="group" aria-label={'音频片段 '+names(c.assetId)} className={'editor-timeline-clip audio '+(selected===c.id?'selected':'')} onPointerDown={e=>beginAux(e,c,'audio')} style={{left:100+c.start*scale,width:Math.max(8,Math.max(0,Math.min(total-c.start,editorAudioDuration(c,audioDurations?.[c.assetId])))*scale)}} title={known?'拖动移动音频，两端裁剪；按住 Alt 暂时关闭吸附':'正在读取音频时长'}><EditorWaveform asset={assets.find(a=>a.id===c.assetId)} clip={c} waveform={waveform} visibleDuration={Math.max(0,total-c.start)}/>{known&&<span aria-label={'裁剪音频起点 '+names(c.assetId)} className="editor-trim editor-trim-left editor-audio-trim" title="拖动裁剪音频起点" onPointerDown={e=>beginAudioTrim(e,c,'left')}/>}<span className="editor-audio-name">{names(c.assetId)}</span>{known&&<span aria-label={'裁剪音频终点 '+names(c.assetId)} className="editor-trim editor-audio-trim" title="拖动裁剪音频终点" onPointerDown={e=>beginAudioTrim(e,c,'right')}/>}</div>})}</div>
 </div></div></>;
}
