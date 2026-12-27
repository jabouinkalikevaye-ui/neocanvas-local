import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {validateEditor} from './editor.mjs';
import {trackState} from '../shared/editor-tracks.mjs';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
// Interchange of straight cuts and audio, rather than silently dropping effects.
export function exportFcp7(project,store){
 const d=validateEditor(project.editing||{},store);if(!d.clips.length)throw Error('请先在剪辑工作台添加素材并保存');
 if(d.overlays.length||d.subtitles.length)throw Error('FCP7 基础工程不包含叠加和字幕，请先导出成片，或另导出 SRT');
 if(d.clips.some(c=>c.transition!=='cut'||c.speed!==1||c.scale!==1||c.x||c.y||c.rotation||c.opacity!==1||c.effect!=='none'||c.mask!=='none'||c.chromaEnabled||c.stabilize||c.positionKeys.length||c.brightness||c.contrast!==1||c.saturation!==1||c.audioDenoise||c.audioNormalize))throw Error('此工程包含效果或变速，请先导出成片；FCP7 基础工程只支持直切与音量');
 if(d.audio.some(a=>a.fadeIn||a.fadeOut))throw Error('请先移除音频淡化，或导出成片');
 const fps=d.exportSettings.fps,frame=t=>Math.round(t*fps),resolution=Number(d.exportSettings.resolution)||720,[rw,rh]=d.ratio.split(':').map(Number),w=2*Math.round(resolution*rw/rh/2),h=resolution,files=new Map(),rate=`<rate><timebase>${fps}</timebase><ntsc>FALSE</ntsc></rate>`;
 const asset=id=>store.data.assets.find(a=>a.id===id),file=id=>{const a=asset(id),key='file-'+id;if(files.has(id))return `<file id="${esc(key)}"/>`;files.set(id,true);return `<file id="${esc(key)}"><name>${esc(a.name)}</name><pathurl>${esc(pathToFileURL(path.join(store.root,'assets',path.basename(a.url))).href)}</pathurl>${rate}<media><video><samplecharacteristics>${rate}<width>${w}</width><height>${h}</height></samplecharacteristics></video><audio><channelcount>2</channelcount></audio></media></file>`};
 const volume=v=>`<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audio</effectcategory><effecttype>audio</effecttype><mediatype>audio</mediatype><parameter><parameterid>level</parameterid><value>${v}</value></parameter></effect></filter>`;
 let at=0;const segments=d.clips.map(c=>{const start=at;at+=c.end-c.start;return {c,at:start}}),duration=frame(at);
 const clip=(id,a,start,end,sourceIn,sourceOut,type,v=1)=>`<clipitem id="${esc(id)}"><name>${esc(a.name)}</name><duration>${frame(end-start)}</duration>${rate}<start>${frame(start)}</start><end>${frame(end)}</end><in>${frame(sourceIn)}</in><out>${frame(sourceOut)}</out>${file(a.id)}<sourcetrack><mediatype>${type}</mediatype><trackindex>1</trackindex></sourcetrack>${type==='audio'?volume(v):''}</clipitem>`;
 const video=trackState(d,'main').hidden?'':segments.map(({c,at})=>clip('v-'+c.id,asset(c.assetId),at,at+c.end-c.start,c.start,c.end,'video')).join('');
 const original=trackState(d,'main').muted?'':segments.filter(({c})=>asset(c.assetId).mime.startsWith('video/')&&c.volume>0).map(({c,at})=>clip('a-'+c.id,asset(c.assetId),at,at+c.end-c.start,c.start,c.end,'audio',c.volume)).join('');
 const music=trackState(d,'audio').muted?[]:d.audio.map(a=>{if(a.sourceEnd==null)throw Error('导出工程前请设置每段音乐的素材终点');const length=a.sourceEnd-a.sourceStart;if(a.start+length>at+.04)throw Error('音频超过画面长度，请先裁剪');return `<track>${clip('m-'+a.id,asset(a.assetId),a.start,a.start+length,a.sourceStart,a.sourceEnd,'audio',a.volume)}</track>`;});
 return {name:project.title+'-基础剪辑.xml',xml:`<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5"><sequence id="sequence-1"><name>${esc(project.title)}</name><duration>${duration}</duration>${rate}<media><video><format><samplecharacteristics>${rate}<width>${w}</width><height>${h}</height><pixelaspectratio>square</pixelaspectratio></samplecharacteristics></format><track>${video}</track></video><audio><format><samplecharacteristics><samplerate>48000</samplerate><depth>16</depth></samplecharacteristics></format><track>${original}</track>${music.join('')}</audio></media></sequence></xmeml>`,durationSeconds:at};
}
