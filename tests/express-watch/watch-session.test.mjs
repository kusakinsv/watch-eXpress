import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync, utimesSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { readFileSync as rf } from 'node:fs';
import { parseAuthStatus, startupPlan, setPaused, sessionToken, lockHolder, claimWatcherLock, touchWatcherLock, releaseWatcherLock, pendingPlan } from '../../scripts/watch-session.mjs';

const msgState = (over = {}) => ({ seen: ['a'], paused: false, baseline: true, lastToastAt: 1, lastActivityAt: 2, watchChatId: 'chat-1', ...over });

test('parseAuthStatus: «Authenticated.» — сессия; «Not authenticated.» и пустой вывод — нет', () => {
  assert.equal(parseAuthStatus('Authenticated. Token: SFMyNTY...'), true);
  assert.equal(parseAuthStatus('Not authenticated. Use `express auth import <token>` to login.'), false);
  assert.equal(parseAuthStatus(''), false);
  assert.equal(parseAuthStatus(null), false);
});

test('parseAuthStatus: «Authenticated», но apigw-ключей нет — всё равно нужна перелогинка (QR)', () => {
  // после «auth logout + auth refresh» токен живой, а ключей нет — сообщения не читать
  assert.equal(parseAuthStatus('Authenticated. Token: ...\nApigw: not configured. Run \'express auth login\' or \'express auth qr\' to enable.'), false);
  assert.equal(parseAuthStatus('Authenticated. Token: ...\nApigw: enabled (signing: 52da...)'), true);
});

test('startupPlan: сессия и канал есть — ни QR, ни канал не нужны', () => {
  const p = startupPlan({ authed: true, state: msgState() });
  assert.deepEqual(p, { needLogin: false, needChannel: false, channel: 'chat-1', paused: false });
});

test('startupPlan: нет сессии — нужен QR; нет канала — нужен ensure (независимо)', () => {
  assert.equal(startupPlan({ authed: false, state: msgState() }).needLogin, true);
  assert.equal(startupPlan({ authed: true, state: msgState({ watchChatId: null }) }).needChannel, true);
  assert.equal(startupPlan({ authed: false, state: null }).needChannel, true);
  assert.equal(startupPlan({ authed: true, state: msgState({ paused: true }) }).paused, true);
});

test('setPaused: ставит и снимает паузу, поля бережёт, файл создаёт', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ew-sess-')); const p = join(dir, 'state.json');
  writeFileSync(p, JSON.stringify(msgState()));
  assert.equal(setPaused(p, true).paused, true);
  const st = JSON.parse(readFileSync(p, 'utf8'));
  assert.equal(st.paused, true); assert.deepEqual(st.seen, ['a']); assert.equal(st.watchChatId, 'chat-1'); assert.equal(st.baseline, true);
  assert.equal(setPaused(p, false).paused, false);
  const p2 = join(dir, 'нет', 'state.json');
  assert.equal(setPaused(p2, true).paused, true);
  assert.equal(JSON.parse(readFileSync(p2, 'utf8')).paused, true);
});

test('/watch-express: QR только при отсутствии сессии, канал через идемпотентный ensure, фон замолкает', () => {
  const cmd = rf(new URL('../../.opencode/skills/watch-express/SKILL.md', import.meta.url), 'utf8');
  assert.match(cmd, /watch-session\.mjs start/, 'детерминированная проверка сессии и канала');
  assert.match(cmd, /auth_qr_start/, 'QR — MCP-инструментом, и только когда сессии нет');
  assert.match(cmd, /auth_qr_poll/);
  assert.match(cmd, /ensure-watch-channel\.mjs/, 'канал — идемпотентным ensure');
  assert.match(cmd, /watch-session\.mjs pause/, 'фон ставится на паузу при захвате');
  assert.match(cmd, /watch-session\.mjs resume/, 'и снимается при выходе');
  assert.match(cmd, /⚡ \*\*OpenCode:/, 'ответы в канал с префиксом');
});

test('/watch-express: канал проверяется на живость ВСЕГДА (id из state.json мог быть покинут)', () => {
  const cmd = rf(new URL('../../.opencode/skills/watch-express/SKILL.md', import.meta.url), 'utf8');
  assert.match(cmd, /всегда/i, 'ensure вызывается и при needChannel=false');
  assert.match(cmd, /chats info/, 'живость — по chat_info, а не по наличию id');
  assert.match(cmd, /dropped/, 'покинутый канал не должен молча оставаться в state.json');
});

