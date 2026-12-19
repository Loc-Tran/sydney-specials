import * as cheerio from 'cheerio';
import type { CuisineId } from '../shared/cuisines';
import type { Venue } from '../shared/types';

// Keywords per cuisine. Matched against OSM cuisine tags, venue names and website metadata.
const RULES: [CuisineId, RegExp][] = [
  ['modern-australian', /\b(modern australian|mod oz|contemporary australian|australian(?! owned))\b/i],
  ['chinese', /\b(chinese|cantonese|sichuan|szechuan|yum ?cha|dim ?sum|dumplings?|hot ?pot|shanghai|hunan|peking|xinjiang|taiwanese|xiao long bao|noodle house)\b/i],
  ['japanese', /\b(japanese|sushi|ramen|izakaya|yakitori|omakase|teppanyaki|udon|katsu|donburi|robata|sake bar|wagyu yakiniku|yakiniku)\b/i],
  ['korean', /\b(korean|k-?bbq|bibimbap|tteokbokki|soju|bulgogi|kimchi)\b/i],
  ['thai', /\b(thai|som ?tum|pad thai)\b/i],
  ['vietnamese', /\b(vietnamese|pho|banh ?mi|bun bo)\b/i],
  ['sea', /\b(malaysian|indonesian|filipino|singapore(?:an)?|laksa|hawker|burmese|cambodian|laotian|nasi|rendang)\b/i],
  ['indian', /\b(indian|nepal(?:ese|i)|himalaya[n]?|tandoor[i]?|biryani|sri lankan|momos?|dosa|curry house|punjabi|bengali)\b/i],
  ['italian', /\b(italian|italia|pizza|pizzeria|trattoria|osteria|pasta|cucina|ristorante|enoteca|gnocchi)\b/i],
  ['greek', /\b(greek|souvlaki|gyros?|hellenic|taverna|ouzo)\b/i],
  ['turkish', /\b(turkish|kebabs?|g[oö]zleme|pide|ottoman|anatolian|istanbul)\b/i],
  ['middle-eastern', /\b(lebanese|middle eastern|persian|iranian|israeli|syrian|arab(?:ic|ian)?|falafel|shawarma|mezze|levant(?:ine)?|afghan|iraqi|manoush)\b/i],
  ['mexican', /\b(mexican|margaritas?|tacos?|taqueria|cantina|burritos?|latin|peruvian|brazilian|argentin(?:e|ian)|colombian|south american|churrasco)\b/i],
  ['spanish', /\b(spanish|tapas|paella|portuguese|iberian|basque)\b/i],
  ['french', /\b(french|brasserie|cr[eê]pe(?:rie)?s?|parisian|bouchon)\b/i],
  ['european', /\b(german|austrian|polish|russian|czech|croatian|hungarian|irish|british|swiss|ukrainian|serbian|eastern european|european)\b/i],
  ['african', /\b(african|ethiopian|moroccan|egyptian|nigerian|eritrean)\b/i],
  ['american', /\b(american|burgers?|bbq|barbecue|smokehouse|smoked meats?|wings|fried chicken|chicken shop|broaster|diner|hot ?dogs?|southern|tex-?mex)\b/i],
  ['seafood', /\b(seafood|fish|fishermans?|oysters?|fish (?:and|&|n) chips|fishmonger|fish market|lobster)\b/i],
  ['steak', /\b(steak ?house|steaks?|butchers?|grill|chop ?house|charcoal|rotisserie)\b/i],
  ['vegetarian', /\b(vegetarian|vegan|plant[- ]based)\b/i],
  ['dessert', /\b(desserts?|cakes?|bakery|patisserie|gelat(?:o|eria)|ice ?cream|donuts?|bubble tea|creamery|chocolate)\b/i],
  ['cafe', /\b(?:caf[eé](?![a-z])|(?:coffee|espresso|brunch|breakfast|roasters?)\b)/i],
  ['fusion', /\b(fusion|hybrid|nikkei|east meets west|modern asian|pan[- ]asian|asian[- ]inspired)\b/i],
];
const FINE_DINING = /\b(fine dining|degustation|tasting menu|chef'?s (?:hat|table)|hatted|two hats|three hats|omakase|michelin|good food guide)\b/gi;
const BAR_RE = /\b(cocktails?|wine bar|small bar|cocktail bar|bar (?:&|and) (?:bistro|restaurant|kitchen|dining)|rooftop bar|speakeasy)\b/i;
const PUB_NAME = /\b(hotel|tavern|inn|arms|pub|brewery|brew ?house|ale house|alehouse)\b/i;
const CLUB_NAME = /\b(rsl|leagues|bowling|bowlo|sailing|golf|rugby|football|soccer|sports|workers|services|returned|ex-?services|club|clubhouse)\b/i;
// cuisines in different families at one venue (e.g. Japanese + Peruvian) = fusion;
// Italian + Greek at a "Mediterranean" place doesn't count
const FAMILY: Partial<Record<CuisineId, string>> = {
  chinese: 'east-asia', japanese: 'east-asia', korean: 'east-asia',
  thai: 'se-asia', vietnamese: 'se-asia', sea: 'se-asia',
  indian: 'south-asia',
  italian: 'med', greek: 'med', turkish: 'med', 'middle-eastern': 'med', spanish: 'med', french: 'med', european: 'med',
  mexican: 'latin', african: 'africa',
};

/** Compact, storable summary of a venue's homepage used for classification. */
export interface SiteSignals {
  meta: string; // title, descriptions, top headings
  serves: string; // schema.org servesCuisine
  fine: string[]; // distinct fine-dining phrases on the page
}

export function siteSignals(html: string): SiteSignals {
  const $ = cheerio.load(html);
  let serves = '';
  $('script[type="application/ld+json"]').each((_, el) => {
    const m = ($(el).text() || '').match(/"servesCuisine"\s*:\s*(\[[^\]]*\]|"[^"]*")/);
    if (m) serves += ' ' + m[1].replace(/[\[\]"]/g, ' ');
  });
  const meta = [
    $('title').first().text(),
    $('meta[name="description"]').attr('content'),
    $('meta[property="og:description"]').attr('content'),
    $('h1').slice(0, 3).text(),
    $('h2').slice(0, 4).text(),
  ]
    .filter(Boolean)
    .join(' | ')
    .replace(/\s+/g, ' ')
    .slice(0, 600);
  $('script,style,noscript').remove();
  const body = $('body').text().replace(/\s+/g, ' ').slice(0, 30_000);
  const fine = [...new Set([...body.matchAll(FINE_DINING)].map((m) => m[0].toLowerCase()))];
  return { meta, serves: serves.replace(/\s+/g, ' ').trim().slice(0, 200), fine };
}

const ADULT_RE = /\b(strip club|strip shows?|adult entertainment|gentlemen'?s club|brothel|topless waitress)/i;

/** Venues that shouldn't appear in a food-specials app at all. */
export const isExcludedVenue = (v: Venue, sig?: SiteSignals) => ADULT_RE.test(`${v.name} ${sig?.meta ?? ''}`);

/** Pick cuisine groups for a venue (usually 1–3). */
export function classifyCuisine(v: Venue, sig?: SiteSignals): CuisineId[] {
  const score = new Map<CuisineId, number>();
  const add = (id: CuisineId, n: number) => score.set(id, (score.get(id) ?? 0) + n);
  const strongHits = new Set<CuisineId>(); // from tag / name / schema: reliable

  const sources: [string, number, boolean][] = [
    [(v.cuisine ?? '').replace(/_/g, ' '), 3, true],
    [v.name, 3, true],
    [sig?.serves ?? '', 3, true],
    [sig?.meta ?? '', 1, false],
  ];
  for (const [text, weight, strong] of sources) {
    if (!text.trim()) continue;
    for (const [id, re] of RULES) {
      if (re.test(text)) {
        add(id, weight);
        if (strong) strongHits.add(id);
      }
    }
  }

  const out: CuisineId[] = [];
  const isClub = CLUB_NAME.test(v.name) && v.type !== 'cafe';
  if (isClub) out.push('club');
  else if (v.type === 'pub' || (PUB_NAME.test(v.name) && v.type !== 'cafe')) out.push('pub');
  if (v.type === 'cafe' || /\bcaf[eé](?![a-z])/i.test(v.name)) out.push('cafe');

  const ranked = [...score.entries()].filter(([id]) => !out.includes(id)).sort((a, b) => b[1] - a[1]);
  const top = ranked[0]?.[1] ?? 0;
  // keep the strongest matches; a website-only hit needs to stand out to count
  for (const [id, s] of ranked) {
    if (out.length >= 3) break;
    if (s >= Math.max(1, top * 0.6)) out.push(id);
  }
  // pubs and clubs mention burgers/steak/pizza everywhere; only keep those if strongly signalled
  if (out.includes('pub') || out.includes('club')) {
    for (const id of ['american', 'steak', 'italian', 'modern-australian'] as CuisineId[]) {
      if (out.includes(id) && !strongHits.has(id)) out.splice(out.indexOf(id), 1);
    }
  }

  const families = new Set([...strongHits, ...out].map((id) => FAMILY[id]).filter(Boolean));
  if (families.size >= 2 && !out.includes('fusion')) out.push('fusion');

  const fineOk = !['pub', 'fast_food', 'cafe'].includes(v.type) && !isClub;
  if (sig && fineOk && (new RegExp(FINE_DINING.source, 'i').test(sig.meta) || sig.fine.length >= 2)) out.push('fine-dining');

  if (!out.length) out.push(v.type === 'bar' || BAR_RE.test(`${v.name} ${sig?.meta ?? ''}`) ? 'bar' : 'other');
  if (v.type === 'bar' && !out.includes('bar')) out.push('bar');
  return [...new Set(out)];
}
