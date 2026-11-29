/** The Task Saver's icon: a clock with an arrow turning back (it turns back time on a missed task). */
export default function SaverIcon({ size = 32 }: { size?: number }) {
  return (
    <svg viewBox="-50 -50 100 100" width={size} height={size} aria-hidden="true" className="saver-ico">
      <path d="M-34 -24 A42 42 0 1 1 -40 10" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" />
      <path d="M-46 -36 L-34 -22 L-20 -34" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <circle r="29" fill="#fffaf0" stroke="#3a2f6a" strokeWidth="4" />
      {Array.from({ length: 12 }, (_, i) => <path key={i} d={`M0 -24 V${i % 3 ? -21 : -18}`} stroke="#3a2f6a" strokeWidth={i % 3 ? 2.4 : 4} strokeLinecap="round" transform={`rotate(${i * 30})`} />)}
      <path d="M0 2 V-17" stroke="#3a2f6a" strokeWidth="5" strokeLinecap="round" />
      <path d="M0 0 L12 7" stroke="#e8433a" strokeWidth="4" strokeLinecap="round" />
      <circle r="4" fill="#ffd24a" stroke="#3a2f6a" strokeWidth="1.5" />
    </svg>
  );
}
