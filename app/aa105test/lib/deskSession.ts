"use client";

// What is on the board, remembered for the lead it was opened from (owner,
// 2026-12-20: "it should remember the lead and session for it").
//
// The board is kept in this browser under the lead's id (lib/deskLink.ts): a
// refresh brings it back, and so does opening the simulator from the lead again.
// It never leaves the browser. Not touched for a day, it is deleted the next time
// this page opens.
//
// IndexedDB and not localStorage: the documents go in as they are, the PDF a
// report was read from included, so סיכום ללקוח and הצגת מסמך work after a refresh.

import { useEffect, useRef, useState } from "react";
import { deskKey } from "./deskLink";

const DB = "morgi-desk";
const STORE = "boards";
const DAY = 24 * 60 * 60_000;
/** The shape of what is kept. Raised when a board of the old shape cannot be read. */
const SHAPE = 1;

type Kept<T> = { key: string; at: number; shape: number; board: T };

let opening: Promise<IDBDatabase> | null = null;
const database = () =>
  (opening ??= new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "key" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
    r.onblocked = () => no(new Error("BLOCKED"));
  }));

/** One piece of work on the store; its request's answer once all of it is done. */
async function work<R>(run: (s: IDBObjectStore) => IDBRequest<R> | void): Promise<R | undefined> {
  const db = await database();
  return new Promise((ok, no) => {
    const tx = db.transaction(STORE, "readwrite");
    const r = run(tx.objectStore(STORE));
    tx.oncomplete = () => ok(r?.result);
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
const fresh = (k?: Kept<unknown>) => !!k && k.shape === SHAPE && Date.now() - k.at < DAY;
const sweep = () =>
  work((s) => {
    const all = s.openCursor();
    all.onsuccess = () => {
      if (!all.result) return;
      if (!fresh(all.result.value as Kept<unknown>)) all.result.delete();
      all.result.continue();
    };
  });
const read = <T,>(key: string) => work<Kept<T> | undefined>((s) => s.get(key)).then((k) => (fresh(k) ? k!.board : null));
const write = <T,>(key: string, board: T | null) =>
  work<IDBValidKey | undefined>((s) => void (board ? s.put({ key, at: Date.now(), shape: SHAPE, board } satisfies Kept<T>) : s.delete(key)));

/**
 * Keeps `board` for the lead, and hands back what was kept when the page opens.
 * `null` = nothing on it worth keeping. Returns whether what is on screen is
 * safely kept: leaving the page then loses nothing.
 */
export function useDeskSession<T>(on: boolean, board: T | null, restore: (board: T) => void): boolean {
  const key = on ? deskKey() : "";
  const [ready, setReady] = useState(false);
  const [kept, setKept] = useState<T | null>(null);
  const back = useRef(restore);
  back.current = restore;

  useEffect(() => {
    if (!on) return;
    let alive = true;
    (key ? read<T>(key) : Promise.resolve(null))
      .then((b) => {
        if (!alive) return;
        if (b) back.current(b);
        if (key) setReady(true);
        return sweep();
      })
      // what could not be read is not written over either
      .catch((e) => console.warn("the kept board could not be read", e));
    return () => {
      alive = false;
    };
  }, [on, key]);

  const wrote = useRef(false);
  useEffect(() => {
    if (!ready || (!board && !wrote.current)) return;
    wrote.current = true;
    let alive = true;
    let sent = false;
    const save = () => {
      if (sent) return;
      sent = true;
      write(key, board).then(
        () => alive && setKept(board),
        (e) => console.warn("the board could not be kept", e)
      );
    };
    const t = window.setTimeout(save, 300);
    // leaving within that moment: write now, the browser finishes it
    window.addEventListener("pagehide", save);
    return () => {
      alive = false;
      window.clearTimeout(t);
      window.removeEventListener("pagehide", save);
    };
  }, [key, ready, board]);

  return !!board && kept === board;
}
