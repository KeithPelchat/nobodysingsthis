import { readFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Sandbox } from "@vercel/sandbox";
import { db, logEvent, type Order } from "@/lib/db";
import { BRAND, mockMode, STYLES, type StyleKey } from "@/lib/config";
import { alertOwner, sendVideoReady } from "@/lib/email";
import { readFileBuffer, readSong, saveFile } from "@/lib/storage";
import { VIDEO_AUTO_ATTEMPTS, VIDEO_FORMATS, VIDEO_MAX_ATTEMPTS, type VideoFormat } from "./config";
import type { Video, VideoOutput } from "./db";
import { planSlots, sectionPlan, songBeats } from "./slots";
import { checkTranscript } from "./transcriptCheck";

/**
 * The render job. Runs on Vercel Sandbox: a microVM forked from a template that already has
 * Python, ffmpeg, Pillow, sherpa-onnx and the Whisper model. Steps:
 *   1. analyze: Whisper transcribes the take in short windows and we time each lyric line
 *   2. transcript check: a word that is not in the lyrics holds the video for Keith
 *   3. render: both formats, uploaded to private Blob
 */

const TEMPLATE = "nst-video-tpl-v1";
const ROOT = "/vercel/sandbox";
const PY = `${ROOT}/venv/bin/python`;
const PY_DEPS = ["pillow==13.0.0", "numpy==2.5.5", "pillow-heif==1.9.0", "imageio-ffmpeg==0.8.2", "sherpa-onnx==2.0.3"];
const ENGINE_FILES = ["job.py", "transcribe.py", "align.py", "render.py"];
const FONT_FILES = ["Inter-ExtraBold.otf", "InterDisplay-Bold.otf"];

type Analysis = {
  duration: number;
  windows: { t0: number; t1: number; text: string }[];
  lines: { beat: number; start: number; end: number; centre: number; score: number; guessed: boolean }[];
  seconds: Record<string, number>;
};

