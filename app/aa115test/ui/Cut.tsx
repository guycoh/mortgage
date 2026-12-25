// A SECTION'S PLACE IN THE MIX: its money by track, as a thin band that starts where the section before it ended. The loans begin where the
// mortgages stop, the total is all of them, and what is still to be allocated is the rest of the line. The same thin band as beside each
// mix in the optimizer's list.

import { PATH_LABEL, TRACK_HEX } from "@/app/aa115test/_102/lib/credit";

export type Slice = { path: number; amount: number; /** What comes before it. */ at: number };

export default function Cut({ slices, whole, say }: { slices: Slice[]; whole: number; /** Its share in words, where no column has it. */ say?: boolean }) {
  if (!whole || !slices.length) return null;
  const share = (v: number) => (v / whole) * 100;
  const own = slices.reduce((s, x) => s + x.amount, 0);
  return (
    <span className="cr-cut" title={slices.map((x) => `${PATH_LABEL[x.path]} ₪${x.amount.toLocaleString("he-IL")}`).join(", ")}>
      <span aria-hidden>
        {slices.map((x) => (
          <i key={`${x.at}-${x.path}`} style={{ insetInlineStart: `${share(x.at)}%`, width: `${share(x.amount)}%`, "--track": TRACK_HEX[x.path] } as React.CSSProperties} />
        ))}
      </span>
      {say && <b>{Math.round(share(own))}%</b>}
    </span>
  );
}
