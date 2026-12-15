// Канал часового создаётся установкой сразу после QR — пользователю не надо ждать,
// пока сервис поднимет плагин. Часовой подхватывает watchChatId из state.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hostname } from 'node:os';
import { pathToFileURL } from 'node:url';
import { machineTag, SELF_PREFIX } from '../.opencode/plugins/express-watch/core.mjs';
import { readJsonSafe, runCli, resolveDataDir } from '../.opencode/plugins/express-watch/cli.mjs';

const chatIdOf = (raw) => (typeof raw?.watchChatId === 'string' && raw.watchChatId ? raw.watchChatId : null);

async function writeState(statePath, raw, id) {
  mkdirSync(dirname(statePath), { recursive: true });
  writeFileSync(
    statePath,
    JSON.stringify({
      seen: Array.isArray(raw?.seen) ? raw.seen : [],
      paused: raw?.paused === true,
      baseline: raw?.baseline === true,
      lastToastAt: typeof raw?.lastToastAt === 'number' ? raw.lastToastAt : 0,
      lastActivityAt: typeof raw?.lastActivityAt === 'number' ? raw.lastActivityAt : 0,
      watchChatId: id,
    }),
  );
}

/** Ищем уже существующий канал по точному имени (регистр не важен). Не нашёл — null
 *  (CLI печатает «No chats matching» без JSON); упал — вераем ошибку, угадывать нельзя. */
async function findChatByName({ run, name }) {
  const r = await run(['chats', 'find', name, '--type', 'channel', '-o', 'json']);
  if (!r.ok) return { error: 'chats find code=' + r.code + ': ' + String(r.stderr || r.stdout).slice(0, 200) };
  let list = null;
  try {
    const j = JSON.parse(r.stdout);
    if (Array.isArray(list = j)) list = j; else list = null;
  } catch { list = null; }
  if (!list) return { id: null };
  const want = name.trim().toLowerCase();
  const hit = list.find((c) => typeof c?.name === 'string' && c.name.trim().toLowerCase() === want && typeof c?.group_chat_id === 'string' && c.group_chat_id);
  return { id: hit ? hit.group_chat_id : null };
}

export async function ensureWatchChannel({ statePath, hostnameValue = hostname(), run = runCli }) {
  const raw = readJsonSafe(statePath);
  const existing = chatIdOf(raw);
  if (existing) return { created: false, id: existing };
  const name = 'OpenCode Watch ' + machineTag(hostnameValue);
  // Локального состояния нет — сначала ищем канал по имени в самом eXpress:
  // потеря state.json не должна плодить второй канал.
  const found = await findChatByName({ run, name });
  if (found.error) return { created: false, error: found.error };
  if (found.id) {
    await writeState(statePath, raw, found.id);
    return { created: false, adopted: true, id: found.id, name };
  }
  const r = await run(['chats', 'create', name, '--type', 'channel', '-o', 'json']);
  if (!r.ok) return { created: false, error: 'chats create code=' + r.code + ': ' + String(r.stderr || r.stdout).slice(0, 200) };
  let id = null;
  try {
    const j = JSON.parse(r.stdout);
    if (typeof j?.group_chat_id === 'string' && j.group_chat_id) id = j.group_chat_id;
  } catch {}
  if (!id) return { created: false, error: 'в ответе chats create нет group_chat_id' };
  await writeState(statePath, raw, id);
  return { created: true, id, name };
}

export async function greetWatch({ statePath, run = runCli }) {
  const id = chatIdOf(readJsonSafe(statePath));
  if (!id) return { sent: false, error: 'в state.json нет watchChatId' };
  const r = await run(['send', 'message', id, SELF_PREFIX + 'часовой активен — канал создан установкой, пиши команды сюда']);
  return r.ok ? { sent: true } : { sent: false, error: 'send message code=' + r.code + ': ' + String(r.stderr || r.stdout).slice(0, 200) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  const statePath = process.argv[3] || join(resolveDataDir(process.env), 'state.json');
  const r = mode === 'ensure' ? await ensureWatchChannel({ statePath }) : mode === 'greet' ? await greetWatch({ statePath }) : null;
  if (!r) {
    console.error('использование: ensure-watch-channel.mjs <ensure|greet> [путь к state.json]');
    process.exit(2);
  }
  console.log(JSON.stringify(r));
  process.exit(r.error && !r.id && !r.sent ? 1 : 0);
}
