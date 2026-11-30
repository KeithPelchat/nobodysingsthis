import type { Metadata } from "next";
import { Suspense } from "react";
import CreateFlow from "@/components/CreateFlow";
import { OCCASIONS, STYLES, STYLE_KEYS, TONES } from "@/lib/config";

export const metadata: Metadata = { title: "Make your song" };

export default function CreatePage() {
  const styles = STYLE_KEYS.map((k) => ({ key: k, label: STYLES[k].label, blurb: STYLES[k].blurb }));
  return (
    <div className="mx-auto max-w-xl px-4">
      <Suspense>
        <CreateFlow occasions={[...OCCASIONS]} tones={[...TONES]} styles={styles} />
      </Suspense>
    </div>
  );
}
