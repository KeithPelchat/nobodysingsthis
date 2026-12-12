"""Render the photo video: the buyer's photos (and any short video clips) with slow pan and zoom, cut on lyric lines,
captions as each line is sung, a title over the intro, and a 3-second end card.

One pass per format. Frames are drawn with Pillow and piped to ffmpeg (H.264 + AAC).
"""
import math
import os
import subprocess

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

FPS = 30
FADE = 0.4  # crossfade between photos, seconds
END_CARD = 3.0  # seconds after the song ends
ZOOM = 0.08  # Ken Burns zoom range
PLATE = 1.10  # plates are drawn this much bigger than the frame, so zoomed-in frames stay sharp

INK = (29, 21, 48)
SUN = (255, 201, 74)
CREAM = (255, 248, 239)

FORMATS = {
    "9x16": {"size": (1080, 1920), "cap_y": 1390, "cap_font": 66, "cap_w": 900, "title_y": 760},
    "16x9": {"size": (1920, 1080), "cap_y": 905, "cap_font": 64, "cap_w": 1500, "title_y": 470},
}


def _font(fonts, name, size):
    return ImageFont.truetype(os.path.join(fonts, name), size)


def _wrap(draw, text, font, maxw):
    words, lines, cur = text.split(), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=font) <= maxw or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def _balanced(draw, text, font, maxw):
    """Wrap into as few lines as fit maxw, then even out their lengths (no one-word last line)."""
    lines = _wrap(draw, text, font, maxw)
    n = len(lines)
    if n < 2:
        return lines
    lo, hi = maxw // 3, maxw
    while hi - lo > 8:
        mid = (lo + hi) // 2
        if len(_wrap(draw, text, font, mid)) <= n:
            hi = mid
        else:
            lo = mid
    return _wrap(draw, text, font, hi)


