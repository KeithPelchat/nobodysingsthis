import { put, get, del } from "@vercel/blob";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

// Songs are stored as PRIVATE blobs and only served through /api/song/... which
// checks the order token and the 30-day expiry. Without a Blob token (local dev),
// files go to ./.data/songs instead.

const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);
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
