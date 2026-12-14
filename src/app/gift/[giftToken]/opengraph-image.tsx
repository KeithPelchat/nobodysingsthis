import { ImageResponse } from "next/og";
import { getOrderByGiftToken } from "@/lib/db";
import { CREAM, INK, OG_SIZE, PINK_DARK, brandImage, ogFonts } from "@/lib/og/brandCard";

export const alt = "A funny custom song, made just for you";
export const size = OG_SIZE;
export const contentType = "image/png";

// The card a text message shows when someone shares a gift link: the logo and who the song is for.
export default async function Image({ params }: { params: Promise<{ giftToken: string }> }) {
  const { giftToken } = await params;
  const order = await getOrderByGiftToken(giftToken).catch(() => null);
  const name = order?.recipient_name?.trim().slice(0, 40);
  const headline = name ? `A song for ${name}` : "A song, just for you";
  const mark = await brandImage("mark.png");
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          background: CREAM,
          fontFamily: "Fredoka",
          padding: "0 80px",
        }}
      >
        <img src={mark} width={360} height={360} alt="" />
        <div style={{ display: "flex", flexDirection: "column", marginLeft: 60, flex: 1 }}>
          <div style={{ fontSize: name && name.length > 14 ? 64 : 84, color: INK, lineHeight: 1.05 }}>{headline}</div>
          <div style={{ marginTop: 24, fontSize: 40, color: PINK_DARK }}>Tap to unwrap</div>
        </div>
      </div>
    ),
    { ...OG_SIZE, fonts: await ogFonts() },
  );
}
