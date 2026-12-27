const roundFrame = (value, fps = 25) => Math.round(value * fps) / fps;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Snap a moving edge to nearby timeline boundaries, then align it to the output frame rate.
export function snapEditorTime(value, points = [], { scale = 70, enabled = true, min = 0, max = 180, fps = 25 } = {}) {
  const raw = clamp(Number.isFinite(value) ? value : min, min, max);
  let best = raw;
  let distance = enabled && scale > 0 ? 8 / scale : 0;
  let snapped = false;
  for (const point of enabled ? points : []) {
    if (!Number.isFinite(point) || point < min || point > max) continue;
    const d = Math.abs(point - raw);
    if (d <= distance) { best = point; distance = d; snapped = true; }
  }
  // Bound again after rounding so clipping never moves outside the project.
  return { time: clamp(roundFrame(best, fps), min, max), snapped };
}

// Preserve both endpoints when moving a range, snapping either endpoint.
export function moveEditorRange(start, duration, points, options = {}) {
  const { max = 180 } = options;
  const length = Math.max(0, duration);
  const end = snapEditorTime(start + length, points, { ...options, min: length, max });
  const begin = snapEditorTime(start, points, { ...options, min: 0, max: Math.max(0, max - length) });
  if (end.snapped && (!begin.snapped || Math.abs(end.time - (start + length)) < Math.abs(begin.time - start))) {
    return { time: clamp(roundFrame(end.time - length, options.fps), 0, Math.max(0, max - length)), snapped: true };
  }
  return begin;
}
