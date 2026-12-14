import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Shared bits for the link-preview cards (home and gift). Fredoka 700 is the site's display font (OFL).
export const OG_SIZE = { width: 1200, height: 630 };
export const CREAM = "#fff8ef";
export const INK = "#1d1530";
export const PINK_DARK = "#b92d5f";

const assets = join(process.cwd(), "src/assets");

export async function ogFonts() {
  const data = await readFile(join(assets, "fonts/fredoka-700.woff"));
  return [{ name: "Fredoka", data, style: "normal" as const, weight: 700 as const }];
}

export async function brandImage(file: "stacked.png" | "mark.png") {
  const data = await readFile(join(assets, "brand", file));
  return `data:image/png;base64,${data.toString("base64")}`;
}
