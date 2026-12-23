"use client";
// What the lenders' own people said, where it is kept: on the office's own computer (app/api/aa111/evidence). On any other
// address nothing is asked for and nothing is shown.
import { useEffect, useState } from "react";

/** A lender's rule as its own people, or the office's senior staff, said it on the phone, and the client it matters to. No condition: every client. */
export type Said = { t: string; /** When it was said, mm/yyyy. */ d: string; /** Up to this value of the home. */ value?: number; lien?: "first" | "second"; /** From this share of the home. */ ltv?: number; /** From this age. */ age?: number; /** From this share of the income. */ pti?: number; signs?: string[] };
export type Evidence = { says?: Record<string, Said[]> };

let asked: Promise<Evidence | null> | null = null;
const HERE = /^(localhost|127\.0\.0\.1|\[::1\])$/;
const ask = () =>
  (asked ??= HERE.test(window.location.hostname)
    ? fetch("/api/aa111/evidence")
        .then((r) => (r.ok ? (r.json() as Promise<Evidence>) : null))
        .catch(() => null)
    : Promise.resolve(null));

export function useEvidence(): Evidence | null {
  const [e, setE] = useState<Evidence | null>(null);
  useEffect(() => {
    let on = true;
    ask().then((x) => on && setE(x));
    return () => {
      on = false;
    };
  }, []);
  return e;
}
