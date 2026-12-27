// The transition belongs to the incoming clip. A hard cut or legacy fade-to-black has no overlap.
export const OVERLAP_TRANSITIONS=['crossfade','wipeleft','wiperight','wipeup','wipedown','slideleft','slideright','circleopen','circleclose','smoothleft','fadeblack','fadewhite','zoomin','hblur','pixelize','dissolve','radial','smoothright','slideup','slidedown'];
export const EDITOR_DEFAULT_TRANSITION_DURATION=.3;
const duration=c=>(Number(c.end)-Number(c.start))/Number(c.speed||1);
export function editorRequestedTransitionDuration(clip){const n=Number(clip?.transitionDuration??EDITOR_DEFAULT_TRANSITION_DURATION);return Number.isFinite(n)&&n>0?n:EDITOR_DEFAULT_TRANSITION_DURATION;}
export function editorTransitionFadeDuration(clip){return Math.min(editorRequestedTransitionDuration(clip),duration(clip)/3);}
export function editorTransitionOverlap(previous,current){if(!previous||!OVERLAP_TRANSITIONS.includes(current?.transition))return 0;return Math.min(editorRequestedTransitionDuration(current),duration(previous)/3,duration(current)/3);}
export function editorTotalDuration(clips){return clips.reduce((sum,clip,index)=>sum+(Number(clip.end)-Number(clip.start))/Number(clip.speed||1)-editorTransitionOverlap(clips[index-1],clip),0);}
