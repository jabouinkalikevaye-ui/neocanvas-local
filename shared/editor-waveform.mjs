export function waveformPath(data,clip,visibleDuration=Infinity,waveform='medium') {
 if(!data?.duration||!data.values?.length)return '';
 const start=Math.max(0,Number(clip.sourceStart)||0),end=Math.min(data.duration,clip.sourceEnd==null?data.duration:Number(clip.sourceEnd),start+visibleDuration);
 if(end<=start)return '';
 const ratio=({small:.22,medium:.5,large:.86})[waveform]||.5,points=[];
 for(let i=0;i<320;i++){
  const t=start+(end-start)*i/319,index=Math.min(data.values.length-1,Math.floor(t/data.duration*data.values.length)),v=Math.max(.01,data.values[index]||0)*ratio*50;
  points.push(`M${i} ${(50-v).toFixed(2)}V${(50+v).toFixed(2)}`);
 }
 return points.join('');
}
