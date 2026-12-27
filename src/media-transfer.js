const extensions=new Set(['png','jpg','jpeg','webp','gif','mp4','webm','weba','mov','mp3','wav','ogg','m4a','aac','flac','m4v','mkv','avi','mpeg','mpg','ts','m2ts','mts','3gp','bmp','avif','aif','aiff','opus']);
const fromMime={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov','audio/mpeg':'mp3','audio/wav':'wav','audio/x-wav':'wav','audio/ogg':'ogg','audio/mp4':'m4a','audio/aac':'aac','audio/flac':'flac','video/x-matroska':'mkv','video/x-msvideo':'avi','video/mpeg':'mpeg','video/mp2t':'ts','video/3gpp':'3gp','image/bmp':'bmp','image/avif':'avif','audio/aiff':'aiff','audio/opus':'opus'};
export function normalizeMediaFiles(files){return Array.from(files).map((f,i)=>{if(f.size>512*1024*1024)throw Error('素材“'+(f.name||'未命名')+'”超过 512 MB，请先压缩或分段');if(!f.size)throw Error('素材“'+(f.name||'未命名')+'”为空，请重新选择');let name=f.name||'';const ext=name.toLowerCase().split('.').at(-1);if(!name.includes('.')||!extensions.has(ext)){const fallback=fromMime[f.type];if(!fallback)throw Error('不支持此文件类型：'+(name||f.type||'未知文件'));name=(name?name.replace(/\.[^.]+$/,''):'粘贴素材-'+(i+1))+'.'+fallback;return new File([f],name,{type:f.type,lastModified:f.lastModified});}return f;});}
export function hasFiles(transfer){return !!transfer&&(Array.from(transfer.types||[]).includes('Files')||transfer.files?.length>0);}

export async function clipboardNativeFiles(){if(!window.neoClipboard?.readFiles)return [];const items=await window.neoClipboard.readFiles();return items.map(x=>new File([x.bytes],x.name));}

export const ASSET_DRAG_TYPE='application/x-neocanvas-assets';
export function hasLibraryAssets(t){return Array.from(t?.types||[]).includes(ASSET_DRAG_TYPE);}
export function libraryAssetIds(t){try{const ids=JSON.parse(t.getData(ASSET_DRAG_TYPE));return Array.isArray(ids)?ids:[];}catch{return [];}}