def text_image(text, font, maxw, fill=(255, 255, 255), stroke=9, lh=1.18):
    """A tight RGBA image of centred, wrapped text with an outline."""
    probe = ImageDraw.Draw(Image.new("RGBA", (8, 8)))
    lines = _balanced(probe, text, font, maxw)
    h = int(font.size * lh)
    # The outline eats into the gaps between words, so widen each gap by the outline width.
    gap = probe.textlength(" ", font=font) + stroke
    def widths(l):
        return [probe.textlength(word, font=font) for word in l.split(" ")]
    w = int(max(sum(widths(l)) + gap * (len(l.split(" ")) - 1) for l in lines)) + 2 * stroke + 8
    img = Image.new("RGBA", (w, h * len(lines) + 2 * stroke + int(font.size * 0.3)), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for i, l in enumerate(lines):
        ws = widths(l)
        x = (w - (sum(ws) + gap * (len(ws) - 1))) / 2
        for word, ww in zip(l.split(" "), ws):
            d.text((x, stroke + i * h), word, font=font, fill=fill, anchor="la", stroke_width=stroke, stroke_fill=(0, 0, 0))
            x += ww + gap
    return img


def make_plate(photo, focus, W, H):
    """The photo laid out for a W x H frame, PLATE times bigger. Photos close to the frame's
    shape are cropped to fill it (around the subject); others sit on a blurred copy of themselves."""
    PW, PH = round(W * PLATE), round(H * PLATE)
    iw, ih = photo.size
    r_img, r_can = iw / ih, W / H
    fx, fy = focus
    if min(r_img / r_can, r_can / r_img) >= 0.72:
        s = max(PW / iw, PH / ih)
        sw, sh = iw * s, ih * s
        left = min(max(fx * sw - PW / 2, 0), sw - PW)
        top = min(max(fy * sh - PH / 2, 0), sh - PH)
        box = (left / s, top / s, (left + PW) / s, (top + PH) / s)
        return photo.resize((PW, PH), Image.LANCZOS, box=box), ((fx * sw - left) / PW, (fy * sh - top) / PH)
    # Blurred backdrop, then the whole photo on top.
    s = max(PW / iw, PH / ih)
    small = photo.resize((max(1, round(iw * s / 8)), max(1, round(ih * s / 8))), Image.BILINEAR)
    bg = small.filter(ImageFilter.GaussianBlur(6)).resize((round(iw * s), round(ih * s)), Image.BILINEAR)
    left, top = (bg.width - PW) // 2, (bg.height - PH) // 2
    bg = bg.crop((left, top, left + PW, top + PH))
    bg = Image.blend(bg, Image.new("RGB", bg.size, (0, 0, 0)), 0.35)
    s2 = min(PW * 0.96 / iw, PH * 0.96 / ih) if r_img < r_can else min(PW / iw, PH * 0.96 / ih)
    fg = photo.resize((round(iw * s2), round(ih * s2)), Image.LANCZOS)
    ox, oy = (PW - fg.width) // 2, (PH - fg.height) // 2
    bg.paste(fg, (ox, oy))
    return bg, ((ox + fx * fg.width) / PW, (oy + fy * fg.height) / PH)


def kb_box(plate_size, focus, k, zoom_in, W, H, zoom=ZOOM):
    """Crop box on the plate at progress k (0..1) of a shot."""
    PW, PH = plate_size
    e = k * k * (3 - 2 * k)
    z = 1 + zoom * (e if zoom_in else 1 - e)
    cw, ch = PW / z, PH / z
    # drift from centre towards the subject while zoomed in
    drift = e if zoom_in else 1 - e
    cx = PW / 2 + (focus[0] * PW - PW / 2) * 0.5 * drift
    cy = PH / 2 + (focus[1] * PH - PH / 2) * 0.5 * drift
    l = min(max(cx - cw / 2, 0), PW - cw)
    t = min(max(cy - ch / 2, 0), PH - ch)
    return (l, t, l + cw, t + ch)


class ClipReader:
    """Frames of a buyer's video clip, laid out like a photo plate (PLATE times the frame), read
    in order from an ffmpeg pipe. Close to the frame's shape it is cropped to fill; otherwise it
    sits on a blurred copy of itself. Past the clip's end the last frame holds (the slow zoom
    keeps moving). The clip's own sound is never used: the server already removed it."""

    def __init__(self, ffmpeg, path, W, H, iw, ih, frames):
        PW, PH = round(W * PLATE) // 2 * 2, round(H * PLATE) // 2 * 2
        self.size = (PW, PH)
        r_img, r_can = iw / ih, W / H
        if min(r_img / r_can, r_can / r_img) >= 0.72:
            vf = f"scale={PW}:{PH}:force_original_aspect_ratio=increase,crop={PW}:{PH}"
        else:
            bw, bh = max(2, PW // 8 // 2 * 2), max(2, PH // 8 // 2 * 2)
            fw, fh = int(PW * 0.96) // 2 * 2, int(PH * 0.96) // 2 * 2
            vf = (
                f"split=2[a][b];[a]scale={bw}:{bh}:force_original_aspect_ratio=increase,crop={bw}:{bh},"
                f"gblur=sigma=6,scale={PW}:{PH},colorchannelmixer=rr=0.65:gg=0.65:bb=0.65[bg];"
                f"[b]scale={fw}:{fh}:force_original_aspect_ratio=decrease[fg];"
                f"[bg][fg]overlay=(W-w)/2:(H-h)/2"
            )
        vf += f",fps={FPS},tpad=stop_mode=clone:stop_duration=3600,format=rgb24"
        self.p = subprocess.Popen(
            [ffmpeg, "-loglevel", "error", "-an", "-i", path, "-filter_complex", vf, "-frames:v", str(frames),
             "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
            stdout=subprocess.PIPE,
        )
        self.n = -1
        self.img = None

    def frame(self, t):
        """The plate at t seconds into this clip's shot (t only moves forward)."""
        want = max(0, int(round(t * FPS)))
        nbytes = self.size[0] * self.size[1] * 3
        while self.n < want:
            buf = self.p.stdout.read(nbytes)
            if len(buf) < nbytes:
                break  # out of frames: hold the last one
            self.img = Image.frombuffer("RGB", self.size, buf, "raw", "RGB", 0, 1)
            self.n += 1
        if self.img is None:
            raise RuntimeError("clip gave no frames")
        return self.img

    def close(self):
        try:
            self.p.kill()  # before closing the pipe, so ffmpeg doesn't log a broken pipe
            self.p.wait(timeout=5)
            self.p.stdout.close()
        except Exception:
            pass


def beat_times(beats, lines, duration):
    """Start time of every beat (intro, each line, the break). Lines come from the aligner."""
    by_beat = {l["beat"]: l for l in lines}
    starts = [0.0] * len(beats)
    for i, b in enumerate(beats):
        if b["kind"] == "line" and i in by_beat:
            starts[i] = by_beat[i]["start"]
        elif b["kind"] == "intro":
            starts[i] = 0.0
        else:  # the break (or a line with no timing): right after the previous line
            prev = next((by_beat[j] for j in range(i - 1, -1, -1) if j in by_beat), None)
            starts[i] = prev["end"] if prev else 0.0
    # keep strictly increasing, at least 1 s apart
    for i in range(1, len(starts)):
        if starts[i] < starts[i - 1] + 1.0:
            starts[i] = starts[i - 1] + 1.0
    return starts + [duration]


def shot_times(slots, beats, lines, duration):
    st = beat_times(beats, lines, duration)
    out = []
    for s in slots:
        u = s["units"][0]
        a, b = st[u["beat"]], st[u["beat"] + 1]
        out.append(a + (b - a) * u["part"] / u["parts"])
    out[0] = 0.0
    return out + [duration]


def render(job, lines, audio, duration, photos_dir, fonts, out_path, fmt, ffmpeg, poster_path=None, log=print):
    cfg = FORMATS[fmt]
    W, H = cfg["size"]
    slots, beats = job["slots"], job["beats"]
    cuts = shot_times(slots, beats, lines, duration)
    total = duration + END_CARD

    # Photos -> plates, clips -> frame readers (only two are kept open at a time)
    plates = {}

    def shot_start(i):
        """When slot i first shows: it fades in FADE/2 before its cut."""
        return 0.0 if i == 0 else cuts[i] - FADE / 2

    def plate(i):
        if i not in plates:
            for k in list(plates):
                if k < i - 1:
                    old = plates.pop(k)
                    if isinstance(old, ClipReader):
                        old.close()
            s = slots[i]
            path = os.path.join(photos_dir, s["photo"])
            if s.get("clip"):
                end = cuts[i + 1] + FADE / 2 + (0.6 if i == len(slots) - 1 else 0)
                frames = int(math.ceil((end - shot_start(i)) * FPS)) + 4
                plates[i] = ClipReader(ffmpeg, path, W, H, s.get("w") or W, s.get("h") or H, frames)
            else:
                im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
                plates[i] = make_plate(im, tuple(s.get("focus") or (0.5, 0.5)), W, H)
        return plates[i]

    def shot(i, t, k):
        """Slot i's frame at time t, k (0..1) of the way through its shot."""
        src = plate(i)
        if isinstance(src, ClipReader):
            pl = src.frame(t - shot_start(i))
            # Gentler zoom on video: the clip already moves.
            return pl.resize((W, H), Image.BILINEAR, box=kb_box(src.size, (0.5, 0.5), k, i % 2 == 0, W, H, ZOOM / 2))
        pl, foc = src
        return pl.resize((W, H), Image.BILINEAR, box=kb_box(pl.size, foc, k, i % 2 == 0, W, H))

    # Captions
    caps = []
    if job.get("captions", True):
        f = _font(fonts, "Inter-ExtraBold.otf", cfg["cap_font"])
        for l in lines:
            b = beats[l["beat"]]
            text = b["text"].strip()
            if b.get("spoken"):
                text = "“" + text.strip("\"“”") + "”"
            img = text_image(text, f, cfg["cap_w"])
            caps.append((l["start"], min(l["end"], duration), img, ((W - img.width) // 2, cfg["cap_y"] - img.height // 2)))

    # Title over the intro
    first_line = min((l["start"] for l in lines), default=6.0)
    title_end = max(2.5, min(first_line - 0.3, 7.0))
    title = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    big = _font(fonts, "InterDisplay-Bold.otf", 96 if fmt == "9x16" else 88)
    small = _font(fonts, "Inter-ExtraBold.otf", 52 if fmt == "9x16" else 48)
    t1 = text_image(f"A song for {job['recipient']}", big, W - 160, stroke=10)
    title.alpha_composite(t1, ((W - t1.width) // 2, cfg["title_y"] - t1.height))
    if job.get("title"):
        t2 = text_image(job["title"], small, W - 200, fill=SUN, stroke=8)
        title.alpha_composite(t2, ((W - t2.width) // 2, cfg["title_y"] + 20))
    title_box = title.getbbox()
    title_crop = title.crop(title_box)

    # End card
    end = Image.new("RGB", (W, H), INK)
    big2 = _font(fonts, "InterDisplay-Bold.otf", 104 if fmt == "9x16" else 96)
    e1 = text_image(f"A song for {job['recipient']}", big2, W - 160, fill=CREAM, stroke=0)
    end.paste(e1, ((W - e1.width) // 2, H // 2 - e1.height), e1)
    if job.get("title"):
        e2 = text_image(job["title"], small, W - 200, fill=SUN, stroke=0)
        end.paste(e2, ((W - e2.width) // 2, H // 2 + 24), e2)
    tag = text_image(job.get("tag") or "nobodysingsthis.com", _font(fonts, "Inter-ExtraBold.otf", 38), W, fill=(200, 192, 214), stroke=0)
    end.paste(tag, ((W - tag.width) // 2, H - (220 if fmt == "9x16" else 120)), tag)

    cmd = [
        ffmpeg, "-loglevel", "error", "-y",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", audio,
        "-map", "0:v", "-map", "1:a",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
        "-profile:v", "high", "-level", "4.2",
        "-c:a", "aac", "-b:a", "192k", "-af", "apad",
        "-t", f"{total:.3f}", "-movflags", "+faststart",
        out_path,
    ]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    n_frames = int(math.ceil(total * FPS))
    si = 0
    poster_at = int(min(first_line + 1.0, duration / 2) * FPS)
    for n in range(n_frames):
        t = n / FPS
        if t >= duration:
            k = min(1.0, (t - duration) / 0.5)
            if k < 1.0:
                fr = Image.blend(shot(len(slots) - 1, t, 1.0), end, k)
            else:
                fr = end
            p.stdin.write(fr.tobytes())
            continue
        while si + 1 < len(slots) and t >= cuts[si + 1] + FADE / 2:
            si += 1
        a, b = cuts[si], cuts[si + 1]
        k = min(1.0, max(0.0, (t - a) / max(0.1, b - a)))
        fr = shot(si, t, k)
        if si + 1 < len(slots) and t > cuts[si + 1] - FADE / 2:
            nb = cuts[si + 1]
            k2 = max(0.0, (t - nb) / max(0.1, cuts[si + 2] - nb))
            fr = Image.blend(fr, shot(si + 1, t, k2), (t - (nb - FADE / 2)) / FADE)
        if t < title_end + 0.4 and t > 0.3:
            alpha = min(1.0, (t - 0.3) / 0.4, (title_end + 0.4 - t) / 0.4)
            m = title_crop.getchannel("A")
            if alpha < 1.0:
                m = m.point(lambda v, a=alpha: int(v * a))
            fr.paste(title_crop, title_box[:2], m)
        # Never two captions at once: if lines overlap, the one that started last wins.
        on = [c for c in caps if c[0] <= t < c[1]]
        if on:
            _, _, img, pos = max(on, key=lambda c: c[0])
            fr.paste(img, pos, img)
        if poster_path and n == poster_at:
            fr.save(poster_path, quality=85)
        p.stdin.write(fr.tobytes())
        if n % (FPS * 20) == 0:
            log(f"{fmt}: {t:.0f}s of {total:.0f}s")
    for src in plates.values():
        if isinstance(src, ClipReader):
            src.close()
    p.stdin.close()
    if p.wait() != 0:
        raise RuntimeError(f"ffmpeg failed for {fmt}")
