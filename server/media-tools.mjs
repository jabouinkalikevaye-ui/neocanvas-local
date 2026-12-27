import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const candidates=()=>[process.resourcesPath&&path.join(process.resourcesPath,'tools','ffmpeg.exe'),fileURLToPath(new URL('../tools/ffmpeg.exe',import.meta.url))].filter(Boolean);
export async function ffmpegExecutable(){for(const f of candidates()){try{await fs.access(f);return f;}catch{}}throw new Error('缺少本地媒体处理组件，请使用完整安装包');}
export async function ffmpeg(args,signal){
 const executable=await ffmpegExecutable();
 return new Promise((resolve,reject)=>{const child=spawn(executable,['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,signal});let error='',output='';child.stdout.on('data',b=>{output=(output+b).slice(-100000);});child.stderr.on('data',b=>{error=(error+b).slice(-3000);});child.on('error',reject);child.on('close',code=>code===0?resolve(output):reject(new Error('本地媒体处理失败：'+error.slice(-300))));});
}
const standardRatios=['自动','16:9','9:16','1:1','4:3','3:4','21:9'];
export function webPlan(request){
 const duration=request.kind==='video'?Number(request.duration??5):null;
 if(duration!==null&&(!Number.isInteger(duration)||duration<0||duration>15))throw new Error('豆包视频时长应为0到15的整数秒，0表示自动');
 const ratio=request.aspectRatio||'16:9';let customRatio;
 const nativeRatios=request.kind==='image'?['自动','16:9','9:16','1:1']:standardRatios;
 if(!nativeRatios.includes(ratio)){const m=/^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/.exec(ratio);if(!m||m.slice(1).some(x=>Number(x)<=0)||Number(m[1])/Number(m[2])<0.1||Number(m[1])/Number(m[2])>10)throw new Error('画幅请填写有效的宽:高比例（范围1:10到10:1）');customRatio=Number(m[1])/Number(m[2]);}
 return {duration:duration===null?null:duration===0?0:Math.max(4,duration),aspectRatio:customRatio?'自动':ratio,customRatio,trimSeconds:duration>0&&duration<4?duration:null};
}
export function mp4Info(bytes){
 const info={};let count=0;
 const scan=(start,end)=>{for(let offset=start;offset+8<=end&&count++<10000;){let size=bytes.readUInt32BE(offset),header=8;const type=bytes.toString('ascii',offset+4,offset+8);if(size===1){if(offset+16>end)return;size=Number(bytes.readBigUInt64BE(offset+8));header=16;}if(size===0)size=end-offset;if(size<header||offset+size>end)return;const p=offset+header;
 if(type==='moov'||type==='trak')scan(p,offset+size);
 if(type==='mvhd'&&size>=header+24){const v=bytes[p],scaleOffset=v===1?20:12,durationOffset=v===1?24:16;if(p+durationOffset+(v===1?8:4)<=offset+size){const scale=bytes.readUInt32BE(p+scaleOffset);if(scale)info.durationSeconds=(v===1?Number(bytes.readBigUInt64BE(p+durationOffset)):bytes.readUInt32BE(p+durationOffset))/scale;}}
 if(type==='tkhd'&&size>=header+8){const width=bytes.readUInt32BE(offset+size-8)/65536,height=bytes.readUInt32BE(offset+size-4)/65536;if(width&&height){info.width=width;info.height=height;}}
 offset+=size;}};scan(0,bytes.length);return info;
}
function validateVideo(info,job){
 const requested=Number(job.parameters.duration??5);
 if(!info.durationSeconds||!info.width||!info.height)throw new Error('未能验证返回视频的时长与画幅，原会话已保留，请取回原任务');
 if(requested>0&&Math.abs(info.durationSeconds-requested)>0.3)throw new Error(`豆包返回视频为${info.durationSeconds.toFixed(2)}秒，与请求的${requested}秒不一致；原会话已保留，不会重发`);
 const ratio=job.parameters.aspectRatio||'16:9';if(ratio!=='自动'){const parts=ratio.split(':').map(Number);if(Math.abs(info.width/info.height-parts[0]/parts[1])>0.025)throw new Error(`返回画幅${info.width}×${info.height}与${ratio}不一致；原会话已保留，不会重发`);}
}
export function imageInfo(bytes){
 if(bytes.length>24&&bytes.toString('ascii',1,4)==='PNG')return {width:bytes.readUInt32BE(16),height:bytes.readUInt32BE(20)};
 if(bytes.length>30&&bytes.toString('ascii',8,12)==='WEBP'){
  const type=bytes.toString('ascii',12,16);if(type==='VP8X')return {width:bytes.readUIntLE(24,3)+1,height:bytes.readUIntLE(27,3)+1};
  if(type==='VP8 ')return {width:bytes.readUInt16LE(26)&16383,height:bytes.readUInt16LE(28)&16383};
  if(type==='VP8L')return {width:(bytes[21]|(bytes[22]&63)<<8)+1,height:((bytes[22]>>6)|bytes[23]<<2|(bytes[24]&15)<<10)+1};
 }
 if(bytes[0]===255&&bytes[1]===216){let p=2;for(let i=0;i<1000&&p+9<bytes.length;i++){if(bytes[p]!==255)break;const marker=bytes[p+1],size=bytes.readUInt16BE(p+2);if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker))return {width:bytes.readUInt16BE(p+7),height:bytes.readUInt16BE(p+5)};if(size<2)break;p+=size+2;}}
 return {};
}
function validateImage(info,job){const ratio=job.parameters.aspectRatio||'16:9';if(!info.width||!info.height)throw new Error('无法验证豆包图片尺寸，原会话已保留');if(ratio!=='自动'){const [w,h]=ratio.split(':').map(Number);if(Math.abs(info.width/info.height-w/h)>0.025)throw new Error(`返回图片${info.width}×${info.height}与${ratio}不一致，原会话已保留`);}}
export async function processResult(job,result,signal){
 if(!['image','video'].includes(job.kind)||!result.bytes&&!result.base64)return result;
 const plan=webPlan({...job.parameters,kind:job.kind});if(job.provider==='chatgpt-web'&&job.kind==='image'&&job.parameters.aspectRatio!=='自动'){const [w,h]=String(job.parameters.aspectRatio||'16:9').split(':').map(Number);plan.customRatio=w/h;}if(!plan.trimSeconds&&!plan.customRatio){const bytes=result.bytes||Buffer.from(result.base64,'base64'),info=job.kind==='video'?mp4Info(bytes):imageInfo(bytes);if(job.kind==='video')validateVideo(info,job);else validateImage(info,job);return {...result,...info,parameters:job.parameters};}
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'neocanvas-media-'));
 try{const input=path.join(dir,'input.'+(result.extension||'mp4')),output=path.join(dir,job.kind==='video'?'output.mp4':'output.png');await fs.writeFile(input,result.bytes||Buffer.from(result.base64,'base64'));
 const args=['-i',input];if(plan.trimSeconds)args.push('-t',String(plan.trimSeconds));
 if(plan.customRatio){const r=String(plan.customRatio);args.push('-vf',`crop=w='trunc(min(iw,ih*${r})/2)*2':h='trunc(min(ih,iw/${r})/2)*2'`);}
 if(job.kind==='video')args.push('-c:v','libx264','-preset','veryfast','-crf','20','-c:a','aac','-movflags','+faststart');else args.push('-frames:v','1');
 await ffmpeg([...args,output],signal);const {base64,bytes,...rest}=result;const converted=await fs.readFile(output),info=job.kind==='video'?mp4Info(converted):imageInfo(converted);if(job.kind==='video')validateVideo(info,job);else validateImage(info,job);return {...rest,...info,bytes:converted,mime:job.kind==='video'?'video/mp4':'image/png',extension:job.kind==='video'?'mp4':'png',postProcessed:true,parameters:job.parameters,requestedDuration:job.parameters.duration,requestedAspectRatio:job.parameters.aspectRatio};
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
export async function prepareAudioReferences(refs,signal){
 const clips=refs.filter(r=>/^(audio|video)\//.test(r.mime||''));
 if(!clips.some(r=>r.mime.startsWith('audio/'))&&clips.length<2)return {references:refs,note:''};
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'neocanvas-reference-'));
 try{const segments=[],mapping=[];let total=0;
 for(const [i,r]of clips.entries()){
  const match=/^data:[^;]+;base64,([\s\S]+)$/.exec(r.data||'');if(!match)throw new Error('视频与音频参考需要本地素材');const input=path.join(dir,`source-${i}`),output=path.join(dir,`segment-${i}.mp4`);await fs.writeFile(input,Buffer.from(match[1],'base64'));
  const isAudio=r.mime.startsWith('audio/');let args;
  if(isAudio)args=['-f','lavfi','-i','color=c=black:s=640x360:r=24','-i',input,'-map','0:v:0','-map','1:a:0','-shortest'];
  else args=['-i',input,'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-map','0:v:0','-map','0:a:0?','-map','1:a:0','-af','apad','-shortest','-vf','scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2'];
  const progress=await ffmpeg([...args,'-r','24','-ar','48000','-ac','2','-c:v','libx264','-preset','veryfast','-crf','22','-pix_fmt','yuv420p','-c:a','aac','-video_track_timescale','12288','-progress','pipe:1',output],signal);
  const duration=Number([...progress.matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1]||0)/1000000;
  if(!duration)throw new Error('无法确认参考片时长');
  mapping.push(`${total.toFixed(2)}–${(total+duration).toFixed(2)}秒：${isAudio?'仅声音，忽略黑色画面':'视频画面及原声'}，${r.title||'参考'+(i+1)}`);total+=duration;
  if(total>15.2)throw new Error('视频和音频参考合计超过15秒，请先缩短参考素材；没有发送生成请求');segments.push(output);
 }
 const list=path.join(dir,'segments.txt');await fs.writeFile(list,segments.map(f=>"file '"+f.replace(/\\/g,'/')+"'").join('\n'));const output=path.join(dir,'references.mp4');
 await ffmpeg(['-f','concat','-safe','0','-i',list,'-map','0:v:0','-map','0:a:0','-c','copy','-movflags','+faststart',output],signal);
 return {references:[...refs.filter(r=>!/^(audio|video)\//.test(r.mime||'')),{mime:'video/mp4',kind:'video',title:'视频与音频参考合辑',data:'data:video/mp4;base64,'+(await fs.readFile(output)).toString('base64')}],note:'【多媒体参考映射】最后一个视频附件按顺序包含以下来源，分段理解，不要将黑色声音参考当成画面内容。\n'+mapping.join('\n'),referenceMapping:mapping};
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
