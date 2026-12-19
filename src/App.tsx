import { useEffect, useMemo, useRef, useState } from 'react';
import { CUISINES, type CuisineId } from '../shared/cuisines';
import type { Category, PublicSpecial, SpecialsFile } from '../shared/types';
import { SpecialsMap } from './SpecialsMap';

const CUISINE_BY_ID = Object.fromEntries(CUISINES.map((c) => [c.id, c])) as Record<CuisineId, (typeof CUISINES)[number]>;
const cuisinesOf = (s: PublicSpecial): CuisineId[] => s.venue.cuisines ?? ['other'];

const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CATS: { id: Category; label: string }[] = [
  { id: 'happy-hour', label: 'Happy hour' },
  { id: 'drinks', label: 'Drinks' },
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'other', label: 'Meal deals' },
];
const CAT_LABEL = Object.fromEntries(CATS.map((c) => [c.id, c.label])) as Record<Category, string>;
const PRICES = [10, 15, 20, 30];

function sydneyToday(): number {
  const w = new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: 'Australia/Sydney' }).format(new Date());
  return Math.max(0, DAY_SHORT.findIndex((d) => w.startsWith(d)));
}

function km(a: [number, number], b: [number, number]) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function ago(iso: string) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
}

function daysLabel(days: number[]) {
  if (!days.length) return 'Days not listed';
  if (days.length === 7) return 'Every day';
  if (days.join() === '1,2,3,4,5') return 'Weekdays';
  if (days.join() === '0,6') return 'Weekends';
  return days.map((d) => DAY_SHORT[d]).join(', ');
}

type DayFilter = 'today' | 'any' | number;
type Sort = 'nearest' | 'cheapest' | 'newest';

