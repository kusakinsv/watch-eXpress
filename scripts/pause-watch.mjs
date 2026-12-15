import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

export function pauseState(raw) {
  const base = raw && typeof raw === 'object' ? raw : {};
  return {
    seen: Array.isArray(base.seen) ? base.seen : [],
    paused: true,
    baseline: base.baseline === true,
    lastToastAt: typeof base.lastToastAt === 'number' ? base.lastToastAt : 0,
    lastActivityAt: typeof base.lastActivityAt === 'number' ? base.lastActivityAt : 0,
    watchChatId: typeof base.watchChatId === 'string' && base.watchChatId ? base.watchChatId : null,
  };
}

export function pauseWatch(statePath) {
  let raw = null;
  try { raw = JSON.parse(String(readFileSync(statePath, 'utf8')).replace(/^\uFEFF/, '')); } catch {}
  const was = raw && raw.paused === true;
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(pauseState(raw)));
  return { wasPaused: !!was, created: !raw };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const p = process.argv[2];
  if (!p) { console.error('нужен путь к state.json'); process.exit(2); }
  console.log(JSON.stringify(pauseWatch(p)));
}