/** Run one queued video. Safe to call twice: only one caller can claim the queued video. */
export async function runVideoJob(videoId: string): Promise<void> {
  const claimed = await db()<Video[]>`
    UPDATE videos SET status = 'rendering', render_attempts = render_attempts + 1,
      rendering_since = now(), last_error = NULL, updated_at = now()
    WHERE id = ${videoId} AND status = 'queued' AND render_attempts < ${VIDEO_MAX_ATTEMPTS}
    RETURNING *`;
  const video = claimed[0];
  if (!video) return;
  const orders = await db()<Order[]>`SELECT * FROM orders WHERE id = ${video.order_id}`;
  const order = orders[0];
  await logEvent(order?.id ?? null, "video_render_started", { video: video.id, attempt: video.render_attempts });
  let sbx: Sandbox | null = null;
  try {
    if (!order || !order.lyrics || !video.storyboard) throw new Error("Order, lyrics or storyboard missing");
    if (order.status === "refunded") throw new Error("Song order was refunded");
    const take = order.takes[video.storyboard.take] ?? order.takes[0];
    if (!take) throw new Error("No take to use");

    const started = Date.now();
    let outputs: Partial<Record<VideoFormat, VideoOutput>>;
    let timing: Record<string, unknown>;
    if (mockMode()) {
      // A recipient named "Rendertest" fails the first render (tests the automatic retry).
      if (order.recipient_name === "Rendertest" && video.render_attempts === 1) throw new Error("mock render failure");
      ({ outputs, timing } = await mockRender(video));
    } else {
      const job = buildJob(order, video);
      sbx = await jobSandbox(`nst-video-${video.id.slice(0, 8)}-${video.render_attempts}-${randomBytes(3).toString("hex")}`);
      await writeInputs(sbx, video, job, take.blobPath);

      const an = await sbx.runCommand({ cmd: PY, args: [`${ROOT}/engine/job.py`, "analyze", `${ROOT}/work`] });
      if (an.exitCode !== 0) throw new Error(`analyze failed: ${(await an.stderr()).slice(-800)}`);
      const analysis = JSON.parse((await sbx.readFileToBuffer({ path: `${ROOT}/work/analysis.json` }))!.toString()) as Analysis;
      const sung = analysis.lines.map((l) => ({ start: l.start, end: l.end, text: job.beats[l.beat]?.text ?? "" }));
      const flags = checkTranscript(analysis.windows, order.lyrics!, sung);
      timing = { lines: analysis.lines, seconds: analysis.seconds, flags, transcript: sampleTranscript(analysis.windows) };

      if (flags.length && !video.release_checks) {
        await db()`
          UPDATE videos SET status = 'held', held_reason = ${`Transcript check: ${flags.map((f) => `"${mask(f.term)}" near ${f.at}s`).join(", ")}`},
            timing = ${db().json(timing as never)}, rendering_since = NULL, updated_at = now()
          WHERE id = ${video.id}`;
        await logEvent(order.id, "video_held", { video: video.id, flags: flags.map((f) => ({ ...f, term: mask(f.term) })) });
        await alertOwner("Video held: the take may sing a word that is not in the lyrics", {
          video: video.id,
          order: order.id,
          flags: flags.map((f) => `${mask(f.term)} near ${f.at}s, transcript: ${f.heard}`).join(" | "),
          review: `${BRAND.siteUrl}/api/admin/videos`,
        });
        return;
      }

      const rn = await sbx.runCommand({ cmd: PY, args: [`${ROOT}/engine/job.py`, "render", `${ROOT}/work`] });
      if (rn.exitCode !== 0) throw new Error(`render failed: ${(await rn.stderr()).slice(-800)}`);
      outputs = {};
      for (const fmt of VIDEO_FORMATS) {
        const mp4 = await sbx.readFileToBuffer({ path: `${ROOT}/work/out/video-${fmt}.mp4` });
        if (!mp4 || mp4.length < 10_000) throw new Error(`render produced no ${fmt} video`);
        const poster = await sbx.readFileToBuffer({ path: `${ROOT}/work/out/poster-${fmt}.jpg` });
        const tag = randomBytes(6).toString("hex");
        outputs[fmt] = {
          path: await saveFile(`videos/${video.id}/out/video-${fmt}-${tag}.mp4`, mp4, "video/mp4"),
          poster: poster ? await saveFile(`videos/${video.id}/out/poster-${fmt}-${tag}.jpg`, poster, "image/jpeg") : null,
          bytes: mp4.length,
        };
      }
    }
    timing = { ...timing, totalSeconds: Math.round((Date.now() - started) / 1000) };

    const done = await db()<Video[]>`
      UPDATE videos SET status = 'delivered', outputs = ${db().json(outputs as never)}, timing = ${db().json(timing as never)},
        delivered_at = now(), rendering_since = NULL, held_reason = NULL, updated_at = now()
      WHERE id = ${video.id} AND status = 'rendering'
      RETURNING *`;
    if (!done[0]) return; // refunded meanwhile
    // The song page (and so the video) stays up at least 30 days after the video is delivered.
    await db()`UPDATE orders SET expires_at = GREATEST(expires_at, now() + interval '30 days') WHERE id = ${order.id}`;
    await logEvent(order.id, "video_delivered", { video: video.id, seconds: timing.totalSeconds });
    // Email once: a re-render (Keith fixing a video) doesn't email the buyer again.
    if (!video.buyer_emailed_at) {
      try {
        await sendVideoReady({
          to: order.buyer_email,
          recipientName: order.recipient_name,
          link: `${BRAND.siteUrl}/video/${video.token}`,
          videoId: video.id,
          gift: Boolean(order.gift_token),
        });
        await db()`UPDATE videos SET buyer_emailed_at = now() WHERE id = ${video.id}`;
      } catch (e) {
        await alertOwner("Video ready email failed", { video: video.id, error: String(e) });
      }
    }
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 1000);
    console.error("video job failed", video.id, e);
    const retry = video.render_attempts < VIDEO_AUTO_ATTEMPTS;
    await db()`
      UPDATE videos SET status = ${retry ? "queued" : "failed"}, last_error = ${msg}, rendering_since = NULL, updated_at = now()
      WHERE id = ${video.id} AND status = 'rendering'`;
    await logEvent(order?.id ?? null, "video_render_failed", { video: video.id, attempt: video.render_attempts, error: msg });
    await alertOwner(retry ? "Video render failed, retrying once" : "Video render failed twice", {
      video: video.id,
      order: video.order_id,
      attempt: video.render_attempts,
      error: msg,
      admin: `${BRAND.siteUrl}/api/admin/videos`,
    });
    if (retry) await kickVideoJob(video.id);
  } finally {
    if (sbx) await sbx.delete().catch((e) => console.warn("sandbox delete failed", e));
  }
}

