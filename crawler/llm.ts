// Optional AI clean-up pass. Uses any OpenAI-compatible chat endpoint.
// Default is GitHub Models, which is free with the GITHUB_TOKEN inside GitHub Actions.
import type { Category, Venue } from '../shared/types';
import type { Candidate } from './extract';
import { sleep } from './util';

const CATS: Category[] = ['happy-hour', 'drinks', 'breakfast', 'lunch', 'dinner', 'other'];
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export interface Refined extends Omit<Candidate, 'line' | 'context'> {}

export function createRefiner() {
  const key = process.env.LLM_API_KEY;
  if (!key) return null;
  const base = (process.env.LLM_BASE_URL || 'https://models.github.ai/inference').replace(/\/$/, '');
  const model = process.env.LLM_MODEL || 'openai/gpt-4o-mini';
  const maxCalls = Number(process.env.LLM_MAX_CALLS || 140);
  const gapMs = Number(process.env.LLM_MIN_GAP_MS || 4500);
  let calls = 0;
  let last = 0;
  let disabled = false;
  let chain: Promise<unknown> = Promise.resolve();

  async function call(venue: Venue, cands: Candidate[]): Promise<Refined[] | null> {
    if (disabled || calls >= maxCalls) return null;
    const wait = last + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    calls++;

    const snippets = cands
      .slice(0, 30)
      .map((c, i) => `[${i + 1}]${c.context ? ` (under heading: "${c.context}")` : ''} ${c.line}`)
      .join('\n')
      .slice(0, 6000);
    const prompt = `Venue: ${venue.name}${venue.suburb ? ` (${venue.suburb}, Sydney)` : ' (Sydney)'}
Snippets scraped from the venue's own website:
${snippets}

Return JSON: {"specials":[{"snippet":<number>,"title":"short title, e.g. \\"$15 Schnitzel Tuesdays\\"","details":"one short sentence or empty string","price":<number or null>,"discount":"e.g. \\"half price\\" or null","days":["mon",...] (empty array if not stated),"time":"e.g. \\"4pm–6pm\\" or null","category":"happy-hour|drinks|breakfast|lunch|dinner|other"}]}

Rules:
- Include ONLY genuine specials: recurring day/time deals, happy hours, discounted lunch/dinner offers, bottomless/all-you-can-eat deals, kids-eat-free etc.
- EXCLUDE ordinary menu items at normal prices, gift cards, function packages, delivery offers, one-off past events, and anything uncertain.
- Never invent details that are not in the snippets. Merge duplicates.
- If none qualify, return {"specials":[]}.`;

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You extract restaurant meal and drink specials for a Sydney deals website. Be strict and output only JSON.' },
          { role: 'user', content: prompt },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.status === 429 || res.status === 401 || res.status === 403) {
      console.warn(`AI refiner disabled for this run (HTTP ${res.status})`);
      disabled = true;
      return null;
    }
    if (!res.ok) return null;
    const json: any = await res.json();
    const parsed = JSON.parse(json.choices?.[0]?.message?.content ?? '{}');
    if (!Array.isArray(parsed.specials)) return null;
    const out: Refined[] = [];
    for (const s of parsed.specials) {
      const src = cands[Number(s.snippet) - 1];
      if (!src || typeof s.title !== 'string' || !s.title.trim()) continue;
      const days = Array.isArray(s.days)
        ? [...new Set(s.days.map((d: string) => DAY_KEYS.indexOf(String(d).slice(0, 3).toLowerCase())).filter((d: number) => d >= 0))].sort() as number[]
        : [];
      out.push({
        sourceUrl: src.sourceUrl,
        title: s.title.trim().slice(0, 110),
        details: typeof s.details === 'string' && s.details.trim() ? s.details.trim().slice(0, 300) : undefined,
        price: typeof s.price === 'number' && s.price > 0 && s.price <= 300 ? s.price : undefined,
        discount: typeof s.discount === 'string' && s.discount.trim() ? s.discount.trim().slice(0, 40) : undefined,
        days: days.length ? days : src.days,
        time: typeof s.time === 'string' && s.time.trim() ? s.time.trim().slice(0, 40) : src.time,
        category: CATS.includes(s.category) ? s.category : src.category,
      });
    }
    return out;
  }

  return {
    get calls() {
      return calls;
    },
    refine(venue: Venue, cands: Candidate[]): Promise<Refined[] | null> {
      const p = chain.then(() => call(venue, cands)).catch((e) => {
        console.warn('AI refine failed:', String(e));
        return null;
      });
      chain = p;
      return p;
    },
  };
}
