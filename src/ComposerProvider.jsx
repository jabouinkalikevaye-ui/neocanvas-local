import React from 'react';
import {useApp,updateNode,setState} from './store';
import {providerFor} from './ModelConnections';

const names={doubao:'豆包',chatgpt:'ChatGPT'};
export function ComposerProvider({nodeId,data}){
 const s=useApp(),kind=data.kind,provider=providerFor(s.settings,data),services=kind==='audio'?[]:kind==='video'?['doubao']:['doubao','chatgpt'],value=data.webProvider?`${data.webProvider}:${data.webAccountId||''}`:data.webAccountId&&provider?`${provider}:${data.webAccountId}`:'default';
 const defaultProvider=providerFor(s.settings,{kind,webProvider:''}),defaultHub=defaultProvider?s[defaultProvider]:null,defaultAccount=defaultHub?.accounts?.find(a=>a.id===defaultHub.activeId),defaultName=defaultProvider?`${names[defaultProvider]} · ${defaultAccount?.name||'未连接'}`:s.settings[kind]?.model||'当前模型服务';
 const valid=services.some(key=>value===`${key}:`||(s[key]?.accounts||[]).some(a=>value===`${key}:${a.id}`));
 const activeHub=provider?s[provider]:null,activeAccount=activeHub?.accounts?.find(a=>a.id===(data.webAccountId||activeHub.activeId));
 const display=value==='default'?defaultName:value&&!valid?`${names[provider]||'原服务'} · 原账号已移除`:provider?`${names[provider]} · ${activeAccount?.name||'未选择'}`:defaultName;
 return <label className="node-composer-chip composer-provider" title={value==='default'?'跟随默认账号':!data.webAccountId?'跟随当前账号':display}><span>账号</span><span className="composer-provider-choice"><span className="composer-provider-value" aria-hidden="true">{display.replace(/\s*·\s*/g,'·')}</span><span className="composer-provider-chevron" aria-hidden="true">⌄</span><select aria-label="模型与账号" value={value} onChange={e=>{const v=e.target.value;if(v==='settings'){setState({panel:'settings'});return}if(v==='default'){updateNode(nodeId,{webProvider:'',webAccountId:''});return}const i=v.indexOf(':'),service=v.slice(0,i),id=v.slice(i+1);if(services.includes(service))updateNode(nodeId,{webProvider:service,webAccountId:id})}}><option value="default">跟随默认 · {defaultName}</option>{value!=='default'&&!valid&&<option value={value}>{names[provider]||'原服务'} · 原账号已移除</option>}{services.map(key=><optgroup key={key} label={names[key]}><option value={key+':'}>{names[key]} · 跟随当前账号（{s[key]?.accounts?.find(a=>a.id===s[key]?.activeId)?.name||'未选择'}）</option>{(s[key]?.accounts||[]).map(a=><option key={a.id} value={`${key}:${a.id}`}>{names[key]} · {a.name}</option>)}</optgroup>)}<option value="settings">配置其他模型…</option></select></span></label>
}
