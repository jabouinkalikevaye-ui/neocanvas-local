import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {ffmpeg} from './media-tools.mjs';
const exec=promisify(execFile);
const root=()=>{const packed=process.resourcesPath&&path.join(process.resourcesPath,'tools');return packed&&existsSync(packed)?packed:fileURLToPath(new URL('../tools',import.meta.url))};
export async function asrStatus(){
 const dir=root();let runtime=false,model=false,python=false;
 try{await fs.access(path.join(dir,'asr-python','faster_whisper','__init__.py'));await fs.access(path.join(dir,'asr-runtime','python.exe'));runtime=true;python=true}catch{}
 try{model=(await fs.stat(path.join(dir,'asr-model','model.bin'))).size===145217532;await fs.access(path.join(dir,'asr-model','config.json'));await fs.access(path.join(dir,'asr-model','tokenizer.json'));await fs.access(path.join(dir,'asr-model','vocabulary.txt'))}catch{model=false}
 return {available:runtime&&model&&python,runtime,model,python};
}
export async function transcribeEditorAsset(store,input){
 const asset=store.data.assets.find(a=>a.id===input.assetId&&a.available!==false);
 if(!asset||!/^(audio|video)\//.test(asset.mime))throw Error('请选择有声音的视频或音频素材');
 const start=Number(input.sourceStart??0),duration=Number(input.duration??180),speed=Number(input.speed??1),at=Number(input.at??0),language=input.language||'auto';
 if(!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0||duration>180||!Number.isFinite(speed)||speed<.5||speed>2||!Number.isFinite(at)||at<0||at>180||!['auto','zh','en','ja','ko'].includes(language))throw Error('识别参数无效');
 const status=await asrStatus();if(!status.available)throw Error('本地语音识别组件或模型尚未安装');
 const source=path.join(store.root,'assets',path.basename(asset.url));await fs.access(source);
 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'neo-asr-'));
 try{
  const wave=path.join(temp,'source.wav');await ffmpeg(['-ss',String(start),'-t',String(duration),'-i',source,'-vn','-ac','1','-ar','16000',wave]);
  const python=process.env.NEOCANVAS_ASR_PYTHON||path.join(root(),'asr-runtime','python.exe');
  const script=path.join(temp,'asr.py');await fs.copyFile(fileURLToPath(new URL('./editor-asr-run.py',import.meta.url)),script);
  const {stdout}=await exec(python,[script,path.join(root(),'asr-python'),path.join(root(),'asr-model'),wave,language],{timeout:600000,maxBuffer:1024*1024,windowsHide:true,encoding:'utf8',env:{...process.env,PYTHONIOENCODING:'utf-8'}});
  const result=JSON.parse(stdout);return {language:result.language,segments:result.segments.slice(0,100).map(s=>({text:s.text,start:Math.round((at+s.start/speed)*1000)/1000,end:Math.min(180,Math.round((at+s.end/speed)*1000)/1000),style:'classic'})).filter(s=>s.end>s.start)};
 }catch(e){throw Error('语音识别失败：'+String(e.stderr||e.message).slice(-500))}finally{await fs.rm(temp,{recursive:true,force:true})}
}
