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

import { buildAutoMix, headroomOf } from "@/app/aa111test/lib/automix";
import type { AutoMixInput, AutoMixResult, Headroom } from "@/app/aa111test/lib/automix/types";

export type SolveRequest = { id: number; input: AutoMixInput; headroomFor?: AutoMixResult };
export type SolveReply = { id: number; result?: AutoMixResult; headroom?: Headroom | null; error?: string; partial?: boolean };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<SolveRequest>) => void) | null;
  postMessage: (m: SolveReply) => void;
};

scope.onmessage = (e) => {
  const { id, input, headroomFor } = e.data;
  try {
    if (headroomFor) scope.postMessage({ id, headroom: headroomOf(input, headroomFor) });
    // The main lines as soon as they stand (a provisional result), then the whole answer.
    else scope.postMessage({ id, result: buildAutoMix({ ...input, onPartial: (r) => scope.postMessage({ id, result: r, partial: true }) }) });
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};
