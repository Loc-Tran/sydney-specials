import { BOT_TOKEN, USER_AGENT } from './config';

type Rule = { allow: boolean; re: RegExp; len: number };
const cache = new Map<string, Promise<Rule[]>>();
const DISALLOW_ALL: Rule[] = [{ allow: false, re: /^/, len: 0 }];

function toRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp('^' + body + (anchored ? '$' : ''));
}

export function parseRobots(txt: string): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of txt.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === 'allow' || key === 'disallow') && current) {
      lastWasAgent = false;
      if (!value) continue; // empty Disallow = allow everything
      current.rules.push({ allow: key === 'allow', re: toRegex(value), len: value.length });
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a.includes(BOT_TOKEN)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  return chosen.flatMap((g) => g.rules);
}

async function loadRules(origin: string): Promise<Rule[]> {
  try {
    const res = await fetch(origin + '/robots.txt', {
      headers: { 'user-agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (res.status >= 500) return DISALLOW_ALL;
    if (!res.ok) return [];
    return parseRobots(await res.text());
  } catch {
    return [];
  }
}

export async function isAllowed(url: URL): Promise<boolean> {
  let p = cache.get(url.origin);
  if (!p) {
    p = loadRules(url.origin);
    cache.set(url.origin, p);
  }
  const rules = await p;
  const path = url.pathname + url.search;
  let best: Rule | undefined;
  for (const r of rules) {
    if (!r.re.test(path)) continue;
    if (!best || r.len > best.len || (r.len === best.len && r.allow)) best = r;
  }
  return best ? best.allow : true;
}
