export function editorAudioDuration(clip, sourceDuration) {
  const sourceStart=Math.max(0,Number(clip.sourceStart)||0);
  const known=Number.isFinite(sourceDuration)&&sourceDuration>=0?sourceDuration:Infinity;
  const sourceEnd=clip.sourceEnd==null?known:Math.min(known,Math.max(0,Number(clip.sourceEnd)||0));
  return Number.isFinite(sourceEnd)?Math.max(0,sourceEnd-sourceStart):0;
}
export function editorAudioState(clip,time,sourceDuration) {
  const sourceStart=Math.max(0,Number(clip.sourceStart)||0), timelineStart=Math.max(0,Number(clip.start)||0), duration=editorAudioDuration(clip,sourceDuration), elapsed=time-timelineStart;
  const fadeIn=Math.max(0,Number(clip.fadeIn)||0), fadeOut=Math.max(0,Number(clip.fadeOut)||0);
  const fadeInGain=fadeIn?Math.max(0,Math.min(1,elapsed/fadeIn)):1;
  const fadeOutGain=fadeOut?Math.max(0,Math.min(1,(duration-elapsed)/fadeOut)):1;
  return {sourceTime:sourceStart+Math.max(0,Math.min(duration,elapsed)),duration,active:elapsed>=0&&elapsed<duration,gain:Math.max(0,Number(clip.volume??1))*fadeInGain*fadeOutGain};
}
