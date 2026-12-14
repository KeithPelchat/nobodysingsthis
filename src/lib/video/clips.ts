import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import ffmpegStatic from "ffmpeg-static";
import { downloadToFile, saveFile } from "@/lib/storage";
import { CLIP_MAX_BYTES, CLIP_MAX_SECONDS, CLIP_MIN_SECONDS, CLIP_MIN_SHORT_SIDE, CLIP_TYPES } from "./config";
import type { VideoPhoto } from "./db";

/**
 * Video clips. The browser uploads the buyer's original file (up to 200 MB) straight to private
 * storage under videos/<id>/uploads/. Then the server keeps only what the video needs: the first
 * 10 seconds, upright, at most 1920 px, H.264, with no sound and no metadata (GPS included). It
 * also saves the first frame as the clip's preview and a 2x2 sheet of frames for the safety
 * check. The original is always deleted.
 */

export class ClipRejected extends Error {}

/** Where a buyer's browser may upload an original clip for this video. */
export function clipUploadPattern(videoId: string): RegExp {
  const exts = Object.keys(CLIP_TYPES).join("|");
  return new RegExp(`^videos/${videoId}/uploads/[0-9a-f]{16}\\.(${exts})$`);
}

function ffmpegBin(): string {
  const bin = process.env.FFMPEG || ffmpegStatic;
  if (!bin) throw new Error("ffmpeg is not available");
  return bin;
}

export function run(args: string[], timeoutMs = 240_000): Promise<{ code: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegBin(), args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    p.stderr.on("data", (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-20_000);
    });
    const timer = setTimeout(() => p.kill("SIGKILL"), timeoutMs);
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stderr });
    });
  });
}

export type ClipProbe = { seconds: number; hdr: boolean; hasVideo: boolean };

/** What ffmpeg says about the input: its length, and whether it is HDR (most iPhone videos are). */
export function parseProbe(stderr: string): ClipProbe {
  const d = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  const seconds = d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : 0;
  const videoLine = stderr.split("\n").find((l) => /Stream #\d+:\d+.*: Video:/.test(l)) ?? "";
  const hdr = /arib-std-b67|smpte2084/.test(videoLine);
  return { seconds, hdr, hasVideo: Boolean(videoLine) };
}

/** Scale so the long side is at most 1920 px, keeping even sizes for H.264. */
const SCALE =
  "scale=w='if(gte(iw,ih),min(1920,iw),-2)':h='if(gte(iw,ih),-2,min(1920,ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2";
/** HDR (HLG or PQ) to normal colours, so iPhone clips don't look grey and washed out. */
export const TONEMAP =
  "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv";

/** Turn an uploaded original into the files the video uses. Throws ClipRejected for bad files. */
export async function processClip(videoId: string, originalPath: string): Promise<VideoPhoto> {
  const dir = await mkdtemp(path.join(tmpdir(), "clip-"));
  try {
    const input = path.join(dir, "in" + path.extname(originalPath));
    if (!(await downloadToFile(originalPath, input))) throw new ClipRejected("We didn't receive that video. Please try again.");
    const size = (await stat(input)).size;
    if (size > CLIP_MAX_BYTES) throw new ClipRejected("That video is too big (over 200 MB). Try a shorter one.");

    const probe = parseProbe((await run(["-hide_banner", "-i", input], 30_000)).stderr);
    if (!probe.hasVideo) throw new ClipRejected("That file isn't a video we can read. Try an MP4 or MOV.");
    if (probe.seconds && probe.seconds < CLIP_MIN_SECONDS) throw new ClipRejected("That video is too short. Use one at least 1 second long.");

    const out = path.join(dir, "clip.mp4");
    const vf = [SCALE, probe.hdr ? TONEMAP : "", "fps=30", "format=yuv420p"].filter(Boolean).join(",");
    const enc = await run([
      "-hide_banner", "-y", "-i", input, "-t", String(CLIP_MAX_SECONDS),
      "-map", "0:v:0", "-an", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1",
      "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
      "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
      "-movflags", "+faststart", out,
    ]);
    if (enc.code !== 0) {
      console.warn("clip encode failed", enc.stderr.slice(-1500));
      throw new ClipRejected("We couldn't read that video. Try an MP4 or MOV from your phone.");
    }
    const kept = parseProbe((await run(["-hide_banner", "-i", out], 30_000)).stderr).seconds;
    if (kept < CLIP_MIN_SECONDS) throw new ClipRejected("That video is too short. Use one at least 1 second long.");
    const seconds = Math.min(CLIP_MAX_SECONDS, Math.round(kept * 100) / 100);

    // First frame (a little in, past any black start) as the preview.
    const posterJpg = path.join(dir, "poster.jpg");
    await run(["-hide_banner", "-y", "-ss", String(Math.min(0.3, seconds / 4)), "-i", out, "-frames:v", "1", "-q:v", "3", posterJpg], 60_000);
    let poster: Buffer;
    try {
      poster = await readFile(posterJpg);
    } catch {
      throw new ClipRejected("We couldn't read that video. Try an MP4 or MOV from your phone.");
    }
    const meta = await sharp(poster).metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;
    if (Math.min(w, h) < CLIP_MIN_SHORT_SIDE) throw new ClipRejected("That video is too small. Try a higher quality one.");
    const thumb = await sharp(poster).resize({ width: 768, height: 768, fit: "inside" }).jpeg({ quality: 80 }).toBuffer();

    // Four frames spread over the clip, tiled 2x2, for the photo check.
    const sheetJpg = path.join(dir, "sheet.jpg");
    const sheet = await run(
      [
        "-hide_banner", "-y", "-i", out,
        "-vf", `fps=${(4 / seconds).toFixed(4)},scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2,tile=2x2`,
        "-frames:v", "1", "-q:v", "4", sheetJpg,
      ],
      60_000,
    );
    if (sheet.code !== 0) throw new Error(`clip sheet failed: ${sheet.stderr.slice(-500)}`);

    const id = randomBytes(6).toString("hex");
    const mp4 = await readFile(out);
    return {
      id,
      kind: "clip",
      path: await saveFile(`videos/${videoId}/clips/${id}.mp4`, mp4, "video/mp4"),
      thumb: await saveFile(`videos/${videoId}/thumbs/${id}.jpg`, thumb, "image/jpeg"),
      sheet: await saveFile(`videos/${videoId}/sheets/${id}.jpg`, await readFile(sheetJpg), "image/jpeg"),
      w,
      h,
      bytes: mp4.length,
      seconds,
      at: new Date().toISOString(),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** How many of a video's items are clips. */
export const clipCount = (photos: VideoPhoto[]) => photos.filter((p) => p.kind === "clip").length;
