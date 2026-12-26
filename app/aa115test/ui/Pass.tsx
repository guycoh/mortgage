"use client";

// FROM ONE MIX TO THE NEXT. The table is a different one, with other columns, and the band over it opens or closes, so the page used to
// change in a single frame. Here what was there is held over what comes and lets go of it, and everything under the band goes to its new
// height instead of standing there. A mix that has just been made says so as well: its tab, the ground under it and the figures it opens
// are lit for a moment (keys.css), and the plates of its new rows are laid (refi.css). That is written on the page itself, because a state of the board would draw its thirty rows again.
//
// A class, for the one thing a hook cannot do: look at the page as it was, just before it changes.

import { Component, type RefObject } from "react";

type Was = { ghost: HTMLElement; top: number } | null;
type Props = { id: string | null; ids: string[]; sheet: RefObject<HTMLElement | null> };

export default class Pass extends Component<Props> {
  over: HTMLElement | null = null;
  timers: number[] = [];

  light() {
    this.dim();
    const lit = [".cr-mix-tab[data-on]", ".cr-mix-tabs > .cr-plate", ".cr-figs"].flatMap((q) => document.querySelector<HTMLElement>(q) ?? []);
    const sheet = document.querySelector<HTMLElement>(".cr-sheet");
    const covered = document.documentElement.dataset.optimizer !== undefined;
    // (The sheet is told at once, so that a plate is never seen whole before it is laid.)
    if (sheet) sheet.dataset.fresh = covered ? "covered" : "";
    const on = () => lit.forEach((x) => (x.dataset.fresh = ""));
    // the optimizer closes itself into the tab first
    if (!covered) on();
    else this.timers.push(window.setTimeout(on, 430));
    this.timers.push(window.setTimeout(() => this.dim(), 3000));
  }
  dim() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    document.querySelectorAll<HTMLElement>(".cr [data-fresh]").forEach((x) => delete x.dataset.fresh);
  }

  getSnapshotBeforeUpdate(was: Readonly<Props>): Was {
    const sheet = this.props.sheet.current;
    const view = sheet?.querySelector<HTMLElement>(":scope > .cr-view");
    if (!sheet || !view || was.id === this.props.id || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
    // (A drawing on a canvas is not copied with its element.)
    const ghost = view.querySelector("canvas") ? (view.cloneNode(false) as HTMLElement) : (view.cloneNode(true) as HTMLElement);
    ghost.style.top = `${view.offsetTop}px`;
    ghost.style.height = `${Math.min(view.offsetHeight, window.innerHeight)}px`;
    return { ghost, top: sheet.getBoundingClientRect().top };
  }

  componentDidUpdate(prev: Readonly<Props>, _state: unknown, was: Was) {
    const { id, ids } = this.props;
    // (Another client's board brings its own mixes: none of them is new.)
    if (id && id !== prev.id) {
      if (!prev.ids.includes(id) && prev.ids.some((x) => ids.includes(x))) this.light();
      else this.dim();
    }
    const sheet = this.props.sheet.current;
    if (!was || !sheet) return;
    this.over?.remove();
    const { ghost } = was;
    this.over = ghost;
    ghost.classList.add("cr-gone");
    ghost.removeAttribute("data-in");
    ghost.inert = true;
    ghost.setAttribute("aria-hidden", "true");
    ghost.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    ghost.querySelectorAll("[data-row]").forEach((x) => x.removeAttribute("data-row"));
    sheet.append(ghost);
    // (One lets go before the other comes: two tables of figures over each other cannot be read as either.)
    sheet.querySelector(":scope > .cr-view:not(.cr-gone)")?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.24 }, { opacity: 1 }], { duration: 420, easing: "ease-out" });
    ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: "ease-in", fill: "forwards" }).onfinish = () => {
      ghost.remove();
      if (this.over === ghost) this.over = null;
    };
    const by = was.top - sheet.getBoundingClientRect().top;
    if (Math.abs(by) > 1 && Math.abs(by) < 400) sheet.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: 460, easing: "cubic-bezier(0.2, 0.75, 0.25, 1)" });
  }

  componentWillUnmount() {
    this.over?.remove();
    this.dim();
  }

  render() {
    return null;
  }
}
