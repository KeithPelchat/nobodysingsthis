"""Photo video job, run inside a Vercel Sandbox (or locally for tests).

  python3 job.py setup  <model_dir>   download the Whisper model (once, in the template sandbox)
  python3 job.py analyze <work_dir>   time the lyric lines and transcribe the take
  python3 job.py render  <work_dir>   render every format in job.json

<work_dir> holds job.json, song.mp3 and photos/. Results go to <work_dir>/analysis.json
and <work_dir>/out/.
"""
import json
import os
import shutil
import sys
import time
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
FONTS = os.environ.get("VIDEO_FONTS") or os.path.join(HERE, "..", "fonts")
MODEL_URL = "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-whisper-small.en.tar.bz2"
MODEL_FILES = ("small.en-encoder.int8.onnx", "small.en-decoder.int8.onnx", "small.en-tokens.txt")


def ffmpeg_path():
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    found = shutil.which("ffmpeg")
    if found:
        return found
    import imageio_ffmpeg

    return imageio_ffmpeg.get_ffmpeg_exe()


def setup(model_dir):
    import tarfile
    import urllib.request

    os.makedirs(model_dir, exist_ok=True)
    if all(os.path.exists(os.path.join(model_dir, f)) for f in MODEL_FILES):
        print("model already present")
        return
    tmp = os.path.join(model_dir, "model.tar.bz2")
    urllib.request.urlretrieve(MODEL_URL, tmp)
    with tarfile.open(tmp, "r:bz2") as tar:
        for m in tar:
            name = os.path.basename(m.name)
            if m.isfile() and name in MODEL_FILES:
                src = tar.extractfile(m)
                with open(os.path.join(model_dir, name), "wb") as out:
                    shutil.copyfileobj(src, out)
    os.remove(tmp)
    missing = [f for f in MODEL_FILES if not os.path.exists(os.path.join(model_dir, f))]
    if missing:
        raise SystemExit(f"model files missing after download: {missing}")
    print("model ready")


def analyze(work):
    from align import line_times
    from transcribe import windows

    job = json.load(open(os.path.join(work, "job.json")))
    t0 = time.time()
    wins, duration = windows(job["model_dir"], os.path.join(work, "song.mp3"), ffmpeg_path())
    t1 = time.time()
    lines = line_times(job["beats"], job["plan"], wins, duration)
    res = {
        "duration": round(duration, 3),
        "windows": wins,
        "lines": lines,
        "seconds": {"transcribe": round(t1 - t0, 1), "align": round(time.time() - t1, 1)},
    }
    json.dump(res, open(os.path.join(work, "analysis.json"), "w"))
    print(json.dumps({"duration": res["duration"], "lines": len(lines), "seconds": res["seconds"]}))


def _render_one(args):
    work, fmt = args
    from render import render

    job = json.load(open(os.path.join(work, "job.json")))
    an = json.load(open(os.path.join(work, "analysis.json")))
    out = os.path.join(work, "out")
    t = time.time()
    render(
        job,
        an["lines"],
        os.path.join(work, "song.mp3"),
        an["duration"],
        os.path.join(work, "photos"),
        FONTS,
        os.path.join(out, f"video-{fmt}.mp4"),
        fmt,
        ffmpeg_path(),
        poster_path=os.path.join(out, f"poster-{fmt}.jpg"),
        log=lambda m: print(m, flush=True),
    )
    return fmt, round(time.time() - t, 1), os.path.getsize(os.path.join(out, f"video-{fmt}.mp4"))


def render_all(work):
    job = json.load(open(os.path.join(work, "job.json")))
    os.makedirs(os.path.join(work, "out"), exist_ok=True)
    fmts = job.get("formats") or ["9x16", "16x9"]
    with ProcessPoolExecutor(max_workers=len(fmts)) as ex:
        results = list(ex.map(_render_one, [(work, f) for f in fmts]))
    res = {f: {"seconds": s, "bytes": b} for f, s, b in results}
    json.dump(res, open(os.path.join(work, "out", "result.json"), "w"))
    print(json.dumps(res))


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    try:
        import pillow_heif  # noqa: F401  (lets Pillow open HEIC if one ever gets through)

        pillow_heif.register_heif_opener()
    except Exception:
        pass
    cmd, arg = sys.argv[1], sys.argv[2]
    {"setup": setup, "analyze": analyze, "render": render_all}[cmd](arg)
