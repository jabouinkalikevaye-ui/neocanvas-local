export const trackIds=['main','overlay1','overlay2','overlay3','overlay4','subtitle','audio'];
export const audioTrackIds=['main','overlay1','overlay2','overlay3','overlay4','audio'];
export function normalizeTrackStates(states){return Object.fromEntries(trackIds.map(id=>{const x=states?.[id]||{};return [id,{locked:x.locked===true,hidden:x.hidden===true,muted:x.muted===true,solo:x.solo===true}]}));}
export function trackState(doc,id){return doc.trackStates?.[id]||{};}
export function trackAudible(doc,id){const state=trackState(doc,id);return !state.muted&&(!audioTrackIds.some(k=>trackState(doc,k).solo)||!!state.solo);}
// Locked tracks retain their content even when an edit is initiated outside the timeline.
export function protectLockedTracks(previous,next){
 const states=normalizeTrackStates(previous.trackStates);
 if(states.main.locked)next.clips=structuredClone(previous.clips);
 if(states.subtitle.locked)next.subtitles=structuredClone(previous.subtitles);
 if(states.audio.locked)next.audio=structuredClone(previous.audio);
 const locked=new Set([1,2,3,4].filter(n=>states['overlay'+n].locked));
 if(locked.size){const old=previous.overlays||[],current=next.overlays||[],oldById=new Map(old.map(c=>[c.id,c])),seen=new Set();next.overlays=[];for(const c of current){const original=oldById.get(c.id);if(original&&locked.has(original.layer)){next.overlays.push(structuredClone(original));seen.add(c.id)}else if(locked.has(c.layer)){if(original){next.overlays.push(structuredClone(original));seen.add(c.id)}}else{next.overlays.push(c);seen.add(c.id)}}old.forEach((c,i)=>{if(locked.has(c.layer)&&!seen.has(c.id))next.overlays.splice(Math.min(i,next.overlays.length),0,structuredClone(c))});}
}
