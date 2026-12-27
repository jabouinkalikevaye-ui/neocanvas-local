import fs from 'node:fs/promises';import path from 'node:path';import os from 'node:os';import {ffmpeg} from './media-tools.mjs';import {probeEditorAsset} from './editor.mjs';

// Render four constant-speed intervals into a new local asset; the source remains untouched.
export async function renderCurveSpeed(store,input,saveAsset){
 const asset=store.data.assets.find(a=>a.id===input.assetId&&a.available!==false);if(!asset||!String(asset.mime).startsWith('video/'))throw Error('请选择可用的视频素材');
 const start=Number(input.start),end=Number(input.end),rates=input.rates;if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end-start<.4||end-start>120||!Array.isArray(rates)||rates.length!==4||rates.some(v=>!Number.isFinite(v)||v<.5||v>2))throw Error('变速区间或速度无效');
 const info=await probeEditorAsset(store,asset.id);if(info.duration&&end>info.duration+.05)throw Error('变速范围超过素材时长');
 const source=path.join(store.root,'assets',path.basename(asset.url)),dir=await fs.mkdtemp(path.join(os.tmpdir(),'neo-curve-'));try{const parts=[],segment=(end-start)/4;
 for(let i=0;i<4;i++){const out=path.join(dir,`part${i}.mp4`),duration=segment/rates[i],args=['-ss',String(start+i*segment),'-t',String(segment),'-i',source];if(!info.hasAudio)args.push('-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=48000');args.push('-map','0:v:0','-map',info.hasAudio?'0:a:0':'1:a:0','-vf',`setpts=PTS/${rates[i]}`,'-af',info.hasAudio?`atempo=${rates[i]},aresample=48000`:'aresample=48000','-t',String(duration),'-c:v','libx264','-preset','veryfast','-crf','20','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',out);await ffmpeg(args);parts.push(out)}
 const list=path.join(dir,'list.txt'),output=path.join(dir,'curve.mp4');await fs.writeFile(list,parts.map(f=>"file '"+f.replace(/\\/g,'/').replaceAll("'","'\\''")+"'").join('\n'));await ffmpeg(['-f','concat','-safe','0','-i',list,'-c','copy','-movflags','+faststart',output]);const saved=await saveAsset(await fs.readFile(output),(asset.name||'视频').replace(/\.[^.]+$/,'')+'-曲线变速.mp4','video/mp4',{origin:'generated'});const result=await probeEditorAsset(store,saved.id);if(!result.duration)throw Error('无法读取变速结果时长');return {...saved,duration:result.duration};
 }finally{await fs.rm(dir,{recursive:true,force:true})}
}