test('/watch-express: догоняет сообщения после последнего ответа часового и закрывает хвост', () => {
  const cmd = rf(new URL('../../.opencode/skills/watch-express/SKILL.md', import.meta.url), 'utf8');
  assert.match(cmd, /watch-session\.mjs pending/, 'pending-разбор истории канала');
  assert.match(cmd, /после последнего ответа[\s\S]*часового/i, 'опора на последний ответ часового');
  assert.match(cmd, /lastMessageIsSelf/, 'признак, что хвост за часовым');
  assert.match(cmd, /последним сообщением в канале[\s\S]*сообщение\s+часового/i, 'хвост всегда за часовым');
});

test('pendingPlan: CLI отдаёт новые первыми — переворачивает, pending после последнего self хронологически', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ew-pending-'));
  const p = join(dir, 'state.json');
  writeFileSync(p, JSON.stringify({ ...msgState(), watchChatId: 'chat-1' }));
  const cliOrder = [
    { sync_id: 'q2', body: 'второй вопрос', inserted_at: '2026-12-15T10:02:00Z' },
    { sync_id: 'q1', body: 'первый вопрос', inserted_at: '2026-12-15T10:01:00Z' },
    { sync_id: 'self', body: '⚡ **OpenCode:** ответ', inserted_at: '2026-12-15T10:00:00Z' },
    { sync_id: 'old', body: 'старьё', inserted_at: '2026-12-15T09:00:00Z' },
  ];
  const calls = [];
  const run = async (args) => { calls.push(args); return { ok: true, code: 0, stdout: JSON.stringify(cliOrder), stderr: '' }; };
  const r = await pendingPlan({ statePath: p, run });
  assert.deepEqual(r.pending.map((m) => m.sync_id), ['q1', 'q2']);
  assert.equal(r.lastMessageIsSelf, false);
  assert.deepEqual(calls[0], ['messages', 'list', 'chat-1', '-n', '50', '-o', 'json']);
});

test('pendingPlan: хвост за часовым — pending пуст, lastMessageIsSelf=true; нет канала/ошибка CLI', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ew-pending2-'));
  const p = join(dir, 'state.json');
  writeFileSync(p, JSON.stringify({ ...msgState(), watchChatId: 'chat-1' }));
  const run = async () => ({ ok: true, code: 0, stdout: JSON.stringify([{ sync_id: 'self', body: '⚡ **OpenCode:** ок' }, { sync_id: 'q', body: 'вопрос' }]), stderr: '' });
  const r = await pendingPlan({ statePath: p, run });
  assert.deepEqual(r.pending, []);
  assert.equal(r.lastMessageIsSelf, true);
  const noChat = await pendingPlan({ statePath: join(dir, 'nope.json') });
  assert.ok(noChat.error);
  const bad = await pendingPlan({ statePath: p, run: async () => ({ ok: false, code: 1, stdout: '', stderr: 'HTTP 401' }) });
  assert.match(bad.error, /401/);
});

test('/watch-express: /stop — пауза, /start — возобновление, один часовой на машину', () => {
  const cmd = rf(new URL('../../.opencode/skills/watch-express/SKILL.md', import.meta.url), 'utf8');
  assert.match(cmd, /часовой на паузе/, '/stop отвечает «на паузе», а не «остановлено»');
  assert.match(cmd, /часовой активен/, '/start возобновляет');
  assert.doesNotMatch(cmd, /слежение остановлено/, 'старое «слежение остановлено» на /stop больше не используется');
  assert.match(cmd, /heartbeat/, 'цикл продлевает замок часового');
  assert.match(cmd, /blocked/, 'вторая сессия не встаёт вторым часовым');
  assert.match(cmd, /watch-session\.mjs stop/, 'выход отпускает замок');
});

test('sessionToken: session:<OPENCODE_SESSION_ID>, без неё — session:manual', () => {
  assert.equal(sessionToken({ OPENCODE_SESSION_ID: 'ses_x' }), 'session:ses_x');
  assert.equal(sessionToken({}), 'session:manual');
  assert.equal(sessionToken(undefined), 'session:manual');
});

test('lockHolder: различает сессию и фоновый плагин', () => {
  assert.deepEqual(lockHolder('session:ses_x'), { by: 'session', id: 'ses_x' });
  assert.deepEqual(lockHolder('1234-abcd'), { by: 'background', id: '1234-abcd' });
  assert.equal(lockHolder(''), null);
  assert.equal(lockHolder(null), null);
});

const lockPath = () => join(mkdtempSync(join(tmpdir(), 'ew-lock-')), 'watch.lock');

