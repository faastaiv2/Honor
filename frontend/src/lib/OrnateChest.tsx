import { useEffect, useState } from "react";

/**
 * The rank chests: one front-view chest per rank, in the rank's colours, more ornate the higher the rank
 * (bronze is a plain banded box; Legendary has gold pillars, scrollwork and a shield lock). Drawn by
 * tools/rank_chests.py into rankChests.json (loaded only when a chest is shown). Same view box (0 0 220 200)
 * and parts as the everyday chest (fc-back, fc-gems, fc-lid, fc-lock), so the gem reward opens it the same way.
 */
type Parts = { defs: string; back: string; box: string; lid: string; lock: string };
let cache: Record<string, Parts> | null = null;

export default function OrnateChest({ state, rank = "legendary" }: { state: "closed" | "open"; rank?: string }) {
  const [all, setAll] = useState(cache);
  useEffect(() => {
    if (!cache) import("./rankChests.json").then((m) => { cache = m.default as Record<string, Parts>; setAll(cache); }).catch(() => undefined);
  }, []);
  const p = all?.[rank] ?? all?.legendary;
  if (!p) return <svg className={`fc oc fc-${state}`} viewBox="0 0 220 200" aria-hidden="true" />;
  return (
    <svg className={`fc oc fc-${state}`} viewBox="0 0 220 200" aria-hidden="true">
      <defs dangerouslySetInnerHTML={{ __html: p.defs }} />
      <g className="fc-back" dangerouslySetInnerHTML={{ __html: p.back }} />
      <g dangerouslySetInnerHTML={{ __html: p.box }} />
      <g className="fc-lid" dangerouslySetInnerHTML={{ __html: p.lid }} />
      {state === "closed" && <g className="fc-lock" dangerouslySetInnerHTML={{ __html: p.lock }} />}
    </svg>
  );
}

/** Warm the chest drawings (call when a rank-up starts, so the chest is ready when it's needed). */
export function preloadRankChests() {
  if (!cache) import("./rankChests.json").then((m) => { cache = m.default as Record<string, Parts>; }).catch(() => undefined);
}
