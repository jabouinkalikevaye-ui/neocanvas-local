import React from 'react';
import {editorTransitionPreviewAt} from '../shared/editor-transition-preview.mjs';

/**
 * Render only the base image layers. Callers provide their existing media layer so
 * playback, effects and source frame selection keep the same project semantics.
 * renderLayer(clip, audioGain) should mute/fade clip audio by the supplied gain.
 */
export function EditorTransitionPreview({clips, time, renderLayer}) {
  const preview = editorTransitionPreviewAt(clips, time);
  return <div aria-hidden="true" data-preview-transition={preview.transition || 'none'}
    data-preview-supported={preview.supported ? 'true' : 'false'}
    style={{position: 'absolute', inset: 0, overflow: 'hidden', background: preview.background || 'black', pointerEvents: 'none'}}>
    {preview.layers.map(({clip, opacity, audioGain}) =>
      <div key={clip.id} style={{position: 'absolute', inset: 0, opacity, overflow: 'hidden', background: 'black'}}>
        {renderLayer(clip, audioGain)}
      </div>)}
  </div>;
}
