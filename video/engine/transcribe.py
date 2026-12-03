"""Whisper (sherpa-onnx, small.en int8) over overlapping windows of a song.

Whisper through sherpa-onnx gives text but no timestamps, so we decode short windows
(4 s long, every 0.5 s) and later match lyric lines to the windows whose text fits best.
"""
import os
import subprocess

import numpy as np

RATE = 16000


def load_audio(src: str, ffmpeg: str) -> np.ndarray:
    raw = subprocess.run(
        [ffmpeg, "-loglevel", "error", "-i", src, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def windows(model_dir: str, src: str, ffmpeg: str, win: float = 4.0, hop: float = 0.5, threads: int = 0):
    import sherpa_onnx  # imported here so the render step does not need it

    rec = sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=os.path.join(model_dir, "small.en-encoder.int8.onnx"),
        decoder=os.path.join(model_dir, "small.en-decoder.int8.onnx"),
        tokens=os.path.join(model_dir, "small.en-tokens.txt"),
        num_threads=threads or os.cpu_count() or 4,
    )
    a = load_audio(src, ffmpeg)
    dur = len(a) / RATE
    starts = []
    t = 0.0
    while t + 1.0 < dur:
        starts.append(t)
        t += hop
    # Decode in batches: sherpa-onnx runs a batch of streams in parallel.
    out = []
    batch = 8
    for i in range(0, len(starts), batch):
        group = []
        for t0 in starts[i : i + batch]:
            t1 = min(dur, t0 + win)
            s = rec.create_stream()
            s.accept_waveform(RATE, a[int(t0 * RATE) : int(t1 * RATE)])
            group.append((t0, t1, s))
        rec.decode_streams([g[2] for g in group])
        for t0, t1, s in group:
            out.append({"t0": round(t0, 2), "t1": round(t1, 2), "text": s.result.text.strip()})
    return out, dur
