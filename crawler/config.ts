// Greater Sydney bounding box (south, west, north, east)
export const BBOX = { south: -34.33, west: 150.5, north: -33.4, east: 151.35 };

export const USER_AGENT =
  'SydneySpecialsBot/1.0 (non-commercial specials finder; respects robots.txt)';
export const BOT_TOKEN = 'sydneyspecialsbot';

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const MAX_VENUES_PER_RUN = num(process.env.MAX_VENUES, 900);
export const CONCURRENCY = num(process.env.CONCURRENCY, 12);
export const MAX_RUNTIME_MIN = num(process.env.MAX_RUNTIME_MIN, 45);
export const MAX_EXTRA_PAGES = 3; // specials/happy-hour pages followed per venue
export const RECRAWL_DAYS_WITH_SPECIALS = 2;
export const RECRAWL_DAYS_OTHERS = 6;
export const SPECIAL_TTL_DAYS = 21; // drop specials not re-confirmed within this time
export const CHAIN_THRESHOLD = 4; // websites shared by this many venues are treated as chains and skipped
export const DAY_MS = 86_400_000;

// Sites we can't usefully crawl (login walls, aggregators, ordering platforms)
export const SKIP_HOSTS = [
  'facebook.com', 'instagram.com', 'linktr.ee', 'tiktok.com', 'ubereats.com', 'doordash.com',
  'menulog.com.au', 'zomato.com', 'tripadvisor.com', 'tripadvisor.com.au', 'google.com',
  'business.site', 'bopple.app', 'mryum.com', 'opentable.com', 'opentable.com.au',
  'thefork.com.au', 'quandoo.com.au', 'yelp.com', 'deliveroo.com.au', 'twitter.com', 'x.com',
];
