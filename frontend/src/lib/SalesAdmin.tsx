import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { api, ApiError, type SaleInfo } from "../api";

type Target = { target: string; label: string; price?: number; group: string };

function inDays(n: number) {
  const d = new Date(Date.now() + n * 864e5);
  d.setHours(23, 59, 0, 0);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const ends = (iso: string | null) => iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "no end";

/** Admin: put items in the shop on sale, end sales, and send everyone a "Check out the sale!" pop-up. */
export default function SalesAdmin({ onDone, onError }: { onDone: (s: string) => void; onError: (s: string) => void }) {
  const [sales, setSales] = useState<SaleInfo[]>([]);
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState("all");
  const [pct, setPct] = useState(25);
  const [until, setUntil] = useState(inDays(3));
  const [noEnd, setNoEnd] = useState(false);
  const [askSend, setAskSend] = useState<SaleInfo | null>(null);
  const load = () => api.sales().then((r) => { setSales(r.sales); setTargets(r.targets); }).catch(() => undefined);
  useEffect(() => { void load(); }, []);
  const err = (e: unknown, s: string) => onError(e instanceof ApiError ? e.message : s);

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      const s = await api.createSale({ target, percent: pct, ends_at: noEnd ? null : new Date(until).toISOString() });
      await load(); setAskSend(s); onDone(`🏷️ ${s.percent}% off ${s.label}`);
    } catch (x) { err(x, "Could not start the sale"); }
  }
  async function send(s: SaleInfo) {
    try { await api.announceSale(s.id); setAskSend(null); await load(); onDone("📣 Sent! Everyone will see it when they open the app"); }
    catch (x) { err(x, "Could not send"); }
  }
  const groups = [...new Set(targets.map((t) => t.group))];
  const picked = targets.find((t) => t.target === target);

  return (
    <section className="card sl-admin">
      {askSend && createPortal(
        <div className="avn" role="dialog" aria-modal="true" aria-labelledby="sl-send-h">
          <div className="avn-card ev-send-card">
            <div className="ev-send-ico" aria-hidden="true">🏷️</div>
            <h2 id="sl-send-h">{askSend.percent}% off {askSend.label}</h2>
            <p>Send everyone a pop-up: <b>“Check out the sale!”</b> with a button to the shop.</p>
            <div className="avn-btns">
              <button className="primary" autoFocus onClick={() => void send(askSend)}>📣 Send to everyone</button>
              <button onClick={() => setAskSend(null)}>Not now</button>
            </div>
          </div>
        </div>, document.body)}
      <h2>🏷️ Shop sales</h2>
      {sales.length > 0 ? (
        <ul className="sl-list">
          {sales.map((s) => (
            <li key={s.id}>
              <span className="sl-pct">−{s.percent}%</span>
              <div><b>{s.label}</b><small>{s.ends_at ? `Ends ${ends(s.ends_at)}` : "No end date"}{s.announced ? " · 📣 sent" : ""}</small></div>
              <button onClick={() => setAskSend(s)}>{s.announced ? "Send again" : "📣 Send"}</button>
              <button className="danger" onClick={async () => { if (!confirm(`End the sale on ${s.label}?`)) return; try { await api.endSale(s.id); await load(); onDone("Sale ended"); } catch (x) { err(x, "Could not end it"); } }}>End</button>
            </li>
          ))}
        </ul>
      ) : <p className="note">No sales right now.</p>}
      <form className="sl-form" onSubmit={add}>
        <label>On
          <select value={target} onChange={(e) => setTarget(e.target.value)}>
            {groups.map((g) => <optgroup key={g} label={g}>{targets.filter((t) => t.group === g).map((t) => <option key={t.target} value={t.target}>{t.label}{t.price ? ` (${t.price})` : ""}</option>)}</optgroup>)}
          </select>
        </label>
        <div className="sl-pcts" role="group" aria-label="Percent off">
          {[10, 25, 50, 75].map((n) => <button key={n} type="button" className={pct === n ? "on" : ""} onClick={() => setPct(n)}>{n}%</button>)}
          <label className="sl-own"><input type="number" min={5} max={90} value={pct} onChange={(e) => setPct(Math.max(5, Math.min(90, Number(e.target.value) || 5)))} />% off</label>
        </div>
        {picked?.price ? <p className="note">{picked.price} → <b>{Math.max(1, Math.round(picked.price * (100 - pct) / 100))}</b> gems</p> : null}
        <label>Ends
          <input type="datetime-local" value={until} disabled={noEnd} onChange={(e) => setUntil(e.target.value)} />
        </label>
        <label className="sl-check"><input type="checkbox" checked={noEnd} onChange={(e) => setNoEnd(e.target.checked)} /> No end date (I'll end it myself)</label>
        <button className="primary">🏷️ Start sale</button>
      </form>
    </section>
  );
}
