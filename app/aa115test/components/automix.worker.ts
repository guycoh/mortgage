// תמהיל אופטימלי — the solver, off the main thread (/aa111test's sheet and its own engine, app/aa111test/lib/automix).
//
// A 27-row report takes about a second to solve for every goal (several MILPs
// per goal, two bank structures on some files). On the main thread that is a
// second in which the sheet cannot paint, scroll or take a keystroke. The
// engine is pure — no DOM, no window, plain data in and out — so it runs here
// unchanged, and the sheet stays live while it does.
//
// One request at a time is all the sheet ever wants answered; a newer request
// simply carries a higher id and the sheet ignores answers to older ones.
//
// A second kind of request follows an answer: `headroomFor` carries that answer,
// and the worker replies with what more the client could get (index.ts
// headroomOf: the budget ladder, a build per rung, and the rate cuts). It runs
// after the goals are on screen, so it never delays them.
//
// A large household's two biggest nested builds are worked out in workers of their own, beside this one (index.ts
// buildBeside, helperBuild; speed pass 2026-12-20): the sheet starts a helper per part, and hands what it made to the
// worker that solves the question. That worker goes as far as it can without them, waits for what it needs, and takes
// it; a helper that failed or is late is done without. The sheet is the same either way.

import { buildBeside, headroomOf, helperBuild, Waiting, type Help, type HelperPart } from "@/app/aa115test/lib/automix";
import type { AutoMixInput, AutoMixResult, Headroom } from "@/app/aa115test/lib/automix/types";

/** A question to solve (with the parts helpers are working out beside it), its headroom, or a helper's own part of it. */
export type SolveRequest = { id: number; input: AutoMixInput; headroomFor?: AutoMixResult; helpers?: HelperPart[]; part?: HelperPart };
/** What a helper made of its part, passed on to the worker that solves the question (null: it could not). */
export type HelperShare = { id: number; part: HelperPart; given: [string, AutoMixResult][] | null };
export type SolveReply = { id: number; result?: AutoMixResult; headroom?: Headroom | null; error?: string; partial?: boolean; part?: HelperPart; given?: [string, AutoMixResult][] };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<SolveRequest | HelperShare>) => void) | null;
  postMessage: (m: SolveReply) => void;
};

/** Past this a helper is done without (its worker may have been put to sleep or never started). */
const LATE_MS = 30_000;
let job: { id: number; help: Help; wake: (() => void) | null } | null = null;

async function solve({ id, input, helpers }: SolveRequest): Promise<void> {
  const mine: NonNullable<typeof job> = { id, help: { ready: new Map(), expecting: new Set(helpers ?? []) }, wake: null };
  job = mine;
  // The main lines as soon as they stand (a provisional result), then the whole answer.
  let onPartial: AutoMixInput["onPartial"] = (r) => scope.postMessage({ id, result: r, partial: true });
  for (;;) {
    const r = buildBeside({ ...input, onPartial }, mine.help);
    if (!(r instanceof Waiting)) return scope.postMessage({ id, result: r });
    onPartial = undefined;
    const late = setTimeout(() => {
      mine.help.expecting.delete(r.part);
      mine.wake?.();
    }, LATE_MS);
    while (job === mine && mine.help.expecting.has(r.part)) await new Promise<void>((ok) => (mine.wake = ok));
    clearTimeout(late);
    if (job !== mine) return;
  }
}

scope.onmessage = (e) => {
  const m = e.data;
  if ("given" in m) {
    if (job?.id !== m.id) return;
    for (const [k, r] of m.given ?? []) job.help.ready.set(k, r);
    job.help.expecting.delete(m.part);
    job.wake?.();
    return;
  }
  const { id, input, headroomFor, part } = m;
  const failed = (err: unknown) => scope.postMessage({ id, part, error: err instanceof Error ? err.message : String(err) });
  try {
    if (headroomFor) scope.postMessage({ id, headroom: headroomOf(input, headroomFor) });
    else if (part) scope.postMessage({ id, part, given: helperBuild(input, part) });
    else void solve(m).catch(failed);
  } catch (err) {
    failed(err);
  }
};
