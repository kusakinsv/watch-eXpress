import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { readFileSync as rf } from 'node:fs';
import { parseAuthStatus, startupPlan, setPaused } from '../../scripts/watch-session.mjs';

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
  const cmd = rf(new URL('../../.opencode/command/watch-express.md', import.meta.url), 'utf8');
  assert.match(cmd, /watch-session\.mjs start/, 'детерминированная проверка сессии и канала');
  assert.match(cmd, /auth_qr_start/, 'QR — MCP-инструментом, и только когда сессии нет');
  assert.match(cmd, /auth_qr_poll/);
  assert.match(cmd, /ensure-watch-channel\.mjs/, 'канал — идемпотентным ensure');
  assert.match(cmd, /watch-session\.mjs pause/, 'фон ставится на паузу при захвате');
  assert.match(cmd, /watch-session\.mjs resume/, 'и снимается при выходе');
  assert.match(cmd, /⚡ \*\*OpenCode:/, 'ответы в канал с префиксом');
});

test('/watch-express: канал проверяется на живость ВСЕГДА (id из state.json мог быть покинут)', () => {
  const cmd = rf(new URL('../../.opencode/command/watch-express.md', import.meta.url), 'utf8');
  assert.match(cmd, /всегда/i, 'ensure вызывается и при needChannel=false');
  assert.match(cmd, /chats info/, 'живость — по chat_info, а не по наличию id');
  assert.match(cmd, /dropped/, 'покинутый канал не должен молча оставаться в state.json');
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

