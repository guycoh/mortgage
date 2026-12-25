"use client";

// THE SOLVING BEHIND תמהיל אופטימלי, apart from its screen (Optimal.tsx): the prices of the day, the client's facts, the build in its
// worker, what more the client could get, and the build inside bounds. Nothing is drawn here and nothing is worked out here: every
// figure is the engine's (lib/automix), which prices through the board's own priceLoan.

import { useEffect, useMemo, useRef, useState } from "react";
import type { ImportedLoan } from "@/app/aa115test/_102/lib/credit";
import type { Analysis } from "@/app/aa115test/_102/lib/analysis";
import type { Forecast } from "@/app/aa115test/_102/lib/forecast";
import { readProfile } from "@/app/aa115test/_102/lib/profile-cache";
import type { AbilityProfile } from "@/app/api/simulator/ability-profile/route";
import { BANKS, type MarketSnapshot } from "@/app/aa107test/lib/market";
import fallback from "@/app/aa107test/lib/market-snapshot.json";
import { lenderOf } from "@/app/aa115test/_102/lib/lenders";
import type { AnchorResultRow } from "@/lib/anchors/types";
import { askAnchors, askMarket } from "@/app/aa115test/lib/rates";
import { DEFAULT_PROFILE, HELPER_PARTS, type AutoMixInput, type AutoMixResult, type ClientProfile, type GoalId, type Headroom, type HelperPart } from "@/app/aa115test/lib/automix/types";
import type { MixBounds } from "@/app/aa115test/lib/automix/bounds";
import { conflictOf, toEngine, type PctBounds } from "./MixBounds";
import type { HelperShare, SolveReply, SolveRequest } from "./automix.worker";

export type Lien = "first" | "second" | null;

/** The goals a bounded build solves: the מחזור lines (איחוד leaves the mortgage, and its mix, as it is). */
const BOUNDED_GOALS: GoalId[] = ["balanced", "payment", "years", "savings", "stable"];

/** What was typed for a client, while the page is open: the sheet that is closed and opened again asks for nothing twice. */
const TYPED = new Map<string, { facts: Partial<ClientProfile>; asked: boolean }>();

export type SolveInput = {
  master: ImportedLoan[];
  forecast: Forecast | null;
  forecastOn: boolean;
  inflation: number;
  discountRate: number;
  clientName?: string;
  /** The board's reading of the credit report(s). null for a bank letter. */
  analysis: Analysis | null;
  /** The client's Fireberry card (read-only): income, property value and age. null = no client. */
  profileUrl?: string | null;
};

