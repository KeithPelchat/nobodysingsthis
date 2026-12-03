import { errorJson } from "@/lib/http";
import { readFileRange } from "@/lib/storage";

/** Stream a private MP4 with byte-range support (Safari and iOS need it to play video). */
export async function serveVideo(req: Request, blobPath: string, downloadName: string | null): Promise<Response> {
  const range = req.headers.get("range");
  const file = await readFileRange(blobPath, range);
  if (!file) return errorJson("Not found", 404);
  const headers: Record<string, string> = {
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (file.size != null) headers["Content-Length"] = String(file.size);
  if (downloadName) headers["Content-Disposition"] = `attachment; filename="${downloadName.replace(/[^A-Za-z0-9 ._-]/g, "")}"`;
  if (file.contentRange) {
    headers["Content-Range"] = file.contentRange;
    return new Response(file.stream, { status: 206, headers });
  }
  return new Response(file.stream, { status: 200, headers });
}

export async function serveImage(blobPath: string): Promise<Response> {
  const file = await readFileRange(blobPath);
  if (!file) return errorJson("Not found", 404);
  return new Response(file.stream, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" },
  });
}

export function videoFileName(recipient: string, format: string): string {
  const safe = recipient.replace(/[^A-Za-z0-9 _-]/g, "").trim() || "song";
  return `${safe} video ${format === "9x16" ? "phone" : "TV"}.mp4`;
}
