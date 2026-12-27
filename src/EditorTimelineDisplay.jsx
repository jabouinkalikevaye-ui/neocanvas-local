import React,{useEffect,useMemo,useState} from 'react';
import {waveformPath} from '../shared/editor-waveform.mjs';
import './editor-timeline-display.css';

// These settings affect only the timeline view, not audio levels or the export.
export function EditorTimelineDisplay({zoom,setZoom,trackHeight,setTrackHeight,waveform,setWaveform}) {
 return <div className="timeline-display-controls" aria-label="时间线显示设置">
  <label>时间线缩放 <button type="button" aria-label="缩小时间线" onClick={()=>setZoom(Math.max(25,zoom-15))}>−</button><input aria-label="时间线缩放" type="range" min="25" max="240" step="5" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/><button type="button" aria-label="放大时间线" onClick={()=>setZoom(Math.min(240,zoom+15))}>＋</button><span>{zoom} 像素/秒</span></label>
  <label>轨道高度 <input aria-label="轨道高度" type="range" min="32" max="96" step="4" value={trackHeight} onChange={e=>setTrackHeight(Number(e.target.value))}/><span>{trackHeight}</span></label>
  <fieldset><legend>波形占比</legend>{[['small','小'],['medium','中'],['large','大']].map(([value,label])=><button type="button" key={value} aria-pressed={waveform===value} onClick={()=>setWaveform(value)}>{label}</button>)}</fieldset>
 </div>;
}

const cache=new Map();
const BINS=2048;
async function readWaveform(url){
 const target=new URL(url,window.location.href);
 if(target.origin!==window.location.origin || !target.pathname.startsWith('/media/'))throw Error('仅支持本机素材');
 const response=await fetch(target.href);if(!response.ok)throw Error('音频读取失败');
 if(Number(response.headers.get('content-length'))>100*1024*1024){await response.body?.cancel();throw Error('音频文件过大')}
 const bytes=await response.arrayBuffer();if(bytes.byteLength>100*1024*1024)throw Error('音频文件过大');
 const context=new AudioContext();
 try{
  const audio=await context.decodeAudioData(bytes),values=new Float32Array(BINS),channels=Array.from({length:audio.numberOfChannels},(_,i)=>audio.getChannelData(i));
  for(let b=0;b<BINS;b++){const start=Math.floor(b*audio.length/BINS),end=Math.min(audio.length,Math.max(start+1,Math.floor((b+1)*audio.length/BINS)));let peak=0;for(let i=start;i<end;i++)for(const channel of channels)peak=Math.max(peak,Math.abs(channel[i]));values[b]=peak}
  return {values,duration:audio.duration};
 }finally{await context.close().catch(()=>{})}
}
function getWaveform(url){if(!cache.has(url)){if(cache.size>=12)cache.delete(cache.keys().next().value);const promise=readWaveform(url);cache.set(url,promise);promise.catch(()=>{if(cache.get(url)===promise)cache.delete(url)})}return cache.get(url)}
export function EditorWaveform({asset,clip,waveform='medium',visibleDuration=Infinity,silentFailure=false,label='音频波形'}){
 const [data,setData]=useState(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let live=true;setData(null);setFailed(false);if(asset?.url)getWaveform(asset.url).then(x=>{if(live)setData(x)}).catch(()=>{if(live)setFailed(true)});return()=>{live=false}},[asset?.url]);
 const path=useMemo(()=>waveformPath(data,clip,visibleDuration,waveform),[data,clip.sourceStart,clip.sourceEnd,waveform,visibleDuration]);
 if(!path)return failed&&silentFailure?null:<span className="editor-waveform-status">{failed?'无法读取波形':'读取波形…'}</span>;
 return <svg className="editor-waveform" viewBox="0 0 320 100" preserveAspectRatio="none" role="img" aria-label={label}><path d={path}/></svg>;
}
