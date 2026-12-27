export const canonicalAt=value=>String(value||'').replaceAll('＠','@');
export const bindingKey=m=>`${m.nodeId}:${Number.isInteger(m.referenceIndex)?m.referenceIndex:'all'}`;
const emailAt=(text,index)=>/[A-Za-z0-9._%+-]/.test(text[index-1]||'')&&/^[A-Za-z0-9._%+-]+\.[A-Za-z]{2,}(?:\b|$)/.test(text.slice(index+1));
export function mentionOccurrences(value,bindings=[]){
 const text=canonicalAt(value),found=[];
 for(const m of Array.isArray(bindings)?bindings:[]){if(typeof m?.nodeId!=='string'||typeof m.token!=='string'||!m.token.startsWith('@')||m.token.length>150)continue;let at=-1;
  while((at=text.indexOf(m.token,at+1))!==-1){if(text[at-1]==='@'||emailAt(text,at))continue;const end=at+m.token.length;if(!m.token.endsWith('】')&&/[A-Za-z0-9_]/.test(text[end]||''))continue;found.push({start:at,end,token:m.token,binding:m});}
 }
 found.sort((a,b)=>a.start-b.start||b.token.length-a.token.length);const result=[];
 for(const hit of found){const previous=result.at(-1);if(previous&&hit.start<previous.end){if(hit.start===previous.start&&hit.token===previous.token&&bindingKey(hit.binding)!==bindingKey(previous.binding))throw Error(`引用 ${hit.token} 绑定了多个来源，请重新选择`);continue;}result.push(hit);}return result;
}
export function unboundMentions(value,bindings=[]){
 const text=canonicalAt(value),used=mentionOccurrences(text,bindings),result=[];
 for(let i=0;i<text.length;i++){if(text[i]!=='@')continue;if(text[i+1]==='@'){i++;continue;}if(emailAt(text,i))continue;const hit=used.find(h=>h.start===i);if(hit){i=hit.end-1;continue;}
  const match=/^@(?:【[^】\n]{1,130}】|[^\s@，。！？；：、,.!?;:（）()【】\[\]{}<>]{0,100})/u.exec(text.slice(i));const token=match?.[0]||'@';result.push({start:i,end:i+token.length,token});i+=token.length-1;
 }return result;
}
export function referenceTrigger(value,caret){
 const text=canonicalAt(value),before=text.slice(0,caret),match=/@([^@\n【】，。！？；：、,.!?;:]{0,60})$/u.exec(before);if(!match)return null;const start=caret-match[0].length;if(text[start-1]==='@'||emailAt(text,start))return null;return {start,end:caret,query:match[1].trim()};
}
export function dataReferences(data){
 const refs=[],kind=data.kind==='media'?String(data.mime||'').split('/')[0]:data.kind;
 const add=(item,k=kind,mime=data.mime)=>{if(Array.isArray(item)){item.forEach(x=>add(x,k,mime));return;}if(item&&typeof item==='object'){add(item.url||item.imageUrl||item.videoUrl||item.audioUrl,item.kind||k,item.mime||mime);return;}if(typeof item!=='string'||!item||refs.some(r=>r.url===item))return;const detected=['image','video','audio'].includes(k)?k:/\.(mp4|webm|mov)(?:[?#]|$)/i.test(item)?'video':/\.(mp3|wav|ogg|m4a)(?:[?#]|$)/i.test(item)?'audio':'image';refs.push({url:item,kind:detected,mime:mime||({image:'image/png',video:'video/mp4',audio:'audio/mpeg'})[detected]});};
 const r=data.result;if(typeof r==='string'&&data.kind!=='text')add(r);if(r&&typeof r==='object'){add(r.url||r.originalUrl);add(r.urls);add(r.imageUrl||r.images,'image','image/png');add(r.videoUrl||r.videos,'video','video/mp4');add(r.audioUrl||r.audios,'audio','audio/mpeg');}
 if(!refs.length){add(data.assetUrl||data.mediaUrl);add(data.assetUrls||data.mediaUrls);add(data.imageUrl||data.inputImageUrls,'image','image/png');add(data.videoUrl||data.inputVideoUrls,'video','video/mp4');add(data.audioUrl||data.inputAudioUrls,'audio','audio/mpeg');}return refs;
}
