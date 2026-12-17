import * as cheerio from 'cheerio';
import type { Category } from '../shared/types';

export interface Candidate {
  line: string;
  context?: string; // nearby heading, e.g. "TUESDAY" or "Happy Hour"
  sourceUrl: string;
  title: string;
  details?: string;
  price?: number;
  discount?: string;
  days: number[];
  time?: string;
  category: Category;
}

// ---------- link discovery ----------

const LINK_STRONG = /(special|happy[-_\s]?hour|deals?\b|promo|offers|bottomless|kids[-_\s]?eat|lunch[-_\s]?deal|weekly)/i;
const LINK_WEAK = /(what'?s[-_\s]?on|whatson|events?\b)/i;
const FILE_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|mp4|zip|docx?)(\?|$)/i;

export function findSpecialLinks(html: string, baseUrl: string, max = 3): string[] {
  const $ = cheerio.load(html);
  const base = new URL(baseUrl);
  const baseHost = base.hostname.replace(/^www\./, '');
  const scored = new Map<string, number>();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    if (/^(mailto|tel|javascript):|^#/i.test(href)) return;
    let u: URL;
    try {
      u = new URL(href, base);
    } catch {
      return;
    }
    if (u.hostname.replace(/^www\./, '') !== baseHost || FILE_EXT.test(u.pathname)) return;
    u.hash = '';
    const key = u.toString();
    if (key === base.toString()) return;
    const hay = `${$(el).text()} ${u.pathname}`;
    const score = LINK_STRONG.test(hay) ? 3 : LINK_WEAK.test(hay) ? 1 : 0;
    if (score) scored.set(key, Math.max(score, scored.get(key) ?? 0));
  });
  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([u]) => u);
}

export const isSpecialsUrl = (url: string) => LINK_STRONG.test(new URL(url).pathname);

// ---------- text helpers ----------

const BLOCK =
  'p,li,h1,h2,h3,h4,h5,h6,td,th,dd,dt,div,section,article,figcaption,blockquote,tr,header,footer,main,aside,ul,ol,table';

export function pageToLines(html: string): string[] {
  const $ = cheerio.load(html);
  $('script,style,noscript,svg,iframe,template,nav,form,select,button,[aria-hidden="true"]').remove();
  $('br').replaceWith('\n');
  $(BLOCK).each((_, el) => {
    $(el).prepend('\n').append('\n');
  });
  const raw = $('body').text().split('\n');
  const lines: string[] = [];
  for (const r of raw) {
    const s = r.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    // a bare price on its own line belongs to the previous line ("Steak Night" / "$25")
    if (/^\$\s?\d+(\.\d{1,2})?\s*(pp|p\/p|each|ea)?$/i.test(s) && lines.length) {
      lines[lines.length - 1] += ' ' + s;
      continue;
    }
    if (lines[lines.length - 1] !== s) lines.push(s);
  }
  return lines;
}

// ---------- parsing ----------

const PRICE_RE = /\$\s?(\d{1,3}(?:\.\d{1,2})?)(?![\d,])/;
const DISCOUNT_RE =
  /\b(half[\s-]?price|1\/2[\s-]?price|\d{1,2}\s?% off|2\s?(?:for|4)\s?1|two for one|buy one,? get one(?: free)?|kids eat free|bottomless|all[\s-]you[\s-]can[\s-]eat|ayce|\$\d+ off|free (?:glass|drink|dessert|pint|schooner|beer|wine|coffee|side|kids? meal))\b/i;
const SPECIAL_RE =
  /\b(specials?|happy hours?|deals?|promo(?:tion)?s?|bottomless|express lunch|lunch (?:special|deal)|kids eat free|all you can eat|(?:steak|parma|parmi|schnitzel|schnitty|pasta|pizza|taco|wings?|burger|curry|ribs?|oyster|dumpling|seafood|roast|locals?|cheap|date|quiz|trivia) nights?|daily|every ?day|every (?:night|week)|nightly|weekly|weekdays?|weekends?)\b/i;
