import {editorTransitionOverlap,editorTransitionFadeDuration} from './editor-timing.mjs';

const clamp = n => Math.max(0, Math.min(1, n));
const overlapPreviewTypes = new Set(['crossfade', 'fadeblack', 'fadewhite']);
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/**
 * Resolve the layers needed at a timeline time. Input clips are already positioned
 * by the editor's common timeline calculation (at and duration are timeline seconds).
 * Only the three named xfade types below are represented; other transitions fall
 * back to a single clip so callers can clearly indicate that preview is approximate.
 */
export function editorTransitionPreviewAt(clips, time) {
  if (!Array.isArray(clips) || !Number.isFinite(time)) return { layers: [], supported: true, transition: null };
  const active = clips.filter(c => time >= c.at && time <= c.at + c.duration + 0.001);
  if (!active.length) return { layers: [], supported: true, transition: null };
  const incoming = active[active.length - 1];
  const index = clips.indexOf(incoming);
  const previous = index > 0 ? clips[index - 1] : null;
  const overlap = previous ? editorTransitionOverlap(previous, incoming) : 0;
  const inOverlap = overlap > 0 && time >= incoming.at && time < incoming.at + overlap;
  if (inOverlap && overlapPreviewTypes.has(incoming.transition) && active.includes(previous)) {
    const progress = clamp((time - incoming.at) / overlap);
    const fadeColor = incoming.transition === 'fadewhite' ? 'white' : 'black';
    if (incoming.transition === 'crossfade') {
      return { transition: incoming.transition, progress, supported: true, background: 'black', layers: [
        {clip: incoming, opacity: 1, audioGain: progress},
        {clip: previous, opacity: 1 - progress, audioGain: 1 - progress},
      ] };
    }
    // FFmpeg's fadeblack/fadewhite combine both clips and a solid background
    // using smoothstep, rather than a symmetric fade through black or white.
    const q = 1 - progress;
    const previousWeight = q * smoothstep(.8, 1, q);
    const incomingWeight = progress * (1 - smoothstep(.2, 1, q));
    // Standard CSS alpha is composited back to front. Convert independent
    // weights to opacity so their combined contribution matches those weights.
    const previousOpacity = incomingWeight >= 1 ? 0 : clamp(previousWeight / (1 - incomingWeight));
    return { transition: incoming.transition, progress, supported: true, background: fadeColor, layers: [
      {clip: previous, opacity: previousOpacity, audioGain: 1 - progress},
      {clip: incoming, opacity: incomingWeight, audioGain: progress},
    ] };
  }
  let opacity = 1;
  if (incoming.transition === 'fade') {
    const fade = editorTransitionFadeDuration(incoming);
    opacity = fade ? Math.min(1, clamp((time - incoming.at) / fade), clamp((incoming.at + incoming.duration - time) / fade)) : 1;
  }
  return { transition: inOverlap ? incoming.transition : (incoming.transition === 'fade' ? 'fade' : null),
    supported: !inOverlap || overlapPreviewTypes.has(incoming.transition), background: 'black',
    layers: [{clip: incoming, opacity, audioGain: 1}] };
}
