import { NextResponse } from "next/server";
import { ClaudeRefusal } from "./claude";

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorJson(message: string, status = 400, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

/** Turn unexpected errors into a friendly 5xx without leaking details. */
export function serverError(e: unknown, where: string) {
  console.error(`[${where}]`, e);
  if (e instanceof ClaudeRefusal) {
    return errorJson("We couldn't write lyrics from those details. Try rewording them a little.", 422);
  }
  return errorJson("Something went wrong on our side. Please try again in a moment.", 500);
}