/** Start the job in a fresh function invocation (its own time limit), for retries. */
export async function kickVideoJob(videoId: string): Promise<void> {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    await alertOwner("Cannot start video job: CRON_SECRET is not set", { video: videoId });
    return;
  }
  try {
    const res = await fetch(`${BRAND.siteUrl}/api/internal/video-run`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ videoId }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (e) {
    await alertOwner("Could not start a video job", { video: videoId, error: String(e) });
  }
}

/** Show a flagged word with its middle hidden, for alerts and the admin page. */
export function mask(term: string): string {
  return term.length <= 2 ? term[0] + "*" : term[0] + "*".repeat(term.length - 2) + term[term.length - 1];
}

/** One window every 4 s, enough for a person to read along when reviewing a hold. */
function sampleTranscript(windows: Analysis["windows"]) {
  return windows.filter((_, i) => i % 8 === 0).map((w) => ({ t: Math.round(w.t0), text: w.text }));
}

export function buildJob(order: Order, video: Video) {
  const sb = video.storyboard!;
  const beats = songBeats(order.lyrics!);
  const slots = planSlots(beats, sb.order.length);
  const focus = new Map((video.analysis?.reviews ?? []).map((r) => [r.id, r.focus]));
  const items = new Map(video.photos.map((p) => [p.id, p]));
  return {
    beats,
    plan: sectionPlan(),
    slots: slots.map((s, i) => {
      const item = items.get(sb.order[i]);
      const clip = item?.kind === "clip";
      return {
        ...s,
        photo: `${sb.order[i]}.${clip ? "mp4" : "jpg"}`,
        focus: focus.get(sb.order[i]) ?? [0.5, 0.45],
        ...(clip ? { clip: true, seconds: item.seconds ?? null, w: item.w, h: item.h } : {}),
      };
    }),
    captions: sb.captions,
    recipient: order.recipient_name,
    title: order.lyrics!.title,
    tag: BRAND.siteUrl.replace(/^https?:\/\//, ""),
    formats: [...VIDEO_FORMATS],
    model_dir: `${ROOT}/whisper`,
    breakLabel: STYLES[order.style as StyleKey]?.breakLabel ?? "Instrumental break",
  };
}

async function writeInputs(sbx: Sandbox, video: Video, job: ReturnType<typeof buildJob>, songPath: string) {
  const here = process.cwd();
  const files: { path: string; content: Uint8Array | string }[] = [];
  for (const f of ENGINE_FILES) files.push({ path: `${ROOT}/engine/${f}`, content: await readFile(path.join(here, "video", "engine", f)) });
  for (const f of FONT_FILES) files.push({ path: `${ROOT}/fonts/${f}`, content: await readFile(path.join(here, "video", "fonts", f)) });
  files.push({ path: `${ROOT}/work/job.json`, content: JSON.stringify(job) });
  const song = await readSong(songPath);
  if (!song) throw new Error("Song file missing");
  files.push({ path: `${ROOT}/work/song.mp3`, content: new Uint8Array(await new Response(song.stream).arrayBuffer()) });
  await sbx.writeFiles(files);
  // Photos in small batches to keep each request modest; clips (a few MB each) one at a time.
  const used = new Set(video.storyboard!.order);
  const photos = video.photos.filter((p) => used.has(p.id) && p.kind !== "clip");
  for (let i = 0; i < photos.length; i += 6) {
    const batch = [];
    for (const p of photos.slice(i, i + 6)) {
      const buf = await readFileBuffer(p.path);
      if (!buf) throw new Error(`Photo ${p.id} missing`);
      batch.push({ path: `${ROOT}/work/photos/${p.id}.jpg`, content: new Uint8Array(buf) });
    }
    await sbx.writeFiles(batch);
  }
  for (const c of video.photos.filter((p) => used.has(p.id) && p.kind === "clip")) {
    const buf = await readFileBuffer(c.path);
    if (!buf) throw new Error(`Clip ${c.id} missing`);
    await sbx.writeFiles([{ path: `${ROOT}/work/photos/${c.id}.mp4`, content: new Uint8Array(buf) }]);
  }
}

/** A sandbox for one job, forked from the template (built on first use). */
async function jobSandbox(name: string): Promise<Sandbox> {
  const fork = () =>
    Sandbox.fork({ sourceSandbox: TEMPLATE, name, resources: { vcpus: 8 }, timeout: 25 * 60_000, persistent: false });
  try {
    return await fork();
  } catch (e) {
    console.warn("fork from video template failed, building the template", e);
  }
  await buildTemplate();
  return fork();
}

/**
 * One-time setup (about 5 minutes): Python packages and the Whisper model, then stop. A
 * persistent sandbox keeps its files when stopped, and forks start from that state.
 */
export async function buildTemplate(): Promise<void> {
  const old = await Sandbox.get({ name: TEMPLATE }).catch(() => null);
  if (old) await old.delete().catch(() => {});
  const sbx = await Sandbox.create({ name: TEMPLATE, persistent: true, resources: { vcpus: 4 }, timeout: 30 * 60_000 });
  const here = process.cwd();
  await sbx.writeFiles([{ path: `${ROOT}/engine/job.py`, content: await readFile(path.join(here, "video", "engine", "job.py")) }]);
  const script = [
    "set -e",
    `cd ${ROOT}`,
    `if command -v uv >/dev/null 2>&1; then uv venv --python python3 venv && uv pip install --python venv/bin/python ${PY_DEPS.join(" ")};`,
    `else python3 -m venv venv && venv/bin/pip install --quiet ${PY_DEPS.join(" ")}; fi`,
    `venv/bin/python engine/job.py setup ${ROOT}/whisper`,
    `venv/bin/python -c "import imageio_ffmpeg, sherpa_onnx, PIL; print('ok', imageio_ffmpeg.get_ffmpeg_exe())"`,
  ].join("\n");
  const r = await sbx.runCommand({ cmd: "bash", args: ["-lc", script] });
  if (r.exitCode !== 0) {
    const err = (await r.stderr()).slice(-1500);
    await sbx.delete().catch(() => {});
    throw new Error(`video template setup failed: ${err}`);
  }
  await sbx.stop();
}

/** Mock mode (local tests): no sandbox; stores a tiny fake MP4 so the flow can finish. */
async function mockRender(video: Video) {
  const outputs: Partial<Record<VideoFormat, VideoOutput>> = {};
  for (const fmt of VIDEO_FORMATS) {
    const fake = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(12_000)]);
    outputs[fmt] = { path: await saveFile(`videos/${video.id}/out/video-${fmt}-mock.mp4`, fake, "video/mp4"), poster: null, bytes: fake.length };
  }
  return { outputs, timing: { mock: true } as Record<string, unknown> };
}
