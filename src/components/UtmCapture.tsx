"use client";

import { useEffect } from "react";

const KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
const STORE = "fs_utm";

/** Remember the reel's UTM tags (first touch wins) so they reach the order. */
export default function UtmCapture() {
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const found: Record<string, string> = {};
      for (const k of KEYS) {
        const v = params.get(k);
        if (v) found[k] = v.slice(0, 200);
      }
      if (Object.keys(found).length && !localStorage.getItem(STORE)) {
        localStorage.setItem(STORE, JSON.stringify(found));
      }
    } catch {
      /* storage blocked: tags just won't be kept */
    }
  }, []);
  return null;
}

export function readUtm(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    Object.assign(out, JSON.parse(localStorage.getItem(STORE) || "{}"));
  } catch {
    /* ignore */
  }
  try {
    // Tags on the current URL also count (someone lands straight on /create).
    const params = new URLSearchParams(window.location.search);
    for (const k of KEYS) {
      const v = params.get(k);
      if (v && !out[k]) out[k] = v.slice(0, 200);
    }
  } catch {
    /* ignore */
  }
  return out;
}
