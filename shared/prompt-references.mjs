import {canonicalAt,mentionOccurrences,unboundMentions,bindingKey} from './mentions.mjs';
export function validatePromptBindings(project,target){
 const prompt=canonicalAt(target.data.prompt),mentions=target.data.promptMentions||[],used=mentionOccurrences(prompt,mentions),unknown=unboundMentions(prompt,mentions);
 if(unknown.length)throw Error(`引用 ${unknown[0].token} 尚未绑定素材，请点击提示词下方的未绑定引用并选择来源；普通文字 @ 请写成 @@`);
 for(const {binding:m}of used){if(!project.nodes.some(n=>n.id===m.nodeId))throw Error(`引用 ${m.token} 的节点已删除，请重新选择`);if(!project.edges.some(e=>e.source===m.nodeId&&e.target===target.id))throw Error(`引用 ${m.token} 已断开连接，请重新连接或移除引用`);if(m.referenceIndex!==undefined&&(!Number.isInteger(m.referenceIndex)||m.referenceIndex<0||m.referenceIndex>1023))throw Error(`引用 ${m.token} 的图片序号无效，请重新选择`);}
 return used;
}
const refKind=(r,input)=>['image','video','audio'].includes(r.kind)?r.kind:String(r.mime||input.mime||'').split('/')[0];
const refKey=(r,input)=>refKind(r,input)+':'+r.url;
export function compilePromptReferences(project,target,inputs){
 const prompt=canonicalAt(target.data.prompt),used=validatePromptBindings(project,target),byId=new Map(inputs.map(i=>[i.id,i]));
 for(const {binding:m}of used)if(!byId.has(m.nodeId))throw Error(`引用 ${m.token} 已断开连接，请重新连接或移除引用`);
 const refsFor=i=>{const refs=i.refs?.length?i.refs:i.url?[{url:i.url,kind:i.kind,mime:i.mime}]:[];return refs.filter((r,index)=>refs.findIndex(other=>refKey(other,i)===refKey(r,i))===index);};
 const selected=new Map();for(const {binding:m}of used){if(!selected.has(m.nodeId))selected.set(m.nodeId,{all:false,indices:new Set()});const choice=selected.get(m.nodeId);if(Number.isInteger(m.referenceIndex))choice.indices.add(m.referenceIndex);else choice.all=true;}
 const output=[],emitted=new Set(),textEmitted=new Set(),labels=new Map(),textLabels=new Map(),legend=[],counts={image:0,video:0,audio:0,text:0};
 const emit=(input,ref)=>{
  const text=!textEmitted.has(input.id)?input.text||'':'';if(text)textEmitted.add(input.id);
  if(ref){const key=refKey(ref,input),kind=refKind(ref,input);if(!['image','video','audio'].includes(kind))throw Error('参考素材类型无法识别');if(emitted.has(key)){if(text)output.push({...input,kind:'text',url:'',refs:[],text});return;}emitted.add(key);const tag=({image:'图片',video:'视频',audio:'音频'})[kind]+(++counts[kind]);labels.set(key,tag);legend.push(`${tag}：${input.title||'参考素材'}${refsFor(input).length>1?` / 第${refsFor(input).findIndex(r=>refKey(r,input)===key)+1}项`:''}（按此顺序上传）`);output.push({...input,kind,mime:ref.mime||input.mime,url:ref.url,refs:[ref],text});
  }else if(text){if(!textLabels.has(input.id)){textLabels.set(input.id,'文字参考'+(++counts.text));legend.push(`${textLabels.get(input.id)}：${input.title||'文字参考'}`);}output.push({...input,url:'',refs:[],text});}
 };
 const bindingRefs=m=>{const input=byId.get(m.nodeId),refs=refsFor(input);if(Number.isInteger(m.referenceIndex)){if(!refs[m.referenceIndex])throw Error(`引用 ${m.token} 的第${m.referenceIndex+1}项素材已不存在，请重新选择`);return [refs[m.referenceIndex]];}return refs;};
 // Flatten gallery selections in mention order; upload and legend use this list.
 for(const {binding:m}of used){const input=byId.get(m.nodeId),refs=bindingRefs(m);if(refs.length)refs.forEach(r=>emit(input,r));else if(input.text)emit(input);else throw Error(`引用 ${m.token} 尚无可用结果，请先完成来源节点`);}
 for(const input of inputs){const choice=selected.get(input.id),refs=refsFor(input);if(!choice||choice.all)refs.forEach(r=>emit(input,r));else [...choice.indices].forEach(index=>{if(refs[index])emit(input,refs[index]);});if(input.text)emit(input);}
 let cursor=0,compiled='';const resolved=[];
 for(const hit of used){const m=hit.binding,input=byId.get(m.nodeId),tags=bindingRefs(m).map(r=>labels.get(refKey(r,input))).filter(Boolean);if(!tags.length&&textLabels.has(input.id))tags.push(textLabels.get(input.id));if(!tags.length)throw Error(`引用 ${m.token} 未找到可发送内容`);compiled+=prompt.slice(cursor,hit.start)+`【${[...new Set(tags)].join('、')}】`;cursor=hit.end;resolved.push({token:m.token,nodeId:m.nodeId,referenceIndex:m.referenceIndex,label:[...new Set(tags)].join('、'),key:bindingKey(m)});}
 compiled+=prompt.slice(cursor);compiled=compiled.replaceAll('@@','@');return {prompt:compiled,inputs:output,referenceLegend:used.length&&legend.length?'【提示词引用与附件对应】\n'+legend.join('\n'):'',resolvedReferences:resolved};
}
