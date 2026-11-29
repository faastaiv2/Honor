import { useEffect, useMemo, useState } from "react";
import { api, ApiError, type ShopPrice } from "../api";
import Avatar from "../lib/Avatar";
import Gem from "../lib/Gem";
import RarityBadge from "../lib/RarityBadge";
import SalesAdmin from "../lib/SalesAdmin";
import SaverIcon from "../lib/SaverIcon";
import ThemePreview from "../lib/ThemePreview";
import { useToast } from "../lib/events";

const GROUPS = ["Pictures", "Frames", "Themes", "Name styles", "Power-ups"];

function Thumb({ it }: { it: ShopPrice }) {
  if (it.kind === "avatar") return <RarityBadge pic={it.key} rarity={it.rarity as "common"} size={52} />;
  if (it.kind === "frame") return <Avatar color="#d9c7a0" frame={it.key} size={40} />;
  if (it.kind === "theme") return <span className="it-theme"><ThemePreview k={it.key} /></span>;
  if (it.kind === "name") return <span className={`ns ns-${it.key} it-name`}>Aa</span>;
  return <span className="it-emoji" aria-hidden="true">{it.kind === "freeze" ? "❄️" : <span className="it-saver"><SaverIcon size={30} /></span>}</span>;
}

function Row({ it, onSaved, onError }: { it: ShopPrice; onSaved: (x: ShopPrice, msg: string) => void; onError: (s: string) => void }) {
  const [v, setV] = useState(String(it.price));
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(String(it.price)), [it.price]);
  const n = Math.floor(Number(v));
  const dirty = v !== String(it.price);
  const save = async (price: number | null) => {
    if (busy) return;
    setBusy(true);
    try { const r = await api.setItemPrice(it.target, price); onSaved(r, price === null ? `${it.label} is back to ${it.default} gems` : `${it.label} now costs ${r.price} gems`); }
    catch (e) { onError(e instanceof ApiError ? e.message : "Could not save the price"); } finally { setBusy(false); }
  };
  return (
    <li className={`it-row${it.price !== it.default ? " changed" : ""}`}>
      <span className="it-thumb"><Thumb it={it} /></span>
      <div className="it-txt"><b>{it.label}</b><small>{it.rarity ? `${it.rarity[0].toUpperCase()}${it.rarity.slice(1)} · ` : ""}{it.price !== it.default ? <>was {it.default}</> : "Original price"}</small></div>
      <label className="it-price"><Gem />
        <input inputMode="numeric" aria-label={`Price of ${it.label}`} value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, "").slice(0, 6))}
          onKeyDown={(e) => { if (e.key === "Enter" && dirty && n >= 1) void save(n); }} />
      </label>
      {dirty ? <button className="primary" disabled={busy || n < 1} onClick={() => save(n)}>Save</button>
        : it.price !== it.default ? <button disabled={busy} onClick={() => save(null)} title={`Back to ${it.default}`}>Reset</button> : <span className="it-gap" />}
    </li>
  );
}

/** Admin: every item sold in the shop with its price (edit it, or reset to the original), plus shop sales. */
export default function Items() {
  const [items, setItems] = useState<ShopPrice[] | null>(null);
  const [group, setGroup] = useState("Pictures");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [toast, setToast] = useToast();
  useEffect(() => { api.shopItems().then(setItems).catch(() => setError("Could not load the shop items")); }, []);
  const shown = useMemo(() => (items ?? []).filter((x) => (q ? x.label.toLowerCase().includes(q.toLowerCase()) : x.group === group)), [items, group, q]);
  const changed = (items ?? []).filter((x) => x.price !== x.default).length;
  return (
    <div className="it-page">
      {toast && <p className="toast" role="status">{toast}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <SalesAdmin onDone={(s) => { setToast(s); api.shopItems().then(setItems).catch(() => undefined); }} onError={setError} />
      <section className="card it-card">
        <h2>🛍️ Item prices</h2>
        <p className="note">Change what anything in the shop costs. Sales take their % off these prices.{changed ? ` ${changed} item${changed === 1 ? "" : "s"} changed from the original.` : ""}</p>
        <input className="it-search" type="search" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search items" />
        {!q && <div className="it-tabs" role="tablist">{GROUPS.map((g) => (
          <button key={g} role="tab" aria-selected={g === group} className={g === group ? "on" : ""} onClick={() => setGroup(g)}>
            {g} <small>{(items ?? []).filter((x) => x.group === g).length}</small>
          </button>))}</div>}
        {!items ? <p className="note">Loading…</p> : (
          <ul className="it-list">
            {shown.map((it) => <Row key={it.target} it={it} onError={setError}
              onSaved={(r, msg) => { setItems((xs) => xs?.map((x) => (x.target === r.target ? { ...x, price: r.price } : x)) ?? null); setToast(msg); setError(""); }} />)}
            {shown.length === 0 && <li className="note">Nothing found.</li>}
          </ul>
        )}
      </section>
    </div>
  );
}
