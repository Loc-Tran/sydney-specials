import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function writeJson(path: string, data: unknown, pretty = true) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data, null, pretty ? 1 : 0) + '\n');
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 12);

export const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

export async function pool<T>(items: T[], size: number, fn: (item: T, i: number) => Promise<void>, shouldStop: () => boolean) {
  let next = 0;
  const worker = async () => {
    while (next < items.length && !shouldStop()) {
      const i = next++;
      try {
        await fn(items[i], i);
      } catch (e) {
        console.warn('worker error', e);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}
