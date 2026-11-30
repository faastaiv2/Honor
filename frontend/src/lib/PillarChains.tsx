import Avatar from "./Avatar";

export type ChainState = "off" | "wrap" | "locked" | "held" | "open" | "loose";

type Pt = [number, number];
/** The chains, as straight runs of links (in the 220 x 400 box): an X across the picture, then bands around the pillar. */
const RUNS: [Pt, Pt][] = [
  [[34, 22], [176, 196]],
  [[186, 22], [44, 196]],
  [[52, 232], [168, 256]],
  [[52, 300], [168, 278]],
];

function links(a: Pt, b: Pt) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), n = Math.floor(len / 10);
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a[0] + (dx * i) / n, y: a[1] + (dy * i) / n, ang, flat: i % 2 === 1 }));
}

/**
 * The Pillar of Shame: a stone column with a picture on top. The picture can be the member's own or the ogre (with a puff
 * of smoke when it switches), and iron chains can wrap round it link by link, lock with a padlock, spring open and fall away.
 */
export default function PillarChains({ avatar, frame, color, ogre, puff, chains }: {
  avatar: string; frame: string; color: string; ogre: boolean; puff: number; chains: ChainState;
}) {
  let k = 0;
  return (
    <div className={`pc pc-${chains}`} aria-hidden="true">
      <svg className="pc-pillar" viewBox="0 0 220 400">
        <defs>
          <linearGradient id="pc-stone" x1="0" x2="1"><stop offset="0" stopColor="#3e3e46" /><stop offset=".35" stopColor="#8a8a94" /><stop offset=".6" stopColor="#6a6a74" /><stop offset="1" stopColor="#3a3a42" /></linearGradient>
        </defs>
        <rect x="46" y="150" width="128" height="18" rx="4" fill="url(#pc-stone)" />
        <rect x="56" y="166" width="108" height="10" fill="#4a4a52" />
        <rect x="62" y="174" width="96" height="196" fill="url(#pc-stone)" />
        {[86, 110, 134].map((x) => <path key={x} d={`M${x} 178 V366`} stroke="#0003" strokeWidth="3" />)}
        <path d="M70 230 l10 6 -4 10 M140 300 l-8 8 3 9 M96 330 l8 -6" stroke="#2a2a30" strokeWidth="1.5" fill="none" />
        <rect x="50" y="366" width="120" height="16" rx="3" fill="url(#pc-stone)" />
        <rect x="38" y="380" width="144" height="20" rx="4" fill="#4a4a54" />
      </svg>

      <div className={`pc-face${ogre ? " is-ogre" : ""}`}>
        <span className="pc-me"><Avatar avatar={avatar} color={color} frame={frame} size={140} /></span>
        <span className="pc-ogre"><Avatar avatar="👹" color="#5a1a1a" frame="shame" size={140} /></span>
      </div>
      {puff > 0 && <div className="pc-puff" key={puff}>{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ ["--a" as string]: `${i * 30}deg`, ["--d" as string]: `${70 + (i % 3) * 22}px` }} />)}<b /></div>}

      {chains !== "off" && <svg className="pc-chains" viewBox="0 0 220 400">
        {RUNS.map(([a, b], r) => (
          <g key={r}>
            {links(a, b).map((l, i) => {
              const n = k++;
              return (
                <g key={i} className="pc-link" style={{ ["--n" as string]: n, ["--dx" as string]: `${((n * 37) % 120) - 60}px`, ["--r" as string]: `${((n * 53) % 300) - 150}deg` }}>
                  <g transform={`translate(${l.x} ${l.y}) rotate(${l.ang})`}>
                    {l.flat
                      ? <><rect x="-8" y="-2.4" width="16" height="4.8" rx="2.4" fill="#2a2c32" /><rect x="-7" y="-1.2" width="14" height="2.4" rx="1.2" fill="#b8bec8" /></>
                      : <><ellipse rx="8" ry="5.4" fill="none" stroke="#2a2c32" strokeWidth="4.4" /><ellipse rx="8" ry="5.4" fill="none" stroke="#a8aeb8" strokeWidth="2.4" /><path d="M-5 -3.6 Q0 -5.6 5 -3.6" stroke="#eef2f8" strokeWidth="1.2" fill="none" /></>}
                  </g>
                </g>
              );
            })}
          </g>
        ))}
        <g className="pc-lock" transform="translate(110 168)">
          <path className="pc-shackle" d="M-11 0 V-12 A11 11 0 0 1 11 -12 V0" fill="none" stroke="#2a2c32" strokeWidth="7" />
          <path className="pc-shackle" d="M-11 0 V-12 A11 11 0 0 1 11 -12 V0" fill="none" stroke="#a8aeb8" strokeWidth="3.6" />
          <rect x="-18" y="-2" width="36" height="30" rx="5" fill="#6a4a1c" stroke="#2a1a06" strokeWidth="2" />
          <rect x="-14" y="2" width="28" height="4" rx="2" fill="#a87a30" />
          <circle cy="13" r="4" fill="#1a1006" /><path d="M-1.6 14 h3.2 l1 8 h-5.2z" fill="#1a1006" />
        </g>
      </svg>}
    </div>
  );
}
