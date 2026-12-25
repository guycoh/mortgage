// THE COLOUR SETS of ui/tones.css, for whoever draws them side by side or needs a colour in words (the browser tab's icon). The mark's
// four parts are in the order of brand/Credis.tsx's PARTS.

export type Tone = { id: string; name: string; foot: string; on: string[]; dark: string[] };

export const TONES: Tone[] = [
  { id: "sunset", name: "בורדו וכתום", foot: "#3a0f2c", on: ["#ff6a3d", "#ffc2a8", "#ff8e5e", "#3a0f2c"], dark: ["#ff8468", "#ffdb8c", "#ffa868", "#ffffff"] },
  { id: "ocean", name: "ים וטורקיז", foot: "#0b1b4a", on: ["#1e63ff", "#5ee0b0", "#12b0d0", "#0b1b4a"], dark: ["#5c8dff", "#86f0c8", "#35cde6", "#ffffff"] },
  { id: "iris", name: "סגול ותכלת", foot: "#1b1458", on: ["#5b53f0", "#a9a3ff", "#7c74ff", "#1b1458"], dark: ["#9385ff", "#6be6ec", "#78aaff", "#ffffff"] },
  { id: "jade", name: "ירקן וליים", foot: "#07322f", on: ["#12a586", "#a5eccb", "#2ccb96", "#07322f"], dark: ["#35d0ae", "#d2f58e", "#5ce8b4", "#ffffff"] },
  { id: "coral", name: "כחול לילה ואלמוג", foot: "#16213f", on: ["#ff5f62", "#ffc6c2", "#ff8d86", "#16213f"], dark: ["#ff7f7e", "#ffe0b8", "#ffab98", "#ffffff"] },
  { id: "orchid", name: "חציל ופוקסיה", foot: "#2a1148", on: ["#e0439b", "#f8c0e0", "#f07cbf", "#2a1148"], dark: ["#f472b6", "#ffd0ea", "#c99bff", "#ffffff"] },
  { id: "honey", name: "יער ודבש", foot: "#12352a", on: ["#e79a17", "#fbe0a3", "#f2ba4c", "#12352a"], dark: ["#f5b83f", "#cdeb9a", "#ffd877", "#ffffff"] },
  { id: "sky", name: "קקאו ותכלת", foot: "#36201a", on: ["#2496e6", "#b9dffb", "#6cbdf3", "#36201a"], dark: ["#5fb8f5", "#ffdcb0", "#9ad7ff", "#ffffff"] },
  { id: "lime", name: "גרפיט וליים", foot: "#20262b", on: ["#84b81c", "#dcf0a6", "#aed649", "#20262b"], dark: ["#a9dc3f", "#f2ffc9", "#cbee7d", "#ffffff"] },
];

const KEY = "credis-tone";
export const toneNow = () => TONES.find((t) => t.id === document.documentElement.dataset.tone) ?? TONES[0];
export function keptTone(): Tone {
  try {
    return TONES.find((t) => t.id === localStorage.getItem(KEY)) ?? TONES[0];
  } catch {
    return TONES[0];
  }
}
export function wearTone(t: Tone, keep = true) {
  const { dataset } = document.documentElement;
  if (t.id === TONES[0].id) delete dataset.tone;
  else dataset.tone = t.id;
  if (!keep) return;
  try {
    localStorage.setItem(KEY, t.id);
  } catch {
    // (a browser that keeps nothing: the set lasts as long as the page)
  }
}
