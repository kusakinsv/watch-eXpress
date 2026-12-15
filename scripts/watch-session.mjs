// Детерминированная часть командного режима «/watch-express»: проверка сессии eXpress,
// замок часового (один на машину, общий с фоновым плагином), пауза фона, разбор
// недоотвеченных сообщений после последнего ответа часового.
// QR и исполнение команд делает сама сессия агента (см. .opencode/skills/watch-express/SKILL.md).
import { mkdirSync, writeFileSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJsonSafe, runCli, resolveDataDir, tryClaimLock } from '../.opencode/plugins/express-watch/cli.mjs';
import { isSelfMessage, messageBody, unansweredAfterLastSelf } from '../.opencode/plugins/express-watch/core.mjs';

export const SESSION_LOCK_PREFIX = 'session:';
// Сессия-часовой опрашивает канал через LLM-круг: на длинную команду уходят минуты, а плагин
// тикает каждые 10–40 с. Поэтому чужой session-замок живёт 10 мин, фоновый — 150 с.
export const SESSION_LOCK_STALE_MS = 600_000;
export const BACKGROUND_LOCK_STALE_MS = 150_000;
export const lockFileName = 'watch.lock';

/** Токен замка сессии: тот же на всё время сессии (heartbeat/stop зовутся отдельными запусками). */
export const sessionToken = (env) => SESSION_LOCK_PREFIX + ((env ?? {}).OPENCODE_SESSION_ID || 'manual');

/** Кто держит watch.lock: сессия (`session:<id>`) или фоновый плагин (`<pid>-<rand>`). */
export function lockHolder(raw) {
  const s = String(raw ?? '');
  if (!s) return null;
  return s.startsWith(SESSION_LOCK_PREFIX)
    ? { by: 'session', id: s.slice(SESSION_LOCK_PREFIX.length) }
    : { by: 'background', id: s };
}

const staleFor = (raw, sessionStaleMs, backgroundStaleMs) =>
  String(raw ?? '').startsWith(SESSION_LOCK_PREFIX) ? sessionStaleMs : backgroundStaleMs;

/** Захват/проверка замка часового. Свой замок просто освежается (повторный /watch-express в той
 *  же сессии — не blocked). Чужой свежий → blocked с владельцем и возрастом. Протухший → перехват. */
export function claimWatcherLock({
  lockFile,
  token,
  nowMs = Date.now(),
  sessionStaleMs = SESSION_LOCK_STALE_MS,
  backgroundStaleMs = BACKGROUND_LOCK_STALE_MS,
}) {
  let holder = null;
  let ageMs = null;
  try {
    holder = readFileSync(lockFile, 'utf8');
    ageMs = nowMs - statSync(lockFile).mtimeMs;
  } catch {}
  if (holder === token) {
    try {
      writeFileSync(lockFile, token);
      return { acquired: true };
    } catch {}
  }
  const limit = staleFor(holder, sessionStaleMs, backgroundStaleMs);
  if (holder !== null && ageMs <= limit) {
    return { acquired: false, ...lockHolder(holder), ageMs: Math.max(0, Math.round(ageMs)) };
  }
  if (tryClaimLock(lockFile, token, nowMs, limit)) return { acquired: true };
  try {
    const nowHolder = readFileSync(lockFile, 'utf8');
    if (nowHolder === token) return { acquired: true };
    return { acquired: false, ...lockHolder(nowHolder), ageMs: Math.max(0, Math.round(nowMs - statSync(lockFile).mtimeMs)) };
  } catch {
    return { acquired: false, by: 'unknown', id: '', ageMs: 0 };
  }
}

export function touchWatcherLock({ lockFile, token }) {
  try {
    if (readFileSync(lockFile, 'utf8') !== token) return false;
    writeFileSync(lockFile, token);
    return true;
  } catch {
    return false;
  }
}

export function releaseWatcherLock({ lockFile, token }) {
  try {
    if (readFileSync(lockFile, 'utf8') !== token) return false;
    unlinkSync(lockFile);
    return true;
  } catch {
    return false;
  }
}

/** Строка «Authenticated.» в начале строки = сессия есть; «Not authenticated.» — нет
 *  (регистр важен: «Not authenticated» тоже содержит «authenticated»).
 *  Живой токен без apigw-ключей (следы «auth logout» + последующего refresh) — всё
 *  равно не рабочий вход: сообщения не читаются, нужен QR. */
