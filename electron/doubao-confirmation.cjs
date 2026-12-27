// Parse only rendered, explicitly labelled confirmation fields. Scene timings,
// reference lengths and prose outside the parameter block are not output settings.
function parseVideoConfirmation(value,request={}){
 const text=String(value||'').normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/[*`]/g,'');
 const start=text.search(/(?:视频)?生成参数确认|视频参数确认|Video\s+(?:generation\s+)?parameters/i);
 const isConfirmation=start>=0||/回复[“"']?确认.{0,16}生成|确认后.{0,16}生成视频/.test(text);
 let block=start>=0?text.slice(start):text;
 const end=block.search(/\n\s*(?:#{1,6}\s*)?(?:分镜表|分镜脚本|镜头规划|Storyboard)\s*(?:\n|$)/i);if(end>=0)block=block.slice(0,end);
 const prefix='(?:^|[\\n,，;；|])\\s*(?:[-•]\\s*)?';
 const durationLabel='(?:视频时长|总时长|时长|Duration)\\s*(?::|=|\\||\\n)\\s*';
 const ratioLabel='(?:画幅比例|画面比例|宽高比|比例|Aspect\\s*ratio)\\s*(?::|=|\\||\\n)\\s*';
 const seconds=[...block.matchAll(new RegExp(prefix+durationLabel+'(\\d+(?:\\.\\d+)?)\\s*(?:秒钟?|seconds?|s)(?![A-Za-z])','gim'))].map(m=>Number(m[1]));
 const ratios=[...block.matchAll(new RegExp(prefix+ratioLabel+'(\\d+(?:\\.\\d+)?)\\s*[:∶]\\s*(\\d+(?:\\.\\d+)?)','gim'))].map(m=>({value:m[1]+':'+m[2],width:Number(m[1]),height:Number(m[2])}));
 const automatic=new RegExp(prefix+durationLabel+'(?:自动|Auto(?:matic)?)','im').test(block);
 const modelLabel='(?:模型|Model)\\s*(?::|=|\\||\\n)\\s*';
 const models=[...block.matchAll(new RegExp(prefix+modelLabel+'([^\\n,，;；|]+)','gim'))].map(m=>m[1].trim());
 const requestedModel=String(request.webModel||'').normalize('NFKC').replace(/\s+/g,' ').trim();
 const missing=[];if(!seconds.length&&!automatic)missing.push('时长');if(request.aspectRatio!=='自动'&&!ratios.length)missing.push('比例');if(requestedModel&&!models.length)missing.push('模型');
 const expectedSeconds=Number(request.duration||0),expectedRatio=String(request.aspectRatio||'自动').normalize('NFKC').replace(/∶/g,':').split(':').map(Number);
 const durationMismatch=seconds.some(n=>expectedSeconds>0?n!==expectedSeconds:n<4||n>15)||(expectedSeconds>0&&automatic);
 const ratioMismatch=request.aspectRatio!=='自动'&&ratios.some(r=>r.width<=0||r.height<=0||!expectedRatio[0]||!expectedRatio[1]||Math.abs(r.width/r.height-expectedRatio[0]/expectedRatio[1])>0.00001);
 const modelMismatch=!!requestedModel&&models.some(model=>model.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase()!==requestedModel.toLowerCase());
 return {isConfirmation,seconds,ratios:ratios.map(r=>r.value),models,automatic,missing,complete:missing.length===0,mismatch:durationMismatch||ratioMismatch||modelMismatch,expected:{duration:expectedSeconds,aspectRatio:request.aspectRatio||'自动',...requestedModel?{model:requestedModel}:{}}};
}
module.exports={parseVideoConfirmation};
