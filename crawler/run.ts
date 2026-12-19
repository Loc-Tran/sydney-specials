import { readFile } from 'node:fs/promises';
import type { Special, SpecialsFile, Venue } from '../shared/types';
import {
  CHAIN_THRESHOLD, CONCURRENCY, DAY_MS, MAX_EXTRA_PAGES, MAX_RUNTIME_MIN, MAX_VENUES_PER_RUN,
  RECRAWL_DAYS_OTHERS, RECRAWL_DAYS_WITH_SPECIALS, SPECIAL_TTL_DAYS,
} from './config';
import { classifyCuisine, isExcludedVenue, siteSignals, type SiteSignals } from './cuisine';
import { extractCandidates, findSpecialLinks, groupCandidates, type Candidate } from './extract';
import { fetchHtml } from './fetch';
import { createRefiner, type Refined } from './llm';
import { loadVenues } from './overpass';
import { hash, hostOf, pool, sleep, writeJson } from './util';

const STATE = 'data/state.json';
const PUBLIC = 'public/data/specials.json';
const MAX_SPECIALS_PER_VENUE = 12;

interface State {
  venues: Record<string, { lastCrawled: string; ok: boolean; specials: number; sig?: SiteSignals }>;
  specials: Special[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim();

async function main() {
  const started = Date.now();
  const deadline = started + MAX_RUNTIME_MIN * 60_000;
  const nowIso = new Date().toISOString();

  const venues = await loadVenues();
  let state: State = { venues: {}, specials: [] };
  try {
    state = JSON.parse(await readFile(STATE, 'utf8'));
  } catch {}

  // skip chains: one website shared by many venues
  const hostCount = new Map<string, number>();
  for (const v of venues) hostCount.set(hostOf(v.website), (hostCount.get(hostOf(v.website)) ?? 0) + 1);
  const eligible = venues.filter((v) => (hostCount.get(hostOf(v.website)) ?? 0) < CHAIN_THRESHOLD);
  const byId = new Map(eligible.map((v) => [v.id, v]));

  const only = process.env.ONLY?.toLowerCase(); // debug: ONLY="beach road" npm run crawl
  const due = eligible
    .filter((v) => (only ? v.name.toLowerCase().includes(only) : true))
    .filter((v) => {
      if (only || process.env.FORCE === '1') return true;
      const s = state.venues[v.id];
      if (process.env.FORCE === 'specials') return (s?.specials ?? 0) > 0;
      if (!s) return true;
      if (process.env.RETRY_FAILED && !s.ok) return true;
      const days = !s.ok ? 1 : s.specials > 0 ? RECRAWL_DAYS_WITH_SPECIALS : RECRAWL_DAYS_OTHERS;
      return Date.now() - Date.parse(s.lastCrawled) >= days * DAY_MS - 3_600_000;
    })
    .sort((a, b) => Date.parse(state.venues[a.id]?.lastCrawled ?? '0') - Date.parse(state.venues[b.id]?.lastCrawled ?? '0'))
    .slice(0, MAX_VENUES_PER_RUN);

  const refiner = createRefiner();
  console.log(
    `${venues.length} venues, ${eligible.length} eligible (chains skipped), ${due.length} due this run. AI refiner: ${refiner ? 'on' : 'off'}`,
  );

  let done = 0;
  let withSpecials = 0;
  const found = new Map<string, Special[]>();

  async function crawlVenue(v: Venue) {
    const home = await fetchHtml(v.website);
    const prev = state.venues[v.id];
    if (!home) {
      state.venues[v.id] = { ...prev, lastCrawled: nowIso, ok: false, specials: prev?.specials ?? 0 };
      return;
    }
    const pages = [home];
    for (const link of findSpecialLinks(home.html, home.finalUrl, MAX_EXTRA_PAGES)) {
      await sleep(500);
      const p = await fetchHtml(link);
      if (p) pages.push(p);
    }

    const seen = new Set<string>();
    let cands: Candidate[] = [];
    for (const p of pages) {
      for (const c of extractCandidates(p.html, p.finalUrl)) {
        const k = norm(c.line);
        if (seen.has(k)) continue;
        seen.add(k);
        cands.push(c);
      }
    }

    cands = groupCandidates(cands);
    let results: (Candidate | Refined)[] = cands;
    let method: Special['method'] = 'heuristic';
    if (refiner && cands.length) {
      const refined = await refiner.refine(v, cands);
      if (refined) {
        results = refined;
        method = 'ai';
      }
    }

    const specials: Special[] = results.slice(0, MAX_SPECIALS_PER_VENUE).map((r) => ({
      id: hash(v.id + '|' + norm(r.title)),
      venueId: v.id,
      title: r.title,
      details: r.details,
      price: r.price,
      discount: r.discount,
      days: r.days,
      time: r.time,
      category: r.category,
      sourceUrl: r.sourceUrl,
      method,
      firstSeen: nowIso,
      lastSeen: nowIso,
    }));
    found.set(v.id, specials);
    state.venues[v.id] = {
      lastCrawled: nowIso,
      ok: true,
      specials: specials.length,
      sig: siteSignals(home.html),
    };
    if (specials.length) withSpecials++;
  }

  await pool(
    due,
    CONCURRENCY,
    async (v) => {
      await crawlVenue(v);
      if (++done % 50 === 0) console.log(`  ${done}/${due.length} crawled, ${withSpecials} with specials`);
    },
    () => Date.now() > deadline,
  );

  // merge: freshly crawled venues replace their specials; others keep theirs until TTL
  const firstSeen = new Map(state.specials.map((s) => [s.id, s.firstSeen]));
  const cutoff = Date.now() - SPECIAL_TTL_DAYS * DAY_MS;
  const merged = [
    ...state.specials.filter((s) => !found.has(s.venueId)),
    ...[...found.values()].flat().map((s) => ({ ...s, firstSeen: firstSeen.get(s.id) ?? s.firstSeen })),
  ].filter((s) => byId.has(s.venueId) && Date.parse(s.lastSeen) >= cutoff);
  state.specials = merged;
  await writeJson(STATE, state);

  // website-based classification when we have it, otherwise OSM tag + name
  const withCuisines = (v: Venue): Venue => ({ ...v, cuisines: classifyCuisine(v, state.venues[v.id]?.sig) });

  const out: SpecialsFile = {
    generatedAt: nowIso,
    venuesTracked: eligible.length,
    venuesChecked: eligible.filter((v) => state.venues[v.id]?.ok).length,
    specials: merged
      .filter((s) => !isExcludedVenue(byId.get(s.venueId)!, state.venues[s.venueId]?.sig))
      .map(({ venueId, ...s }) => ({ ...s, venue: withCuisines(byId.get(venueId)!) })),
  };
  await writeJson(PUBLIC, out, false);

  const mins = ((Date.now() - started) / 60_000).toFixed(1);
  console.log(
    `Done in ${mins} min: crawled ${done}, ${withSpecials} with specials this run, ${merged.length} specials total` +
      (refiner ? `, ${refiner.calls} AI calls` : ''),
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