test('claimWatcherLock: свободный замок захватывается, тот же токен — повторно ок', () => {
  const lockFile = lockPath();
  const r1 = claimWatcherLock({ lockFile, token: 'session:a' });
  assert.equal(r1.acquired, true);
  assert.equal(readFileSync(lockFile, 'utf8'), 'session:a');
  assert.equal(claimWatcherLock({ lockFile, token: 'session:a' }).acquired, true);
});

test('claimWatcherLock: другая сессия при свежем замке получает blocked с владельцем', () => {
  const lockFile = lockPath();
  claimWatcherLock({ lockFile, token: 'session:A' });
  const r = claimWatcherLock({ lockFile, token: 'session:B', nowMs: Date.now() + 5000 });
  assert.equal(r.acquired, false);
  assert.equal(r.by, 'session');
  assert.equal(r.id, 'A');
  assert.ok(r.ageMs >= 4000 && r.ageMs < 60000, 'ageMs=' + r.ageMs);
  assert.equal(readFileSync(lockFile, 'utf8'), 'session:A');
});

test('claimWatcherLock: session-замок протухает через 10 мин, фоновый — через 150 с', () => {
  const sLock = lockPath();
  claimWatcherLock({ lockFile: sLock, token: 'session:A' });
  assert.equal(claimWatcherLock({ lockFile: sLock, token: 'session:B', nowMs: Date.now() + 300_000 }).acquired, false, '5 мин — сессия ещё жива');
  assert.equal(claimWatcherLock({ lockFile: sLock, token: 'session:B', nowMs: Date.now() + 700_000 }).acquired, true, '10+ мин — перехват');

  const bLock = lockPath();
  claimWatcherLock({ lockFile: bLock, token: 'pid-rand' });
  const fresh = claimWatcherLock({ lockFile: bLock, token: 'session:B', nowMs: Date.now() + 10_000 });
  assert.equal(fresh.acquired, false); assert.equal(fresh.by, 'background'); assert.equal(fresh.id, 'pid-rand');
  assert.equal(claimWatcherLock({ lockFile: bLock, token: 'session:B', nowMs: Date.now() + 200_000 }).acquired, true, 'фоновый протух >150 с');
});

test('touchWatcherLock: продлевает свой замок, чужой/отсутствующий — false и не трогает', () => {
  const lockFile = lockPath();
  claimWatcherLock({ lockFile, token: 'session:A' });
  const old = new Date(Date.now() - 60_000);
  utimesSync(lockFile, old, old);
  assert.equal(touchWatcherLock({ lockFile, token: 'session:A' }), true);
  assert.ok(statSync(lockFile).mtimeMs > Date.now() - 5000, 'mtime освежён');
  assert.equal(touchWatcherLock({ lockFile, token: 'session:B' }), false);
  assert.equal(readFileSync(lockFile, 'utf8'), 'session:A');
  assert.equal(touchWatcherLock({ lockFile: lockPath(), token: 'session:A' }), false);
});

test('releaseWatcherLock: удаляет только свой замок', () => {
  const lockFile = lockPath();
  claimWatcherLock({ lockFile, token: 'session:A' });
  assert.equal(releaseWatcherLock({ lockFile, token: 'session:B' }), false);
  assert.equal(readFileSync(lockFile, 'utf8'), 'session:A');
  assert.equal(releaseWatcherLock({ lockFile, token: 'session:A' }), true);
  assert.equal(existsSync(lockFile), false);
  assert.equal(releaseWatcherLock({ lockFile, token: 'session:A' }), false);
});

test('плагин не отбирает session-замок через 150 с (сессия может думать минутами)', () => {
  const src = rf(new URL('../../.opencode/plugins/express-watch/index.ts', import.meta.url), 'utf8');
  assert.match(src, /SESSION_LOCK_STALE_MS\s*=\s*600_000/);
  assert.match(src, /session:/);
});

test('фоновый часовой выключен по умолчанию (иначе исполнит команду вместе с сессией дважды)', () => {
  const src = rf(new URL('../../.opencode/plugins/express-watch/index.ts', import.meta.url), 'utf8');
  assert.match(src, /EXPRESS_WATCH_ENABLE/, 'фон включается только явным флагом');
});

test('плагин-часовой не плодит QR-страницы сам — только тост с указанием /watch-express', () => {
  const src = rf(new URL('../../.opencode/plugins/express-watch/index.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /spawnQr/, 'авто-QR отключён');
  assert.match(src, /\/watch-express/, 'подсказка пользователю — через команду сессии');
});

