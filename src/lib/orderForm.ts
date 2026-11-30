import { z } from "zod";
import { DETAIL_MAX_CHARS, MAX_DETAILS, OCCASIONS, STYLE_KEYS, TONES, VOICES } from "./config";

// Shared by the form (client) and the API (server) so the rules match.

export const FIELD_LABELS: Record<string, string> = {
  recipientName: "Their name or nickname",
  relationship: "How you know them",
  occasion: "Occasion",
  tone: "Tone",
  style: "Music style",
  voice: "Voice",
  detail0: "Funny detail 1",
  detail1: "Funny detail 2",
  detail2: "Funny detail 3",
  buyerEmail: "Your email",
  title: "Song title",
  verse1: "Verse 1",
  preChorus: "Pre-chorus",
  chorus: "Chorus",
  verse2: "Verse 2",
  outro: "Spoken outro",
};

export const OrderFormSchema = z.object({
  recipientName: z
    .string()
    .trim()
    .min(1, "Add their first name or nickname.")
    .max(40, "Keep the name under 40 characters."),
  relationship: z.string().trim().min(1, "Tell us how you know them.").max(60, "Keep this under 60 characters."),
  occasion: z.enum(OCCASIONS, { error: "Pick an occasion." }),
  tone: z.enum(TONES, { error: "Pick a tone." }),
  style: z.enum(STYLE_KEYS as [string, ...string[]], { error: "Pick a music style." }),
  voice: z.enum(VOICES, { error: "Pick a voice." }),
  details: z
    .array(z.string().trim().max(DETAIL_MAX_CHARS, `Keep each detail under ${DETAIL_MAX_CHARS} characters.`))
    .max(MAX_DETAILS)
    .default([]),
  buyerEmail: z.string().trim().min(1, "Add your email so we can send the song.").email("Check your email address."),
  utm: z.record(z.string(), z.string().max(200)).optional(),
});

export type OrderForm = z.infer<typeof OrderFormSchema>;

/** Map zod issues to { field: message } using the form's field ids. */
export function fieldErrors(err: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of err.issues) {
    let key = String(issue.path[0] ?? "form");
    if (key === "details" && typeof issue.path[1] === "number") key = `detail${issue.path[1]}`;
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export function cleanUtm(input: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input) return out;
  for (const k of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const v = input[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, 200);
  }
  return out;
}
