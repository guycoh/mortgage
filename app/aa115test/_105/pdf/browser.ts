// The mix PDF in the browser: its fonts and logo are read once, on the first
// document, and everything else happens on the advisor's machine. Nothing about
// the client is sent anywhere to make it.

import type { Assets, FaceMetrics } from "./pen";
import { drawMixPdf, type MixPdfInput } from "./draw";

const BASE = "/fonts/mix-pdf";

async function bytes(url: string): Promise<Uint8Array> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

let loaded: Promise<Assets> | null = null;
const faces: Record<string, Promise<Uint8Array>> = {};

export function loadAssets(): Promise<Assets> {
  if (!loaded) {
    loaded = (async () => {
      const [metrics, logo] = await Promise.all([
        fetch(`${BASE}/metrics.json`).then((r) => {
          if (!r.ok) throw new Error(`metrics: ${r.status}`);
          return r.json() as Promise<Record<string, FaceMetrics>>;
        }),
        bytes("/hachamm/images.png"),
      ]);
      return {
        metrics,
        logo,
        face: (name: string) => {
          if (!faces[name]) {
            faces[name] = bytes(`${BASE}/${name}.ttf`);
            faces[name].catch(() => delete faces[name]);
          }
          return faces[name];
        },
      };
    })();
    // a failed load is forgotten, so the next try is a real one
    loaded.catch(() => (loaded = null));
  }
  return loaded;
}

export const makeMixPdf = async (o: MixPdfInput) => drawMixPdf(o, await loadAssets());

export function downloadPdf(data: Uint8Array, name: string) {
  const href = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
