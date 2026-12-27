import json, os, sys
sys.path.insert(0, sys.argv[1])
from faster_whisper import WhisperModel
model = WhisperModel(sys.argv[2], device='cpu', compute_type='int8', local_files_only=True)
lang = None if sys.argv[4] == 'auto' else sys.argv[4]
segments, info = model.transcribe(sys.argv[3], language=lang, beam_size=5, vad_filter=True)
result = [{'start': round(s.start, 3), 'end': round(s.end, 3), 'text': s.text.strip()} for s in segments if s.text.strip()]
print(json.dumps({'language':info.language, 'segments':result}, ensure_ascii=False))
