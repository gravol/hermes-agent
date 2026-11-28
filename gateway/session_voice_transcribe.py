"""``voice.transcribe`` on the session authority: stateless mobile dictation.

The mobile clone records 16 kHz WAV locally (Android SpeechRecognizer is dead on
GrapheneOS — the official app's own mic fails there too) and uploads it here for the
configured STT backend (faster-whisper). Deliberately host-mic-free: ``voice.record``
owns the host push-to-talk path; this verb only decodes base64 audio, transcribes it
in a worker thread, and returns the text. Contract: ``contracts/prompt_voice.py``.
"""
from __future__ import annotations

import asyncio
import base64
import contextlib
import os
import tempfile

from hermes_state_runtime import RuntimeStoreError

_MAX_BYTES = 12 * 1024 * 1024
_FORMATS = {"wav", "m4a", "mp3", "ogg", "flac", "webm", "aac"}


async def transcribe(connection, ref, params):
    if set(params) - {"audio_base64", "format", "profile"}:
        raise RuntimeStoreError("invalid_params")
    if "session:write" not in connection.actor.capabilities:
        raise RuntimeStoreError("permission_denied")
    b64 = params.get("audio_base64") or ""
    fmt = str(params.get("format") or "wav").lower().lstrip(".")
    if fmt not in _FORMATS:
        raise RuntimeStoreError("invalid_params")
    try:
        raw = base64.b64decode(b64)
    except Exception:
        raise RuntimeStoreError("invalid_params")
    if not raw or len(raw) > _MAX_BYTES:
        raise RuntimeStoreError("invalid_params")

    def _run() -> dict:
        from tools.voice_mode import transcribe_recording
        path = None
        try:
            fd, path = tempfile.mkstemp(suffix=f".{fmt}")
            with os.fdopen(fd, "wb") as fh:
                fh.write(raw)
            return transcribe_recording(path)
        finally:
            if path:
                with contextlib.suppress(Exception):
                    os.unlink(path)

    result = await asyncio.to_thread(_run)
    if not result.get("success"):
        raise RuntimeStoreError(str(result.get("error", "transcription failed")))
    return {
        "transcript": result.get("transcript", ""),
        "filtered": bool(result.get("filtered")),
        "no_speech": bool(result.get("no_speech")),
    }
