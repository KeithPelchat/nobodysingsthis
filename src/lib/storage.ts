import { put, get, del, list } from "@vercel/blob";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { isProduction } from "./config";

// Songs are stored as PRIVATE blobs and only served through /api/song/... which
// checks the order token and the 30-day expiry. On Vercel, connecting the Blob store
// to the project sets BLOB_STORE_ID + VERCEL_OIDC_TOKEN, which the SDK uses (a
// BLOB_READ_WRITE_TOKEN also works). Without either (local dev), files go to
// ./.data/songs. In production that fallback is refused: Vercel's disk is not kept.

const blobEnabled = () => {
  if (process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID) return true;
  if (isProduction()) throw new Error("No Blob store connected: connect a private Blob store to the project");
  return false;
};
/** True when files go to Vercel Blob (always in production), false for local ./.data files. */
export const blobStorageEnabled = () => blobEnabled();
const localDir = () => path.join(process.cwd(), ".data", "songs");

export async function saveSong(orderId: string, audio: Buffer, contentType: string): Promise<string> {
  const name = `songs/${orderId}/${randomBytes(12).toString("hex")}.mp3`;
  if (blobEnabled()) {
    const res = await put(name, audio, { access: "private", contentType, addRandomSuffix: false });
    return res.pathname;
  }
  const file = path.join(localDir(), name.replace(/^songs\//, ""));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, audio);
  return name;
}

export async function readSong(blobPath: string): Promise<{ stream: ReadableStream; size: number | null } | null> {
  if (blobEnabled()) {
    const res = await get(blobPath, { access: "private" });
    if (!res || !res.stream) return null;
    return { stream: res.stream, size: res.blob.size ?? null };
  }
  try {
    const buf = await readFile(path.join(localDir(), blobPath.replace(/^songs\//, "")));
    return {
      stream: new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array(buf));
          c.close();
        },
      }),
      size: buf.length,
    };
  } catch {
    return null;
  }
}

export async function deleteSongs(blobPaths: string[]): Promise<void> {
  if (!blobPaths.length) return;
  if (blobEnabled()) {
    await del(blobPaths);
    return;
  }
  await Promise.all(
    blobPaths.map((p) => rm(path.join(localDir(), p.replace(/^songs\//, "")), { force: true })),
  );
}

// ---- Generic private files (photo video add-on: photos, previews, rendered videos) ----
// Same rules as songs: private blobs in production, ./.data/blob/<path> locally.

const localBlobDir = () => path.join(process.cwd(), ".data", "blob");
const safeLocal = (p: string) => path.join(localBlobDir(), p.replace(/\.\.+/g, "_"));

export async function saveFile(pathname: string, body: Buffer, contentType: string): Promise<string> {
  if (blobEnabled()) {
    const res = await put(pathname, body, { access: "private", contentType, addRandomSuffix: false, allowOverwrite: true });
    return res.pathname;
  }
  const file = safeLocal(pathname);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
  return pathname;
}

export type FileRead = {
  stream: ReadableStream;
  size: number | null;
  /** Set when a byte range was asked for and served: "bytes a-b/total". */
  contentRange: string | null;
};

/** Read a private file, optionally a byte range ("bytes=0-1023"), for video seeking in Safari. */
export async function readFileRange(pathname: string, range?: string | null): Promise<FileRead | null> {
  if (blobEnabled()) {
    const res = await get(pathname, { access: "private", ...(range ? { headers: { Range: range } } : {}) });
    if (!res || !res.stream) return null;
    const cr = res.headers.get("content-range");
    const len = res.headers.get("content-length");
    return { stream: res.stream, size: len ? Number(len) : (res.blob.size ?? null), contentRange: cr };
  }
  let buf: Buffer;
  try {
    buf = await readFile(safeLocal(pathname));
  } catch {
    return null;
  }
  let contentRange: string | null = null;
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
  if (m && (m[1] || m[2])) {
    const total = buf.length;
    let a = m[1] ? Number(m[1]) : total - Number(m[2]);
    let b = m[1] && m[2] ? Number(m[2]) : total - 1;
    a = Math.max(0, a);
    b = Math.min(total - 1, b);
    if (a <= b) {
      buf = buf.subarray(a, b + 1);
      contentRange = `bytes ${a}-${b}/${total}`;
    }
  }
  const bytes = new Uint8Array(buf);
  return {
    stream: new ReadableStream({
      start(c) {
        c.enqueue(bytes);
        c.close();
      },
    }),
    size: bytes.length,
    contentRange,
  };
}

export async function readFileBuffer(pathname: string): Promise<Buffer | null> {
  const r = await readFileRange(pathname);
  if (!r) return null;
  return Buffer.from(await new Response(r.stream).arrayBuffer());
}

export async function deleteFiles(pathnames: string[]): Promise<void> {
  if (!pathnames.length) return;
  if (blobEnabled()) {
    for (let i = 0; i < pathnames.length; i += 100) await del(pathnames.slice(i, i + 100));
    return;
  }
  await Promise.all(pathnames.map((p) => rm(safeLocal(p), { force: true })));
}

/** Copy a private file to a local path (for ffmpeg), streaming so big videos don't sit in memory. */
export async function downloadToFile(pathname: string, dest: string): Promise<boolean> {
  const r = await readFileRange(pathname);
  if (!r) return false;
  await pipeline(Readable.fromWeb(r.stream as import("node:stream/web").ReadableStream), createWriteStream(dest));
  return true;
}

/**
 * Local development only: write an uploaded body to ./.data/blob/<path>, stopping past maxBytes.
 * In production, browsers upload straight to Blob instead.
 */
export async function saveLocalStream(pathname: string, body: ReadableStream<Uint8Array>, maxBytes: number): Promise<number> {
  if (blobEnabled()) throw new Error("saveLocalStream is for local development only");
  const file = safeLocal(pathname);
  await mkdir(path.dirname(file), { recursive: true });
  let n = 0;
  const limited = Readable.fromWeb(body as import("node:stream/web").ReadableStream).map((chunk: Buffer) => {
    n += chunk.length;
    if (n > maxBytes) throw new Error("too big");
    return chunk;
  });
  try {
    await pipeline(limited, createWriteStream(file));
  } catch (e) {
    await rm(file, { force: true });
    throw e;
  }
  return n;
}

/** Delete every file under a folder (for leftovers such as an upload that was never processed). */
export async function deletePrefix(prefix: string): Promise<void> {
  if (blobEnabled()) {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, limit: 1000 });
      if (page.blobs.length) await del(page.blobs.map((b) => b.pathname));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    return;
  }
  await rm(safeLocal(prefix), { recursive: true, force: true });
}
