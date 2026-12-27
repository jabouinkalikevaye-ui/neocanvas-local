const keys=new Set(['result','url','urls','originalUrl','assetUrl','assetUrls','mediaUrl','mediaUrls','imageUrl','imageUrls','inputImageUrls','videoUrl','videoUrls','inputVideoUrls','audioUrl','audioUrls','inputAudioUrls','images','videos','audios','items','refs']);
const local=url=>typeof url==='string'&&/^\/media\/[a-z0-9-]+\.[a-z0-9]+$/i.test(url);
function visit(value,mapping,found,eligible=false){
 if(typeof value==='string'){if(eligible&&local(value)){found.add(value);return mapping?.get(value)?.url||value;}return value;}
 if(Array.isArray(value))return value.map(item=>visit(item,mapping,found,eligible));
 if(!value||typeof value!=='object')return value;
 const output={...value};for(const [key,item]of Object.entries(value))if(keys.has(key))output[key]=visit(item,mapping,found,true);
 if(mapping){const old=value.url||value.assetUrl,saved=mapping.get(old);if(saved){if('assetId' in value||'url' in value)output.assetId=saved.id;}const original=mapping.get(value.originalUrl);if(original&&'originalAssetId' in value)output.originalAssetId=original.id;}
 return output;
}
export function projectMediaUrls(project){const found=new Set();for(const n of project.nodes||[])visit(n.data,null,found);return found;}
export function remapProjectMedia(project,mapping){for(const n of project.nodes||[]){n.data=visit(n.data,mapping,new Set());if(n.data.result&&typeof n.data.result==='object')n.data.result=visit(n.data.result,mapping,new Set());}return project;}
