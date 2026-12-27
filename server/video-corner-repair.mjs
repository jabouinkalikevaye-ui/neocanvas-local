import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {ffmpeg,mp4Info} from './media-tools.mjs';

// Local, optional interpolation; this is not a provider-side no-mark option.
// Always retain the original bytes separately: covered pixels cannot be recovered.
export async function repairVideoCorner(input,{signal}={}) {
 const bytes=input.bytes||Buffer.from(input.base64||'','base64'),info=mp4Info(bytes);
 if(input.mime!=='video/mp4'||!info.width||!info.height||!info.durationSeconds)throw Error('仅支持可验证尺寸和时长的 MP4 视频');
 const {width,height}=info;
 // Fixed observed lower-right area; clamp away from the frame border for delogo.
 const x=Math.max(1,Math.round(width*.83)),y=Math.max(1,Math.round(height*.88));
 const w=Math.min(Math.round(width*.16),width-x-1),h=Math.min(Math.round(height*.09),height-y-1);
 if(w<4||h<4)throw Error('视频尺寸过小，无法处理右下角区域');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'neocanvas-corner-repair-'));
 try{
  const source=path.join(dir,'source.mp4'),output=path.join(dir,'output.mp4');
  await fs.writeFile(source,bytes);
  await ffmpeg(['-i',source,'-map','0:v:0','-map','0:a?','-map_metadata','0','-vf',`delogo=x=${x}:y=${y}:w=${w}:h=${h}`,'-c:v','libx264','-preset','veryfast','-crf','18','-c:a','copy','-movflags','+faststart',output],signal);
  const repaired=await fs.readFile(output),result=mp4Info(repaired);
  if(result.width!==width||result.height!==height||!result.durationSeconds||Math.abs(result.durationSeconds-info.durationSeconds)>.3)throw Error('处理后视频尺寸或时长与原片不一致');
  const {base64,...rest}=input;
  return {...rest,bytes:repaired,mime:'video/mp4',extension:'mp4',cornerRepaired:true,repairMethod:'local-delogo',repairRegion:{x,y,width:w,height:h},aiGenerated:true};
 }finally{await fs.rm(dir,{recursive:true,force:true});}
}
