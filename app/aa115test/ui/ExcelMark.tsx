// Excel's own sign: the sheet in its four greens and the tile in front of it. The sheet comes out from behind the tile when the key is
// reached for, its cells run while the file is written, and the tile's X becomes a tick once it is out (ui/keys.css, .xl).

export default function ExcelMark({ state = "idle", size = 21 }: { state?: "idle" | "busy" | "done"; size?: number }) {
  return (
    <svg className="xl" data-state={state} viewBox="0 0 24 24" width={size} height={size} aria-hidden>
      <g className="xl-sheet">
        <path d="M9.2 2H15.5V12H7.5V3.7C7.5 2.76 8.26 2 9.2 2Z" fill="#21A366" />
        <path d="M15.5 2H21.8C22.74 2 23.5 2.76 23.5 3.7V7H15.5Z" fill="#33C481" />
        <path d="M15.5 7H23.5V12H15.5Z" fill="#21A366" />
        <path d="M7.5 12H15.5V22H9.2C8.26 22 7.5 21.24 7.5 20.3Z" fill="#185C37" />
        <path d="M15.5 12H23.5V17H15.5Z" fill="#107C41" />
        <path d="M15.5 17H23.5V20.3C23.5 21.24 22.74 22 21.8 22H15.5Z" fill="#185C37" />
      </g>
      <rect className="xl-tile" x="0.5" y="6" width="12.5" height="12.5" rx="1.9" fill="#107C41" />
      <path className="xl-x" d="M4.4 9.2L9.1 15.3M9.1 9.2L4.4 15.3" fill="none" stroke="#fff" strokeWidth={1.7} strokeLinecap="round" />
      <path className="xl-tick" d="M3.9 12.5L6 14.7L9.7 10" pathLength={1} fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" opacity={0} />
    </svg>
  );
}
