// Канал часового: ensure проверяет сохранённый id живьём, усыновляет существующий по имени
// или создаёт новый. Часовой подхватывает watchChatId из state.json.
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

/** Жив ли канал: мы в нём участник, он не удалён, и есть ключи получателя — без этого
 *  `send message` падает ещё до отправки («no keys to encrypt for»). Канал, из которого
 *  аккаунт вышел (в клиенте «покинуть»/«удалить»), остаётся в state.json валидным uuid,
 *  но сервер убирает его из списка чатов: читать и писать нельзя. */
export function isChatAlive(chat) {
  if (!chat || typeof chat !== 'object') return false;
  if (chat.left === true) return false;
  if (typeof chat.deleted_at === 'string' && chat.deleted_at) return false;
  const members = (Array.isArray(chat.member_huids) && chat.member_huids.length > 0) || chat.members_count > 0;
  const keys = Array.isArray(chat.keys) && chat.keys.length > 0;
  return members && keys;
}

/** Проверка сохранного id живьём. Мёртвый канал — это не ошибка: id просто выбрасываем.
 *  А вот сетевой сбой/401 угадывать нельзя: вернётся error, и state.json не трогаем. */
async function checkChat({ run, id }) {
  const r = await run(['chats', 'info', id, '-o', 'json']);
  if (!r.ok) {
    const text = String(r.stderr || r.stdout);
    if (/not found/i.test(text)) return { alive: false };
    return { error: 'chats info code=' + r.code + ': ' + text.slice(0, 200) };
  }
  try {
    return { alive: isChatAlive(JSON.parse(r.stdout)) };
  } catch {
    return { error: 'chats info ' + id + ': ответ не JSON' };
  }
}

export async function ensureWatchChannel({ statePath, hostnameValue = hostname(), run = runCli }) {
  const raw = readJsonSafe(statePath);
  const existing = chatIdOf(raw);
  let dropped;
  if (existing) {
    const chk = await checkChat({ run, id: existing });
    if (chk.error) return { created: false, id: existing, error: chk.error };
    if (chk.alive) return { created: false, id: existing };
    dropped = existing; // канал существовал, но аккаунт из него вышел — ищем/заводим новый
  }
  const name = 'OpenCode Watch ' + machineTag(hostnameValue);
  // Локального состояния нет (или канал в нём мёртв) — сначала ищем канал по имени в самом
  // eXpress: потеря state.json не должна плодить второй канал.
  const found = await findChatByName({ run, name });
  if (found.error) return { created: false, id: existing, error: found.error };
  if (found.id) {
    await writeState(statePath, raw, found.id);
    return { created: false, adopted: true, id: found.id, name, ...(dropped ? { dropped } : {}) };
  }
  const r = await run(['chats', 'create', name, '--type', 'channel', '-o', 'json']);
  if (!r.ok) return { created: false, id: existing, error: 'chats create code=' + r.code + ': ' + String(r.stderr || r.stdout).slice(0, 200) };
  let id = null;
  try {
    const j = JSON.parse(r.stdout);
    if (typeof j?.group_chat_id === 'string' && j.group_chat_id) id = j.group_chat_id;
  } catch {}
  if (!id) return { created: false, id: existing, error: 'в ответе chats create нет group_chat_id' };
  await writeState(statePath, raw, id);
  return { created: true, id, name, ...(dropped ? { dropped } : {}) };
}

export async function greetWatch({ statePath, run = runCli }) {
  const id = chatIdOf(readJsonSafe(statePath));
  if (!id) return { sent: false, error: 'в state.json нет watchChatId' };
  const r = await run(['send', 'message', id, SELF_PREFIX + 'часовой активен — пиши команды сюда']);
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