export default function App() {
  const [data, setData] = useState<SpecialsFile | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState('');
  const [day, setDay] = useState<DayFilter>('today');
  const [cats, setCats] = useState<Set<Category>>(new Set());
  const [cuisines, setCuisines] = useState<Set<CuisineId>>(new Set());
  const [maxPrice, setMaxPrice] = useState<number | null>(null);
  const [userLoc, setUserLoc] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [sort, setSort] = useState<Sort>('newest');
  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<'list' | 'map'>('list');
  const listRef = useRef<HTMLDivElement>(null);
  const today = sydneyToday();

  useEffect(() => {
    fetch('data/specials.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setData)
      .catch(() => setError(true));
  }, []);

  // everything except the cuisine filter, so cuisine chips can show live counts
  const baseFiltered = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const dayIdx = day === 'today' ? today : day;
    return data.specials.filter((s) => {
      if (dayIdx !== 'any' && s.days.length && !s.days.includes(dayIdx)) return false;
      if (cats.size && !cats.has(s.category)) return false;
      if (maxPrice != null && (s.price == null || s.price > maxPrice)) return false;
      if (needle) {
        const labels = cuisinesOf(s).map((c) => CUISINE_BY_ID[c]?.label ?? '').join(' ');
        const hay = `${s.title} ${s.details ?? ''} ${s.venue.name} ${s.venue.suburb ?? ''} ${s.venue.cuisine ?? ''} ${labels}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [data, q, day, cats, maxPrice, today]);

  const cuisineCounts = useMemo(() => {
    const m = new Map<CuisineId, number>();
    for (const s of baseFiltered) for (const c of cuisinesOf(s)) m.set(c, (m.get(c) ?? 0) + 1);
    return m;
  }, [baseFiltered]);

  const filtered = useMemo(() => {
    let out = cuisines.size ? baseFiltered.filter((s) => cuisinesOf(s).some((c) => cuisines.has(c))) : baseFiltered;
    const dist = (s: PublicSpecial) => (userLoc ? km(userLoc, [s.venue.lat, s.venue.lon]) : 0);
    out = [...out].sort((a, b) => {
      if (sort === 'nearest' && userLoc) return dist(a) - dist(b);
      if (sort === 'cheapest') return (a.price ?? 999) - (b.price ?? 999);
      // newest: specific days first, then most recently found
      return Number(!a.days.length) - Number(!b.days.length) || Date.parse(b.firstSeen) - Date.parse(a.firstSeen);
    });
    return out;
  }, [baseFiltered, cuisines, sort, userLoc]);

  useEffect(() => {
    if (!selected) return;
    listRef.current?.querySelector(`[data-venue="${CSS.escape(selected)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [selected]);

  const locate = () => {
    if (!navigator.geolocation) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setUserLoc([p.coords.latitude, p.coords.longitude]);
        setSort('nearest');
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: false, timeout: 10_000 },
    );
  };

  const toggleCat = (c: Category) =>
    setCats((prev) => {
      const n = new Set(prev);
      n.has(c) ? n.delete(c) : n.add(c);
      return n;
    });

  const toggleCuisine = (c: CuisineId) =>
    setCuisines((prev) => {
      const n = new Set(prev);
      n.has(c) ? n.delete(c) : n.add(c);
      return n;
    });

  const venueCount = new Set(filtered.map((s) => s.venue.id)).size;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden>🍽️</span>
          <div>
            <h1>Sydney Specials</h1>
            <p className="sub">
              {data
                ? `${data.specials.length.toLocaleString()} specials from ${data.venuesChecked.toLocaleString()} venues · updated ${ago(data.generatedAt)}`
                : 'Restaurant, pub & café deals across Greater Sydney'}
            </p>
          </div>
        </div>
        <input
          className="search"
          type="search"
          placeholder="Search dish, venue or suburb…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </header>

      <section className="filters" aria-label="Filters">
        <div className="row days">
          <Pill on={day === 'today'} onClick={() => setDay('today')}>Today ({DAY_SHORT[today]})</Pill>
          <Pill on={day === 'any'} onClick={() => setDay('any')}>Any day</Pill>
          {DAY_SHORT.map((d, i) =>
            i === today ? null : (
              <Pill key={d} on={day === i} onClick={() => setDay(i)}>{d}</Pill>
            ),
          )}
        </div>
        <div className="row">
          {CATS.map((c) => (
            <Pill key={c.id} on={cats.has(c.id)} onClick={() => toggleCat(c.id)} tone={c.id}>
              {c.label}
            </Pill>
          ))}
          <span className="sep" />
          {PRICES.map((p) => (
            <Pill key={p} on={maxPrice === p} onClick={() => setMaxPrice(maxPrice === p ? null : p)}>≤ ${p}</Pill>
          ))}
          <span className="sep" />
          <button className="pill near" onClick={locate} disabled={locating}>
            {locating ? 'Locating…' : userLoc ? '📍 Near me ✓' : '📍 Near me'}
          </button>
          <select className="sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="newest">Sort: Recently found</option>
            <option value="cheapest">Sort: Cheapest</option>
            <option value="nearest" disabled={!userLoc}>Sort: Nearest</option>
          </select>
        </div>
        <div className="row scroll cuisines" aria-label="Cuisine">
          <Pill on={cuisines.size === 0} onClick={() => setCuisines(new Set())}>All cuisines</Pill>
          {CUISINES.filter((c) => cuisineCounts.get(c.id) || cuisines.has(c.id)).map((c) => (
            <Pill key={c.id} on={cuisines.has(c.id)} onClick={() => toggleCuisine(c.id)}>
              <span aria-hidden>{c.emoji}</span> {c.label} <span className="n">{cuisineCounts.get(c.id) ?? 0}</span>
            </Pill>
          ))}
        </div>
      </section>

      <div className="tabs">
        <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
        <button className={view === 'map' ? 'on' : ''} onClick={() => setView('map')}>Map</button>
      </div>

      <main className={`body show-${view}`}>
        <div className="list" ref={listRef}>
          {error && <div className="empty">Couldn’t load specials. Try refreshing.</div>}
          {!data && !error && <div className="empty">Loading specials…</div>}
          {data && (
            <p className="count">
              {filtered.length} special{filtered.length === 1 ? '' : 's'} at {venueCount} venue{venueCount === 1 ? '' : 's'}
            </p>
          )}
          {data && filtered.length === 0 && (
            <div className="empty">No specials match those filters. Try “Any day” or clear a filter.</div>
          )}
          {filtered.map((s) => (
            <Card
              key={s.id}
              s={s}
              today={today}
              dist={userLoc ? km(userLoc, [s.venue.lat, s.venue.lon]) : undefined}
              selected={selected === s.venue.id}
              onSelect={() => setSelected(s.venue.id)}
            />
          ))}
        </div>
        <div className="mapwrap">
          <SpecialsMap
            specials={filtered}
            selectedVenue={selected}
            onSelectVenue={(id) => {
              setSelected(id);
              setView('list');
            }}
            userLoc={userLoc}
          />
        </div>
      </main>

      <footer className="foot">
        Specials are found automatically on venues’ own websites and may be out of date. Always check the source before you go.
        Venue data © OpenStreetMap contributors.
      </footer>
    </div>
  );
}

function Pill(props: { on: boolean; onClick: () => void; children: React.ReactNode; tone?: string }) {
  return (
    <button className={`pill ${props.on ? 'on' : ''}`} data-tone={props.tone} onClick={props.onClick} aria-pressed={props.on}>
      {props.children}
    </button>
  );
}

function Card({ s, today, dist, selected, onSelect }: {
  s: PublicSpecial; today: number; dist?: number; selected: boolean; onSelect: () => void;
}) {
  const v = s.venue;
  const dirs = `https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lon}`;
  return (
    <article className={`card ${selected ? 'sel' : ''}`} data-venue={v.id} onClick={onSelect}>
      <div className="price" data-tone={s.category}>
        {s.price != null ? (
          <>
            <small>$</small>
            {Number.isInteger(s.price) ? s.price : s.price.toFixed(2)}
          </>
        ) : (
          <span className="disc">{s.discount ?? 'Deal'}</span>
        )}
      </div>
      <div className="info">
        <div className="meta">
          <span className="tag" data-tone={s.category}>{CAT_LABEL[s.category]}</span>
          {s.days.includes(today) && s.days.length < 7 && <span className="tag today">On today</span>}
        </div>
        <h3>{s.title}</h3>
        {s.details && <p className="details">{s.details}</p>}
        <p className="when">
          {daysLabel(s.days)}
          {s.time ? ` · ${s.time}` : ''}
        </p>
        <p className="venue">
          <strong>{v.name}</strong>
          {v.suburb ? ` · ${v.suburb}` : ''}
          {dist != null ? ` · ${dist < 1 ? `${Math.round(dist * 1000)} m` : `${dist.toFixed(1)} km`}` : ''}
        </p>
        <p className="cuisine">
          {cuisinesOf(s)
            .filter((c) => c !== 'other')
            .map((c) => `${CUISINE_BY_ID[c]?.emoji ?? ''} ${CUISINE_BY_ID[c]?.label ?? c}`)
            .join('  ·  ')}
        </p>
        <div className="links" onClick={(e) => e.stopPropagation()}>
          <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer">Source ↗</a>
          <a href={dirs} target="_blank" rel="noopener noreferrer">Directions ↗</a>
          <span className="seen">checked {ago(s.lastSeen)}</span>
        </div>
      </div>
    </article>
  );
}
