import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { put } from "@vercel/blob";
import { blobStorageEnabled, downloadToFile, saveFile } from "@/lib/storage";
import { parseProbe, run, TONEMAP } from "@/lib/video/clips";
import { REACTION_MAX_BYTES, REACTION_MAX_SECONDS, REACTION_TYPES } from "./config";

/**
 * Reaction videos. The browser uploads the original (up to 200 MB) straight to private storage
 * under reactions/<id>/uploads/. Here we copy its video and sound into a clean file without
 * re-encoding (so it stays fast and keeps the sound), dropping every metadata tag, chapter and
 * data track: that is where phones keep the location. Then a poster frame and a 2x3 sheet of
 * frames for the safety check. The original is always deleted by the caller.
 */

export class ReactionRejected extends Error {}

export function reactionUploadPattern(id: string): RegExp {
  const exts = Object.keys(REACTION_TYPES).join("|");
  return new RegExp(`^reactions/${id}/uploads/[0-9a-f]{16}\\.(${exts})$`);
}

export type ProcessedReaction = {
  path: string;
  poster: string;
  sheet: string;
  sheetJpeg: Buffer;
  seconds: number;
  bytes: number;
  w: number;
  h: number;
};

async function saveFromDisk(pathname: string, file: string, contentType: string): Promise<string> {
  if (blobStorageEnabled()) {
    const res = await put(pathname, createReadStream(file), {
      access: "private",
      contentType,
      addRandomSuffix: false,
      allowOverwrite: true,
      multipart: true,
    });
    return res.pathname;
  }
  return saveFile(pathname, await readFile(file), contentType);
}

export async function processReaction(id: string, originalPath: string): Promise<ProcessedReaction> {
  const dir = await mkdtemp(path.join(tmpdir(), "reaction-"));
  try {
    const inExt = path.extname(originalPath).toLowerCase();
    const input = path.join(dir, "in" + inExt);
    if (!(await downloadToFile(originalPath, input))) throw new ReactionRejected("We didn't receive that video. Please try again.");
    if ((await stat(input)).size > REACTION_MAX_BYTES) throw new ReactionRejected("That video is too big (over 200 MB). Try a shorter one, or film in 1080p instead of 4K.");

    const probeErr = (await run(["-hide_banner", "-i", input], 30_000)).stderr;
    const probe = parseProbe(probeErr);
    if (!probe.hasVideo) throw new ReactionRejected("That file isn't a video we can read. Try an MP4 or MOV.");
    if (probe.seconds && probe.seconds > REACTION_MAX_SECONDS + 1) throw new ReactionRejected("That video is longer than 5 minutes. Trim it and try again.");

    // WebM keeps its own container; everything else becomes MP4 (MOV's codecs copy straight in).
    const webm = inExt === ".webm";
    const out = path.join(dir, webm ? "reaction.webm" : "reaction.mp4");
    const hevc = /Video: hevc/.test(probeErr);
    const copy = await run([
      "-hide_banner", "-y", "-i", input,
      "-map", "0:v:0", "-map", "0:a:0?", "-dn", "-sn",
      "-map_metadata", "-1", "-map_chapters", "-1",
      "-c", "copy",
      ...(hevc && !webm ? ["-tag:v", "hvc1"] : []),
      ...(webm ? [] : ["-movflags", "+faststart"]),
      out,
    ]);
    if (copy.code !== 0) {
      console.warn("reaction remux failed", copy.stderr.slice(-1500));
      throw new ReactionRejected("We couldn't read that video. Try an MP4 or MOV from your phone.");
    }
    const kept = parseProbe((await run(["-hide_banner", "-i", out], 30_000)).stderr);
    const seconds = Math.round(kept.seconds * 100) / 100;
    if (!seconds) throw new ReactionRejected("We couldn't read that video. Try an MP4 or MOV from your phone.");

    // Poster: a frame a second in (past any black start), upright, normal colours.
    const tone = probe.hdr ? `,${TONEMAP}` : "";
    const posterJpg = path.join(dir, "poster.jpg");
    await run(
      ["-hide_banner", "-y", "-ss", String(Math.min(1, seconds / 4)), "-i", out, "-frames:v", "1", "-vf", `scale=720:720:force_original_aspect_ratio=decrease${tone}`, "-q:v", "3", posterJpg],
      60_000,
    );
    let poster: Buffer;
    try {
      poster = await readFile(posterJpg);
    } catch {
      throw new ReactionRejected("We couldn't read that video. Try an MP4 or MOV from your phone.");
    }
    const meta = await sharp(poster).metadata();
    const w = meta.width ?? 0;
    const h = meta.height ?? 0;

    // Six frames spread over the video, 2 across and 3 down, for the safety check.
    const sheetJpg = path.join(dir, "sheet.jpg");
    const sheet = await run(
      [
        "-hide_banner", "-y", "-i", out,
        "-vf", `fps=${(6 / Math.max(seconds, 1)).toFixed(4)}${tone},scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2,tile=2x3`,
        "-frames:v", "1", "-q:v", "4", sheetJpg,
      ],
      120_000,
    );
    if (sheet.code !== 0) throw new Error(`reaction sheet failed: ${sheet.stderr.slice(-500)}`);
    const sheetJpeg = await readFile(sheetJpg);
    const bytes = (await stat(out)).size;

    return {
      path: await saveFromDisk(`reactions/${id}/${path.basename(out)}`, out, webm ? "video/webm" : "video/mp4"),
      poster: await saveFile(`reactions/${id}/poster.jpg`, poster, "image/jpeg"),
      sheet: await saveFile(`reactions/${id}/sheet.jpg`, sheetJpeg, "image/jpeg"),
      sheetJpeg,
      seconds,
      bytes,
      w,
      h,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