export function parseAuthStatus(text) {
  const t = String(text ?? '');
  if (!/^Authenticated[.\s]/m.test(t)) return false;
  return !/Apigw:\s*not configured/i.test(t);
}

export function startupPlan({ authed, state }) {
  const channel = typeof state?.watchChatId === 'string' && state.watchChatId ? state.watchChatId : null;
  return { needLogin: !authed, needChannel: !channel, channel, paused: state?.paused === true };
}

export function setPaused(statePath, val) {
  const raw = readJsonSafe(statePath) ?? {};
  const st = {
    seen: Array.isArray(raw.seen) ? raw.seen : [],
    paused: val === true,
    baseline: raw.baseline === true,
    lastToastAt: typeof raw.lastToastAt === 'number' ? raw.lastToastAt : 0,
    lastActivityAt: typeof raw.lastActivityAt === 'number' ? raw.lastActivityAt : 0,
    watchChatId: typeof raw.watchChatId === 'string' && raw.watchChatId ? raw.watchChatId : null,
  };
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(statePath, JSON.stringify(st));
  return st;
}

/** Сообщения канала после последнего ответа часового (pending) + признак, что хвост за часовым.
 *  CLI `messages list` отдаёт новые сообщения первыми — переворачиваем в хронологический порядок. */
export async function pendingPlan({ statePath, run = runCli, limit = 50 }) {
  const raw = readJsonSafe(statePath);
  const chatId = typeof raw?.watchChatId === 'string' && raw.watchChatId ? raw.watchChatId : null;
  if (!chatId) return { error: 'в state.json нет watchChatId' };
  const r = await run(['messages', 'list', chatId, '-n', String(limit), '-o', 'json'], 60_000);
  if (!r.ok) return { error: 'messages list code=' + r.code + ': ' + String(r.stderr || r.stdout).slice(0, 200) };
  let list = null;
  try {
    const parsed = JSON.parse(String(r.stdout).replace(/^\uFEFF/, ''));
    if (Array.isArray(parsed)) list = parsed;
  } catch {}
  if (!list) return { error: 'messages list: ответ не JSON-массив' };
  const chrono = list.slice().reverse();
  const plan = unansweredAfterLastSelf(chrono);
  const last = chrono[chrono.length - 1];
  return {
    chatId,
    total: chrono.length,
    lastMessageIsSelf: !!last && isSelfMessage(last),
    pending: plan.pending.map((m) => ({
      sync_id: m.sync_id,
      body: messageBody(m),
      inserted_at: m.inserted_at ?? m.time ?? null,
    })),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  const statePath = process.argv[3] || join(resolveDataDir(process.env), 'state.json');
  const lockFile = join(dirname(statePath), lockFileName);
  const token = sessionToken(process.env);
  if (mode === 'start') {
    const a = await runCli(['auth', 'status']);
    const plan = startupPlan({ authed: parseAuthStatus(a.stdout), state: readJsonSafe(statePath) });
    mkdirSync(dirname(statePath), { recursive: true });
    const lock = claimWatcherLock({ lockFile, token });
    const out = { ...plan, watcher: lock.acquired };
    if (!lock.acquired) out.blocked = { by: lock.by, id: lock.id, ageMs: lock.ageMs };
    console.log(JSON.stringify({ ...out, statePath }));
  } else if (mode === 'heartbeat') {
    const ok = touchWatcherLock({ lockFile, token });
    console.log(JSON.stringify({ ok }));
    if (!ok) process.exit(1);
  } else if (mode === 'stop') {
    console.log(JSON.stringify({ released: releaseWatcherLock({ lockFile, token }) }));
  } else if (mode === 'pause') {
    console.log(JSON.stringify(setPaused(statePath, true)));
  } else if (mode === 'resume') {
    console.log(JSON.stringify(setPaused(statePath, false)));
  } else if (mode === 'pending') {
    const r = await pendingPlan({ statePath });
    console.log(JSON.stringify(r));
    if (r.error) process.exit(1);
  } else {
    console.error('использование: watch-session.mjs <start|heartbeat|stop|pause|resume|pending> [путь к state.json]');
    process.exit(2);
  }
}
