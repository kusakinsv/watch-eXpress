// Детерминированная часть командного режима «/watch-express»: проверка сессии eXpress
// и канала часового, пауза/возобновление фонового плагина. QR и исполнение команд
// делает сама сессия агента (см. .opencode/command/watch-express.md).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJsonSafe, runCli, resolveDataDir } from '../.opencode/plugins/express-watch/cli.mjs';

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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  const statePath = process.argv[3] || join(resolveDataDir(process.env), 'state.json');
  if (mode === 'start') {
    const a = await runCli(['auth', 'status']);
    const plan = startupPlan({ authed: parseAuthStatus(a.stdout), state: readJsonSafe(statePath) });
    console.log(JSON.stringify({ ...plan, statePath }));
  } else if (mode === 'pause') {
    console.log(JSON.stringify(setPaused(statePath, true)));
  } else if (mode === 'resume') {
    console.log(JSON.stringify(setPaused(statePath, false)));
  } else {
    console.error('использование: watch-session.mjs <start|pause|resume> [путь к state.json]');
    process.exit(2);
  }
}
