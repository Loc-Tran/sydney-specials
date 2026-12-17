import { USER_AGENT } from './config';
import { isAllowed } from './robots';

const MAX_BYTES = 3_000_000;

type Page = { finalUrl: string; html: string };

/** Fetch a page, retrying once on timeouts, network errors and 5xx responses. */
export async function fetchHtml(url: string): Promise<Page | null> {
  const first = await fetchOnce(url);
  if (first !== 'retry') return first;
  await new Promise((r) => setTimeout(r, 2000));
  const second = await fetchOnce(url);
  return second === 'retry' ? null : second;
}

async function fetchOnce(url: string): Promise<Page | null | 'retry'> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!(await isAllowed(u))) return null;
  try {
    const res = await fetch(u, {
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'en-AU,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status >= 500) return 'retry';
    if (!res.ok) return null;
    if (!(res.headers.get('content-type') ?? '').includes('html')) return null;
    if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) return null;
    const finalUrl = res.url || url;
    if (new URL(finalUrl).origin !== u.origin && !(await isAllowed(new URL(finalUrl)))) return null;
    const html = await res.text();
    if (html.length > MAX_BYTES) return null;
    return { finalUrl, html };
  } catch {
    return 'retry';
  }
}
