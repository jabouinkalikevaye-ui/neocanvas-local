import React,{useEffect,useRef,useState} from 'react';
import {Mic,Square} from 'lucide-react';

// Recording is explicit; closing the editor releases the microphone without saving.
export function EditorRecorder({busy,onRecorded,onError}) {
 const [status,setStatus]=useState('idle'),[seconds,setSeconds]=useState(0),rec=useRef(null),stream=useRef(null),timer=useRef(null),alive=useRef(true);
 useEffect(()=>()=>{alive.current=false;clearInterval(timer.current);if(rec.current&&rec.current.state!=='inactive')rec.current.stop();stream.current?.getTracks().forEach(t=>t.stop())},[]);
 const start=async()=>{
  if(status!=='idle')return;setStatus('requesting');
  try{
   if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('当前环境不支持麦克风录音');
   const input=await navigator.mediaDevices.getUserMedia({audio:true});if(!alive.current){input.getTracks().forEach(t=>t.stop());return;}stream.current=input;
   const mime=MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':MediaRecorder.isTypeSupported('audio/webm')?'audio/webm':'';
   if(!mime)throw Error('当前环境不支持录音格式');
   const recorder=new MediaRecorder(input,{mimeType:mime}),chunks=[];rec.current=recorder;const began=Date.now();
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
   recorder.onerror=()=>{onError('录音失败，请检查麦克风');input.getTracks().forEach(t=>t.stop());clearInterval(timer.current);if(alive.current)setStatus('idle')};
   recorder.onstop=async()=>{clearInterval(timer.current);input.getTracks().forEach(t=>t.stop());stream.current=null;rec.current=null;if(!alive.current)return;setStatus('saving');try{const blob=new Blob(chunks,{type:'audio/webm'});if(!blob.size)throw Error('没有录到声音，请重试');await onRecorded(new File([blob],`录音-${Date.now()}.weba`,{type:'audio/webm'}))}catch(e){onError(e.message||'保存录音失败')}finally{if(alive.current){setSeconds(0);setStatus('idle')}}};
   recorder.start();setStatus('recording');setSeconds(0);timer.current=setInterval(()=>{const n=Math.floor((Date.now()-began)/1000);if(alive.current)setSeconds(n);if(n>=180&&recorder.state==='recording')recorder.stop()},250);
  }catch(e){stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;setStatus('idle');onError(e?.name==='NotAllowedError'?'麦克风权限未开启，请在系统中允许访问后重试':e?.name==='NotFoundError'?'没有找到麦克风设备':e.message||'无法启动录音')}
 };
 return <button type="button" className="editor-recorder" aria-label={status==='recording'?'停止录音':'录制旁白'} title={status==='recording'?'停止录音并添加到音轨':'使用麦克风录制旁白'} disabled={(busy&&status!=='recording')||status==='requesting'||status==='saving'} onClick={()=>{if(status==='recording')rec.current?.stop();else void start()}}>{status==='recording'?<><Square size={15}/>停止 {seconds}s</>:<><Mic size={15}/>{status==='requesting'?'等待权限':status==='saving'?'保存中':'录音'}</>}</button>;
}
