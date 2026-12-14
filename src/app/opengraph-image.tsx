import { ImageResponse } from "next/og";
import { BRAND } from "@/lib/config";
import { CREAM, INK, OG_SIZE, brandImage, ogFonts } from "@/lib/og/brandCard";

export const alt = `${BRAND.name}: a funny custom song, made for them`;
export const size = OG_SIZE;
export const contentType = "image/png";

// The share card for the home page and any page without its own. No price on purpose.
export default async function Image() {
  const logo = await brandImage("stacked.png");
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: CREAM,
          fontFamily: "Fredoka",
        }}
      >
        <img src={logo} width={440} height={453} alt="" />
        <div style={{ marginTop: 28, fontSize: 52, color: INK }}>A funny custom song, made for them</div>
      </div>
    ),
    { ...OG_SIZE, fonts: await ogFonts() },
  );
}
