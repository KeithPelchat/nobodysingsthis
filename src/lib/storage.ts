import { put, get, del } from "@vercel/blob";
import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";

// Songs are stored PRIVATELY and only served through /api/song/..., which checks
// the order token and the 30-day expiry. Backend, in order of preference:
//   1. S3 (AWS):        S3_BUCKET set. Credentials come from the task/instance IAM role
//                       (or the standard AWS_* env vars); region from AWS_REGION.
//   2. Vercel Blob:     BLOB_READ_WRITE_TOKEN set.
//   3. Local disk:      ./.data/songs (development only).

type Backend = "s3" | "blob" | "local";
const backend = (): Backend =>
  process.env.S3_BUCKET ? "s3" : process.env.BLOB_READ_WRITE_TOKEN ? "blob" : "local";
const localDir = () => path.join(process.cwd(), ".data", "songs");

let s3: S3Client | null = null;
// S3_ENDPOINT is only for local testing against an S3 fake; leave it unset on AWS.
const s3Client = () =>
  (s3 ??= new S3Client(
    process.env.S3_ENDPOINT ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true } : {},
  ));
const bucket = () => process.env.S3_BUCKET as string;

export async function saveSong(orderId: string, audio: Buffer, contentType: string): Promise<string> {
  const name = `songs/${orderId}/${randomBytes(12).toString("hex")}.mp3`;
  switch (backend()) {
    case "s3":
      await s3Client().send(
        new PutObjectCommand({ Bucket: bucket(), Key: name, Body: audio, ContentType: contentType }),
      );
      return name;
    case "blob": {
      const res = await put(name, audio, { access: "private", contentType, addRandomSuffix: false });
      return res.pathname;
    }
    default: {
      const file = path.join(localDir(), name.replace(/^songs\//, ""));
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, audio);
      return name;
    }
  }
}

export async function readSong(key: string): Promise<{ stream: ReadableStream; size: number | null } | null> {
  switch (backend()) {
    case "s3":
      try {
        const res = await s3Client().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
        if (!res.Body) return null;
        return { stream: res.Body.transformToWebStream(), size: res.ContentLength ?? null };
      } catch (e) {
        if ((e as { name?: string }).name === "NoSuchKey") return null;
        throw e;
      }
    case "blob": {
      const res = await get(key, { access: "private" });
      if (!res || !res.stream) return null;
      return { stream: res.stream, size: res.blob.size ?? null };
    }
    default:
      try {
        const buf = await readFile(path.join(localDir(), key.replace(/^songs\//, "")));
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
}

export async function deleteSongs(keys: string[]): Promise<void> {
  if (!keys.length) return;
  switch (backend()) {
    case "s3":
      for (let i = 0; i < keys.length; i += 1000) {
        const res = await s3Client().send(
          new DeleteObjectsCommand({
            Bucket: bucket(),
            Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true },
          }),
        );
        if (res.Errors?.length) throw new Error(`S3 delete failed for ${res.Errors.length} file(s)`);
      }
      return;
    case "blob":
      await del(keys);
      return;
    default:
      await Promise.all(keys.map((p) => rm(path.join(localDir(), p.replace(/^songs\//, "")), { force: true })));
  }
}
