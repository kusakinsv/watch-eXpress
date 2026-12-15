import { mkdirSync, readFileSync, writeFileSync, existsSync, renameSync, appendFileSync, copyFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const read = (p) => { try { return JSON.parse(String(readFileSync(p, 'utf8')).replace(/^\uFEFF/, '')); } catch { return null; } };
const MAX_SEEN = 500;

// Клон на D:, каталог данных на C: — renameSync даёт EXDEV; тогда копируем и убираем оригинал.
function moveFile(from, to) {
  try { renameSync(from, to); return; }
  catch (e) {
    if (e && ['EXDEV', 'EPERM', 'EBUSY', 'EACCES'].includes(e.code)) { copyFileSync(from, to); rmSync(from, { force: true }); return; }
    throw e;
  }
}

export function mergeStates(dataRaw, legacyRaw) {
  if (!legacyRaw) return { state: dataRaw, changed: false };
  if (!dataRaw) return { state: legacyRaw, changed: true };
  const seen = Array.from(new Set([...(dataRaw.seen ?? []), ...(legacyRaw.seen ?? [])])).slice(-MAX_SEEN);
  return {
    changed: true,
    state: {
      seen,
      paused: dataRaw.paused === true || legacyRaw.paused === true,
      baseline: dataRaw.baseline === true || legacyRaw.baseline === true,
      lastToastAt: Math.max(dataRaw.lastToastAt ?? 0, legacyRaw.lastToastAt ?? 0),
      lastActivityAt: Math.max(dataRaw.lastActivityAt ?? 0, legacyRaw.lastActivityAt ?? 0),
      watchChatId: typeof dataRaw.watchChatId === 'string' && dataRaw.watchChatId
        ? dataRaw.watchChatId
        : (typeof legacyRaw.watchChatId === 'string' && legacyRaw.watchChatId ? legacyRaw.watchChatId : null),
    },
  };
}

export function moveRuntime({ pluginDir, dataDir }) {
  const moved = []; const merged = [];
  if (!pluginDir || !dataDir || pluginDir === dataDir) return { moved, merged };
  mkdirSync(dataDir, { recursive: true });

  const pState = join(pluginDir, 'state.json'); const dState = join(dataDir, 'state.json');
  if (existsSync(pState)) {
    const legacy = read(pState); const data = read(dState);
    if (!data) { moveFile(pState, dState); moved.push('state.json'); }
    else {
      writeFileSync(dState, JSON.stringify(mergeStates(data, legacy).state));
      moveFile(pState, pState + '.legacy'); merged.push('state.json');
    }
  }

  const pLog = join(pluginDir, 'watch.log'); const dLog = join(dataDir, 'watch.log');
  if (existsSync(pLog)) {
    if (!existsSync(dLog)) { moveFile(pLog, dLog); moved.push('watch.log'); }
    else {
      appendFileSync(dLog, '\n=== legacy watch.log (каталог плагина) ===\n' + readFileSync(pLog, 'utf8'));
      moveFile(pLog, pLog + '.legacy'); merged.push('watch.log');
    }
  }

  const pLock = join(pluginDir, 'watch.lock'); const dLock = join(dataDir, 'watch.lock');
  if (existsSync(pLock)) {
    if (!existsSync(dLock)) { moveFile(pLock, dLock); moved.push('watch.lock'); }
    else { moveFile(pLock, pLock + '.legacy'); merged.push('watch.lock'); }
  }
  return { moved, merged };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pluginDir = process.argv[2];
  const dataDir = process.argv[3];
  if (!pluginDir || !dataDir) { console.error('нужны два аргумента: <каталог плагина> <каталог данных>'); process.exit(2); }
  const r = moveRuntime({ pluginDir, dataDir });
  console.log(JSON.stringify(r));
}
