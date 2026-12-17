import L from 'leaflet';
import { useEffect, useRef } from 'react';
import type { PublicSpecial, Venue } from '../shared/types';

interface Props {
  specials: PublicSpecial[];
  selectedVenue: string | null;
  onSelectVenue: (id: string) => void;
  userLoc: [number, number] | null;
}

export function SpecialsMap({ specials, selectedVenue, onSelectVenue, userLoc }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const userLayer = useRef<L.LayerGroup | null>(null);
  const onSelect = useRef(onSelectVenue);
  onSelect.current = onSelectVenue;

  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: true }).setView([-33.8688, 151.2093], 11);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    userLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current!);
    return () => {
      ro.disconnect();
      m.remove();
    };
  }, []);

  useEffect(() => {
    const venues = new Map<string, { v: Venue; n: number }>();
    for (const s of specials) {
      const e = venues.get(s.venue.id);
      if (e) e.n++;
      else venues.set(s.venue.id, { v: s.venue, n: 1 });
    }
    layer.current!.clearLayers();
    for (const { v, n } of venues.values()) {
      const sel = v.id === selectedVenue;
      L.circleMarker([v.lat, v.lon], {
        radius: sel ? 11 : 7,
        color: '#fff',
        weight: 2,
        fillColor: sel ? '#c2410c' : '#ea580c',
        fillOpacity: sel ? 1 : 0.85,
      })
        .bindTooltip(`${v.name} · ${n} special${n > 1 ? 's' : ''}`)
        .on('click', () => onSelect.current(v.id))
        .addTo(layer.current!);
    }
  }, [specials, selectedVenue]);

  useEffect(() => {
    if (!selectedVenue) return;
    const s = specials.find((x) => x.venue.id === selectedVenue);
    if (s) map.current!.flyTo([s.venue.lat, s.venue.lon], Math.max(map.current!.getZoom(), 15), { duration: 0.6 });
  }, [selectedVenue]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    userLayer.current!.clearLayers();
    if (!userLoc) return;
    L.circleMarker(userLoc, { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 })
      .bindTooltip('You are here')
      .addTo(userLayer.current!);
    map.current!.setView(userLoc, 14);
  }, [userLoc]);

  return <div ref={el} className="map" />;
}