const NEG_RE =
  /\b(gift\s?(?:card|voucher)s?|vouchers?|delivery|deliveroo|shipping|privacy|cookies? policy|copyright|terms|subscribe|newsletter|surcharge|deposit|cancellation|minimum spend|functions?|corkage|card fee|abn|careers?|jobs?|merch|private dining|loyalty|points|reviews?|stars?|rating|pool|rooms?|rent|per week|accommodation|tickets?|entry|admission|booking fee|jackpot|prizes?|raffle|draw|members?hip|eventbrite|new year'?s|nye|christmas|xmas|parking|per bottle|code|usd|pound|market price|masterclass|classes|course|book your|wedding|engagement|tour)\b/i;

// heuristic results must actually be about food or drink
const FOOD_DRINK_RE =
  /\b(happy hours?|specials?|lunch|dinner|breakfast|brunch|meals?|bottomless|banquet|kids eat free|all you can eat|ayce|schnitz\w*|parm\w*|steaks?|rump|pizzas?|pasta|burgers?|tacos?|wing\w*|ribs?|curry|curries|dumplings?|oysters?|fish|chips|roast|noodles?|ramen|pho|sushi|seafood|chicken|nachos|cocktails?|margs?|margaritas?|beers?|wines?|spritz|pints?|schooners?|jugs?|spirits|aperol|sangria|bubbles|sparkling|prosecco|mimosas?|drinks?|basics|coffees?|desserts?|cakes?|pastr\w*|tapas|share plates?|platters?|food|eats?|feeds?)\b/i;

const DAY_WORD =
  '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday|s)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const DAY_IDX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

const dayOf = (tok: string): number | undefined => {
  // abbreviations must be capitalised to avoid "sat down", "sun-dried"
  if (tok.length < 6 && tok[0] !== tok[0].toUpperCase()) return;
  return DAY_IDX[tok.slice(0, 3).toLowerCase()];
};

export function parseDays(text: string): number[] {
  const days = new Set<number>();
  if (/\b(daily|every ?day|7 days|seven days|every night|nightly)\b/i.test(text)) return [0, 1, 2, 3, 4, 5, 6];
  if (/\bweekdays?\b/i.test(text)) [1, 2, 3, 4, 5].forEach((d) => days.add(d));
  if (/\bweekends?\b/i.test(text)) [0, 6].forEach((d) => days.add(d));
  let rest = text;
  const rangeRe = new RegExp(`\\b(${DAY_WORD})s?\\.?\\s*(?:-|–|—|to|till|until|thru|through)\\s*(${DAY_WORD})s?\\b`, 'gi');
  rest = rest.replace(rangeRe, (m, a: string, b: string) => {
    const s = dayOf(a);
    const e = dayOf(b);
    if (s === undefined || e === undefined) return m;
    for (let d = s; ; d = (d + 1) % 7) {
      days.add(d);
      if (d === e) break;
    }
    return ' ';
  });
  for (const m of rest.matchAll(new RegExp(`\\b(${DAY_WORD})s?\\b`, 'gi'))) {
    const d = dayOf(m[1]);
    if (d !== undefined) days.add(d);
  }
  return [...days].sort((a, b) => a - b);
}

const T = '\\d{1,2}(?:[:.]\\d{2})?\\s?(?:am|pm)?';
const TIME_RANGE = new RegExp(`\\b(${T})\\s?(?:-|–|—|to|till|til|until)\\s?(${T}|close|late|midnight|noon)`, 'i');
const TIME_SINGLE = /\b(?:from|after|until|till|before|starts?)\s+\d{1,2}(?:[:.]\d{2})?\s?(?:am|pm)\b/i;

export function parseTime(text: string): string | undefined {
  const r = text.match(TIME_RANGE);
  if (r && /am|pm|close|late|midnight|noon/i.test(r[0])) return r[0].replace(/\s+/g, ' ').trim();
  const s = text.match(TIME_SINGLE);
  return s?.[0];
}

export function categorise(text: string, time?: string): Category {
  if (/happy hours?/i.test(text)) return 'happy-hour';
  if (/\b(breakfast|brunch)\b/i.test(text)) return 'breakfast';
  if (/\blunch\b/i.test(text)) return 'lunch';
  const drinks = /\b(cocktails?|beers?|wines?|spritz|pints?|schooners?|jugs?|margaritas?|aperol|sangria|bubbles|prosecco|drinks?|tap)\b/i.test(text);
  const food = /\b(schnitzel|schnitty|parma|parmi|steak|pizza|pasta|burgers?|tacos?|wings|ribs|curry|dumplings?|oysters?|fish|chips|roast|noodles?|ramen|sushi|meal|banquet|dinner)\b/i.test(text);
  if (drinks && !food) return 'drinks';
  if (/\b(dinner|night|nightly|evening)\b/i.test(text)) return 'dinner';
  const startPm = time?.match(/(\d{1,2})(?:[:.]\d{2})?\s?pm/i);
  if (startPm && Number(startPm[1]) >= 5 && Number(startPm[1]) < 12) return 'dinner';
  if (time && /am\b/i.test(time)) return 'lunch';
  return 'other';
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// ---------- candidate extraction ----------

export function extractCandidates(html: string, sourceUrl: string): Candidate[] {
  const lines = pageToLines(html);
  const relaxed = isSpecialsUrl(sourceUrl);
  const strict: Candidate[] = [];
  const loose: Candidate[] = [];
  let ctxDays: number[] = [];
  let ctxHeading: string | undefined;
  let ttl = 0;

  for (const line of lines) {
    if (ttl-- <= 0) {
      ctxDays = [];
      ctxHeading = undefined;
    }
    const hasPrice = PRICE_RE.test(line);
    // short line without a price: maybe a heading that gives context
    if (!hasPrice && line.length <= 60) {
      const d = parseDays(line);
      if (d.length || SPECIAL_RE.test(line)) {
        ctxDays = d.length ? d : ctxDays;
        ctxHeading = line;
        ttl = 8;
      }
    }
    if (line.length < 6 || line.length > 320) continue;
    const discount = line.match(DISCOUNT_RE)?.[0];
    if (!hasPrice && !discount) continue;
    if (NEG_RE.test(line)) continue;
    if (!FOOD_DRINK_RE.test(line) && !(ctxHeading && FOOD_DRINK_RE.test(ctxHeading))) continue;

    const lineDays = parseDays(line);
    const strong = SPECIAL_RE.test(line) || lineDays.length > 0 || !!discount;
    const ctxOk = ctxDays.length > 0 || (!!ctxHeading && SPECIAL_RE.test(ctxHeading));
    if (!strong && !ctxOk && !relaxed) continue;

    const priceMatch = line.match(PRICE_RE);
    const price = priceMatch ? Number(priceMatch[1]) : undefined;
    const time = parseTime(line) ?? (ctxHeading ? parseTime(ctxHeading) : undefined);
    const context = ctxHeading && ctxHeading !== line ? ctxHeading : undefined;
    const c: Candidate = {
      line,
      context,
      sourceUrl,
      title: clip(line, 110),
      details: [context, line.length > 110 ? line : undefined].filter(Boolean).join(' — ') || undefined,
      price: price && price > 0 && price <= 300 ? price : undefined,
      discount,
      days: lineDays.length ? lineDays : ctxDays,
      time,
      category: categorise(`${context ?? ''} ${line}`, time),
    };
    (strong ? strict : loose).push(c);
  }
  // a page with lots of priced lines and no special wording is a menu, not a specials list
  return strict.length + loose.length > 25 ? strict.slice(0, 25) : [...strict, ...loose];
}