export function useSolve({ master, forecast, forecastOn, inflation, discountRate, clientName, analysis, profileUrl }: SolveInput) {
  const [market, setMarket] = useState<MarketSnapshot>(fallback as unknown as MarketSnapshot);
  const [marketReady, setMarketReady] = useState(false);
  /** Today's anchors for new money (null while the request is out). */
  const [anchorsToday, setAnchorsToday] = useState<AutoMixInput["anchorsToday"] | null>(null);
  const [anchorMeta, setAnchorMeta] = useState<Partial<Record<"prime" | "mlz" | "mz", AnchorResultRow>>>({});
  // (By the client's name: a spouse's report that adds debts is the same client. With no name, by the debts themselves.)
  const typedKey = clientName || master.map((l) => `${l.source_bank ?? ""}${Math.round(Number(l.amount) || 0)}`).join(",");
  // The bank starts at the client's own every time: remembered across clients, a Mizrahi file opened after a Hapoalim one was
  // priced as a move to Hapoalim (owner, 2026-11-28: "that should never happen or exist").
  const [profile, setProfile] = useState<ClientProfile>(() => ({ ...DEFAULT_PROFILE, bank: "system", ...TYPED.get(typedKey)?.facts }));
  /** The three facts were asked for, and the options are on the screen. Asked once for a client. */
  const [started, setStarted] = useState(() => !!TYPED.get(typedKey)?.asked);
  useEffect(() => {
    const { propertyValue, income, age, budget, cashOut, coPays, freeProperty } = profile;
    TYPED.set(typedKey, { facts: { propertyValue, income, age, budget, cashOut, coPays, freeProperty }, asked: started });
  }, [profile, typedKey, started]);
  const set = <K extends keyof ClientProfile>(k: K, v: ClientProfile[K]) => setProfile((p) => ({ ...p, [k]: v }));
  /** דרגה ראשונה or דרגה שנייה alone (AutoMixInput.liens). null: both, and the best of them all. */
  const [liens, setLiens] = useState<Lien>(null);
  /** The bank that holds the mortgage, when one does: the new money is refinanced there, and "system" carries it. */
  const ownBank = useMemo(() => {
    const names = new Set(
      master.filter((l) => !l.is_guarantor && l.group !== "loan" && (Number(l.amount) || 0) > 0).map((l) => lenderOf(l.source_bank).name)
    );
    const [only] = Array.from(names);
    return names.size === 1 && only && BANKS.some((b) => b.label === only) ? only : null;
  }, [master]);
  const [result, setResult] = useState<AutoMixResult | null>(null);
  // What more the client could get with the answer on screen (index.ts headroomOf): solved after it, apart.
  const [headroom, setHeadroom] = useState<Headroom | null>(null);
  const [headroomBusy, setHeadroomBusy] = useState(false);
  const solvedInput = useRef<AutoMixInput | null>(null);
  /** The debts the shown answer is about: edited on the board since, its figures of today are not today's any more. */
  const [solvedFor, setSolvedFor] = useState<ImportedLoan[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  // The market the new money is priced on. The bundled snapshot is always an
  // answer; the stored/live one replaces it when it arrives.
  useEffect(() => {
    let alive = true;
    askMarket()
      .then((s) => alive && setMarket(s))
      .catch(() => {})
      .finally(() => alive && setMarketReady(true));
    // A stale stored snapshot makes the route rebuild from the Bank of Israel,
    // which can take many seconds. The bundled snapshot answers meanwhile.
    const t = window.setTimeout(() => alive && setMarketReady(true), 2500);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, []);

  // What the card already knows fills the fields nobody has typed in yet. The
  // youngest borrower sets the term; the household's whole net income sets PTI.
  useEffect(() => {
    if (!profileUrl) return;
    let alive = true;
    readProfile<AbilityProfile>(profileUrl)
      .then((c) => {
        if (!alive || !c?.linked) return;
        const ages = [c.age1, c.age2].filter((a): a is number => !!a && a > 0);
        const income = [c.income1, c.income2, c.extraIncome1, c.extraIncome2].reduce<number>((a, x) => a + (x && x > 0 ? x : 0), 0);
        setProfile((p) => ({
          ...p,
          propertyValue: p.propertyValue ?? (c.propertyValue && c.propertyValue > 0 ? c.propertyValue : null),
          age: p.age ?? (ages.length ? Math.min(...ages) : null),
          income: p.income ?? (income > 0 ? income : null),
        }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [profileUrl]);

  // THE SOLVER RUNS IN A WORKER (automix.worker.ts): a large report takes about
  // a second for all goals, and the sheet must keep painting and typing while
  // it does. One worker for the life of the sheet; every request carries an id
  // and only the newest one's answer is taken. If a worker cannot be had (an
  // old browser, a blocked script, data that will not clone) the same engine
  // runs on the main thread instead — slower to the eye, identical in result.
  const worker = useRef<Worker | null>(null);
  const noWorker = useRef(false);
  const seq = useRef(0);
  /** The request the shown result answers: a provisional answer to an older question is dimmed like any other. */
  const [shownFor, setShownFor] = useState(0);
  /** The main worker is solving a request it has not answered yet. */
  const inFlight = useRef(false);
  /** The workers that serve an answer already shown (its ladder, its bounded build): a new question ends them. */
  const sideWorkers = useRef(new Set<Worker>());
  const spawn = () => new Worker(new URL("./automix.worker.ts", import.meta.url), { type: "module" });
  useEffect(() => {
    try {
      worker.current = spawn();
    } catch {
      noWorker.current = true;
    }
    const side = sideWorkers.current;
    return () => {
      worker.current?.terminate();
      worker.current = null;
      for (const w of side) w.terminate();
      side.clear();
    };
  }, []);

  // TODAY'S ANCHORS, from the source עדכון עוגנים reads, before anything is
  // solved: the mix is priced as of today, and its tab already carries today's
  // anchors (owner, 2026-11-28). One question for the three tracks new money is
  // written on. A 5-year bond anchor is a published family, the same at every
  // bank with a rule on record, so the client's own lender is asked when it has
  // one, else a bank that does; a value is taken only from the family the
  // engine's spread is measured over. Failing or slow (3 s), the engine's own
  // market anchors stand, as before.
  useEffect(() => {
    let alive = true;
    const WANT = { prime: "prime", mlz: "bond_unlinked", mz: "bond_linked" } as const;
    askAnchors(master)
      .then((d) => {
        if (!alive) return;
        const out: NonNullable<AutoMixInput["anchorsToday"]> = {};
        const meta: Partial<Record<"prime" | "mlz" | "mz", AnchorResultRow>> = {};
        for (const r of d.rows ?? []) {
          const t = r.rowId as keyof typeof WANT;
          if (!(t in WANT) || r.status !== "RESOLVED" || typeof r.anchor !== "number" || r.family !== WANT[t]) continue;
          out[t] = r.anchor;
          meta[t] = r;
        }
        setAnchorMeta(meta);
        setAnchorsToday(out);
      })
      .catch(() => alive && setAnchorsToday({}));
    const t = window.setTimeout(() => alive && setAnchorsToday((x) => x ?? {}), 3000);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [master]);

  // Solve after the frame that shows the sheet, and after a pause in typing.
  useEffect(() => {
    if (!marketReady || anchorsToday === null) return;
    setBusy(true);
    const id = ++seq.current;
    const input: AutoMixInput = { master, market, forecast, forecastOn, inflation, discountRate, profile, analysis, anchorsToday, ...(liens ? { liens } : {}) };
    const settle = (reply: SolveReply) => {
      if (reply.id !== seq.current) return; // answered an older question
      // The main lines, while the rest is solved: shown, and the build stays in flight (actions wait for the whole).
      if (reply.partial && reply.result?.ok) {
        solvedInput.current = input;
        setResult(reply.result);
        setShownFor(id);
        setSolvedFor(input.master);
        setFailed(null);
        return;
      }
      inFlight.current = false;
      if (reply.result) {
        solvedInput.current = input;
        setResult(reply.result);
        setShownFor(id);
        setSolvedFor(input.master);
        setFailed(reply.result.ok ? null : reply.result.reason ?? "לא ניתן לבנות תמהיל מהנתונים שבדוח");
      } else {
        setResult(null);
        setFailed(reply.error || "החישוב נכשל");
      }
      setBusy(false);
    };
    const onMain = () =>
      import("@/app/aa115test/lib/automix")
        .then((m) => settle({ id, result: m.buildAutoMix(input) }))
        .catch((e) => settle({ id, error: e instanceof Error ? e.message : "החישוב נכשל" }));
    const t = window.setTimeout(
      () => {
        // A new question: the answers being worked out for the old one are dropped, not waited for. A worker cannot
        // be interrupted, and one still solving made this request queue behind it (a large household takes 15–20 s
        // a build: an age or a value typed with pauses queued a full build per pause, and the answer wanted came
        // last). The old answer's ladder and bounded build stop too: they took the CPU the new solve needs.
        for (const sw of sideWorkers.current) sw.terminate();
        sideWorkers.current.clear();
        if (inFlight.current && worker.current && !noWorker.current) {
          worker.current.terminate();
          try {
            worker.current = spawn();
          } catch {
            worker.current = null;
            noWorker.current = true;
          }
        }
        const w = worker.current;
        if (!w || noWorker.current) return void onMain();
        inFlight.current = true;
        w.onmessage = (e: MessageEvent<SolveReply>) => settle(e.data);
        w.onerror = () => {
          // (One that was replaced by a newer question says nothing of this machine.)
          if (worker.current !== w) return;
          noWorker.current = true;
          if (id === seq.current) void onMain();
        };
        try {
          // A household with a mortgage and loans: its two largest nested builds in workers of their own, beside this
          // one, where the machine has the cores and the memory for them (automix.worker.ts). What each made is passed
          // on, and the helper ends: it keeps nothing the next question needs.
          const cores = typeof navigator === "undefined" ? 0 : navigator.hardwareConcurrency ?? 0;
          const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
          const owed = master.filter((l) => !l.is_guarantor && (Number(l.amount) || 0) > 0);
          const both = owed.some((l) => l.group === "loan") && owed.some((l) => l.group !== "loan");
          const helpers: HelperPart[] = [];
          if (both && cores >= 4 && memory >= 4)
            for (const part of HELPER_PARTS) {
              let h: Worker;
              try {
                h = spawn();
              } catch {
                break;
              }
              const side = sideWorkers.current;
              side.add(h);
              const pass = (given: HelperShare["given"]) => {
                h.terminate();
                side.delete(h);
                if (id === seq.current) w.postMessage({ id, part, given } satisfies HelperShare);
              };
              h.onmessage = (e: MessageEvent<SolveReply>) => pass(e.data.given ?? null);
              h.onerror = () => pass(null);
              h.postMessage({ id, input, part } satisfies SolveRequest);
              helpers.push(part);
            }
          const request: SolveRequest = { id, input, helpers };
          w.postMessage(request);
        } catch {
          noWorker.current = true;
          void onMain();
        }
      },
      result ? 450 : 40
    );
    return () => window.clearTimeout(t);
    // `result` only chooses the delay; it must not re-run the solve.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [master, market, marketReady, anchorsToday, forecast, forecastOn, inflation, discountRate, profile, analysis, liens]);

  // WHAT MORE THE CLIENT COULD GET, in a worker of its own: the ladder builds the goals at three more budgets
  // (a few seconds on a large household), and a keystroke's new solve must never queue behind it. A new answer
  // ends the old question (the worker is dropped, not asked to stop). No worker, no ladder: it is an extra.
  useEffect(() => {
    setHeadroom(null);
    const input = solvedInput.current;
    if (!result?.ok || result.provisional || !input || noWorker.current) return setHeadroomBusy(false);
    let w: Worker;
    try {
      w = spawn();
    } catch {
      return setHeadroomBusy(false);
    }
    const side = sideWorkers.current;
    side.add(w);
    const end = () => {
      w.terminate();
      side.delete(w);
    };
    setHeadroomBusy(true);
    w.onmessage = (e: MessageEvent<SolveReply>) => {
      setHeadroom(e.data.headroom ?? null);
      setHeadroomBusy(false);
      end();
    };
    w.onerror = () => {
      setHeadroomBusy(false);
      end();
    };
    try {
      const request: SolveRequest = { id: 0, input, headroomFor: result };
      w.postMessage(request);
    } catch {
      setHeadroomBusy(false);
      end();
    }
    return end;
  }, [result]);

  // גבולות תמהיל. The composer's bounds (whole percents), the engine's form of them, and why none can be met.
  const [bounds, setBounds] = useState<PctBounds>({});
  const engineBounds = useMemo(() => toEngine(bounds), [bounds]);
  const boundsConflict = useMemo(() => conflictOf(bounds), [bounds]);
  // Solved after a pause in typing ("2" on the way to "20" is not a question).
  const [boundsKey, setBoundsKey] = useState("");
  useEffect(() => {
    const k = engineBounds && !boundsConflict ? JSON.stringify(engineBounds) : "";
    const t = window.setTimeout(() => setBoundsKey(k), k ? 450 : 0);
    return () => window.clearTimeout(t);
  }, [engineBounds, boundsConflict]);
  const [bres, setBres] = useState<AutoMixResult | null>(null);
  const [bresBusy, setBresBusy] = useState(false);
  const [bresFailed, setBresFailed] = useState<string | null>(null);
  // THE BOUNDED BUILD, in a worker of its own, on the very input the answer on screen was solved from: every
  // מחזור goal again, inside the bounds. A new answer or new bounds end the old question (the worker is dropped).
  useEffect(() => {
    if (!boundsKey) {
      setBres(null);
      setBresBusy(false);
      setBresFailed(null);
      return;
    }
    // (A new answer makes the old bounded lines another household's: they go, never filed against it. Astra speed
    // review 2, P1: a picked bounded line of the old inputs stayed filable while the new bounded build ran.)
    setBres(null);
    const input = solvedInput.current;
    if (!result?.ok || result.provisional || !input) return;
    const request: SolveRequest = { id: 0, input: { ...input, bounds: JSON.parse(boundsKey), goals: BOUNDED_GOALS } };
    let alive = true;
    setBresBusy(true);
    setBresFailed(null);
    const done = (r: AutoMixResult | null, error?: string) => {
      if (!alive) return;
      setBres(r?.ok ? r : null);
      setBresFailed(r && !r.ok ? r.reason ?? "אין תמהיל בגבולות האלה" : error ? "החישוב בגבולות נכשל" : null);
      setBresBusy(false);
    };
    const onMain = () =>
      import("@/app/aa115test/lib/automix")
        .then((m) => done(m.buildAutoMix(request.input)))
        .catch((e) => done(null, e instanceof Error ? e.message : "failed"));
    let w: Worker | null = null;
    if (!noWorker.current)
      try {
        w = spawn();
      } catch {
        w = null;
      }
    if (!w) {
      void onMain();
      return () => {
        alive = false;
      };
    }
    const wk = w;
    const side = sideWorkers.current;
    side.add(wk);
    const end = () => {
      wk.terminate();
      side.delete(wk);
    };
    wk.onmessage = (e: MessageEvent<SolveReply>) => {
      done(e.data.result ?? null, e.data.error);
      end();
    };
    wk.onerror = () => {
      done(null, "worker");
      end();
    };
    try {
      wk.postMessage(request);
    } catch {
      end();
      void onMain();
    }
    return () => {
      alive = false;
      end();
    };
  }, [result, boundsKey]);

  const solvedBounds = useMemo(() => (boundsKey ? (JSON.parse(boundsKey) as MixBounds) : null), [boundsKey]);
  /** The answer on the screen is of an older question. */
  const stale = busy && !(result?.provisional && shownFor === seq.current);

  return {
    profile, setProfile, set, started, setStarted, liens, setLiens, ownBank,
    result, solvedFor, failed, busy, stale, headroom, headroomBusy, anchorMeta,
    bounds, setBounds, boundsKey, boundsConflict, solvedBounds, bres, bresBusy, bresFailed,
  };
}
export type Solve = ReturnType<typeof useSolve>;
