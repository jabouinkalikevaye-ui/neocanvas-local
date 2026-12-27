import React,{useEffect,useState} from 'react';
import {api} from './store';

export function EditorSpeechRecognition({projectId,sources,busy,onRecognize,onImportSubtitle,lyrics=false,scriptMode=false,script=''}) {
 const [status,setStatus]=useState(null),[failure,setFailure]=useState(''),[chosen,setChosen]=useState(''),[language,setLanguage]=useState('auto');
 const refresh=()=>{setFailure('');api(`/projects/${projectId}/editor/asr-status`).then(setStatus).catch(e=>{setStatus(null);setFailure(e.message)})};
 useEffect(()=>{refresh()},[projectId]);
 const source=sources.find(x=>x.key===chosen)||sources[0];
 return <div className="editor-speech-recognition"><h3>{scriptMode?'按语音对齐文稿':lyrics?'识别歌词':'智能字幕'}</h3>
 <p className="editor-library-hint">{scriptMode?'识别所选片段后按分句时间匹配文稿，不支持逐字对齐，请检查内容和时间。':lyrics?'使用语音识别估算歌词内容与分句时间，不支持逐字卡拉 OK 效果，请自行校对。':'使用本机语音识别生成字幕，请校对识别结果和时间。'}只识别所选时间线片段。</p>
 <label>时间线片段<select aria-label="识别片段" value={source?.key||''} disabled={busy||!sources.length} onChange={e=>setChosen(e.target.value)}>{sources.length?sources.map(x=><option key={x.key} value={x.key}>{x.label}</option>):<option value="">请先添加音频或带声音的视频</option>}</select></label>
 <label>源语言<select aria-label="识别语言" value={language} disabled={busy} onChange={e=>setLanguage(e.target.value)}><option value="auto">自动检测</option><option value="zh">中文</option><option value="en">英语</option><option value="ja">日语</option><option value="ko">韩语</option></select></label>
 {failure?<p role="status">无法检查识别组件：{failure}</p>:!status?<p role="status">正在检查本机识别组件…</p>:!status.available?<p role="status">本机识别组件或模型尚未准备好，暂时无法识别。可先导入本地字幕。</p>:<p role="status">本机识别组件已就绪。</p>}
 <button className="secondary" disabled={busy||!status?.available||!source||(scriptMode&&!script.trim())} onClick={()=>onRecognize(source,language,scriptMode?script:undefined)}>{busy?'识别中…':scriptMode?'识别并对齐文稿':lyrics?'开始识别歌词':'开始识别字幕'}</button> <button className="secondary" disabled={busy} onClick={refresh}>检查识别组件</button> <button className="secondary" disabled={busy} onClick={onImportSubtitle}>导入本地字幕</button>
 </div>;
}
