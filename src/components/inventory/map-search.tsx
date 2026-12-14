"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "@/components/link";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { Square, X } from "lucide-react";
import { cn } from "@/lib/utils";

export type MapListing = { id: string; title: string; price: number | null; lat: number; lng: number; area: string | null; type: string; purpose: string; href: string };
type Box = { s: number; w: number; n: number; e: number };

const short = (n: number | null) => (n == null ? "—" : n >= 1e7 ? `${(n / 1e7).toFixed(n % 1e7 ? 2 : 0)} Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(n % 1e5 ? 1 : 0)} Lac` : n.toLocaleString("en-PK"));

/**
 * Inventory → Map: every listing with a location as a dot. "Draw an area" → drag a box on the map → the list shows
 * only the listings inside it. Map tiles from OpenStreetMap.
 */
export function MapSearch({ listings }: { listings: MapListing[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const rect = useRef<Leaflet.Rectangle | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [box, setBox] = useState<Box | null>(null);
  const drawingRef = useRef(false);
  drawingRef.current = drawing;

  useEffect(() => {
    let off = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (off || !el.current || map.current) return;
      const m = L.map(el.current, { zoomControl: true }).setView([24.86, 67.05], 11);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(m);
      const pts = listings.map((l) => L.circleMarker([l.lat, l.lng], { radius: 6, color: "#0f1f40", weight: 1, fillColor: l.purpose === "rent" ? "#0ea5e9" : "#d4a72c", fillOpacity: 0.9 })
        .bindPopup(`<b>${l.title.replace(/</g, "&lt;")}</b><br>${l.area ?? ""}<br>PKR ${short(l.price)}<br><a href="${l.href}">Open</a>`).addTo(m));
      if (pts.length) m.fitBounds(L.featureGroup(pts).getBounds().pad(0.1));
      // Drawing a box: press, drag, release (the map doesn't pan while drawing).
      let start: Leaflet.LatLng | null = null;
      m.on("mousedown", (e: Leaflet.LeafletMouseEvent) => {
        if (!drawingRef.current) return;
        start = e.latlng;
        rect.current?.remove();
        rect.current = L.rectangle(L.latLngBounds(start, start), { color: "#0f1f40", weight: 2, fillOpacity: 0.08 }).addTo(m);
      });
      m.on("mousemove", (e: Leaflet.LeafletMouseEvent) => { if (start && rect.current) rect.current.setBounds(L.latLngBounds(start, e.latlng)); });
      m.on("mouseup", () => {
        if (!start || !rect.current) return;
        const b = rect.current.getBounds();
        start = null;
        setBox({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() });
        setDrawing(false);
      });
      map.current = m;
    })();
    return () => { off = true; };
  }, [listings]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (drawing) { m.dragging.disable(); el.current!.style.cursor = "crosshair"; } else { m.dragging.enable(); el.current!.style.cursor = ""; }
  }, [drawing]);

  const inside = useMemo(() => (box ? listings.filter((l) => l.lat >= box.s && l.lat <= box.n && l.lng >= box.w && l.lng <= box.e) : listings), [box, listings]);
  const clear = () => { rect.current?.remove(); rect.current = null; setBox(null); };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="relative overflow-hidden rounded-2xl border border-line">
        <div ref={el} className="h-[60vh] min-h-[420px] w-full" />
        <div className="absolute right-3 top-3 z-[500] flex gap-2">
          <button type="button" onClick={() => setDrawing((d) => !d)} className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium shadow", drawing ? "bg-navy-900 text-white" : "bg-white text-navy-900")}><Square className="size-4" /> {drawing ? "Drag on the map…" : "Draw an area"}</button>
          {box && <button type="button" onClick={clear} className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-2 text-sm shadow"><X className="size-4" /> Clear</button>}
        </div>
      </div>
      <div className="min-w-0">
        <p className="mb-2 text-sm text-muted"><b className="text-ink">{inside.length}</b> listing{inside.length === 1 ? "" : "s"} {box ? "in the area you drew" : "on the map"}</p>
        <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface">
          {inside.slice(0, 300).map((l) => (
            <li key={l.id}><Link href={l.href} className="block px-3 py-2.5 text-sm hover:bg-canvas"><span className="line-clamp-1 font-medium">{l.title}</span><span className="text-xs text-muted">{[l.area, l.type, l.purpose === "rent" ? "Rent" : "Sale"].filter(Boolean).join(" · ")} · <b className="text-ink">PKR {short(l.price)}</b></span></Link></li>
          ))}
          {inside.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">Nothing here. Draw a bigger area.</li>}
        </ul>
      </div>
    </div>
  );
}
