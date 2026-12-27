import React from 'react';
import {command} from './store';
import {dataReferences,mentionOccurrences} from '../shared/mentions.mjs';
export function ReferenceSummary({project,node}){
 const incoming=project.edges.filter(e=>e.target===node.id),ids=[...new Set(incoming.map(e=>e.source))];
 let used=[];try{used=mentionOccurrences(node.data.prompt,node.data.promptMentions);}catch{}
 const entries=ids.map(id=>{const n=project.nodes.find(n=>n.id===id);if(!n)return null;const d=n.data;const mime=d.result?.mime||d.mime||'';const type=d.kind==='media'?mime.split('/')[0]:d.kind;const refs=dataReferences(d),choices=used.filter(h=>h.binding.nodeId===id),partial=choices.length&&choices.every(h=>Number.isInteger(h.binding.referenceIndex));const count=partial?new Set(choices.map(h=>h.binding.referenceIndex)).size:refs.length||1;return {id,title:d.title,type,count};}).filter(Boolean);
 return <section className="reference-summary"><strong>本次参考 · {entries.length} 个来源</strong><p className="helper">每个来源只连接一次。输入 @ 后选择缩略图；多图来源可选全部或单项，绑定后中文可紧接着写。</p>{entries.length?entries.map(e=><div className="reference-row" key={e.id}><span>{({text:'文字',note:'文字',image:'图片',video:'视频',audio:'音频'})[e.type]||'素材'}{e.count>1?` × ${e.count}`:''} · {e.title}</span><button aria-label={`断开参考 ${e.title}`} onClick={()=>command([{type:'remove-edges',ids:incoming.filter(x=>x.source===e.id).map(x=>x.id)}])}>断开</button></div>):<p className="helper">从来源节点右侧拖线到当前节点左侧添加参考。</p>}<p className="helper">图片生成支持多文字、多图。多个视频及音频按顺序合成一段参考片，保留原声并标记来源；合计不超过15秒。网页的数量、总时长及账号权益限制仍适用。</p></section>;
}
