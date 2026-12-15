import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { readFileSync as rf } from 'node:fs';
import { pickWatchChatId, SELF_PREFIX } from '../../.opencode/plugins/express-watch/core.mjs';
import { ensureWatchChannel, greetWatch } from '../../scripts/ensure-watch-channel.mjs';

const tmp = (prefix) => mkdtempSync(join(tmpdir(), prefix));
const statePath = (dir) => join(dir, 'state.json');
const readState = (p) => JSON.parse(readFileSync(p, 'utf8'));
const callRun = (result) => {
  const calls = [];
  const fn = async (args) => { calls.push(args); return { code: 0, stdout: '', stderr: '', ok: false, ...result }; };
  fn.calls = calls;
  return fn;
};
const okCreate = (id) => ({ ok: true, code: 0, stdout: JSON.stringify({ group_chat_id: id }), stderr: '' });

test('pickWatchChatId: живой id в приоритете, иначе берём с диска, иначе null', () => {
  assert.equal(pickWatchChatId('mem', { watchChatId: 'disk' }), 'mem');
  assert.equal(pickWatchChatId(null, { watchChatId: 'disk' }), 'disk');
  assert.equal(pickWatchChatId('', { watchChatId: 'disk' }), 'disk');
  assert.equal(pickWatchChatId(null, { watchChatId: '' }), null);
  assert.equal(pickWatchChatId(null, { watchChatId: 42 }), null);
  assert.equal(pickWatchChatId(null, null), null);
});

test('ensureWatchChannel: канал уже есть — CLI не дёргаем, возвращаем id', async () => {
  const dir = tmp('ew-ensure-exist-'); const p = statePath(dir);
  const original = JSON.stringify({ seen: ['a'], paused: false, baseline: true, watchChatId: 'chat-1' });
  writeFileSync(p, original);
  const run = callRun(okCreate('chat-XXX'));
  const r = await ensureWatchChannel({ statePath: p, hostnameValue: 'HOST', run });
  assert.deepEqual(r, { created: false, id: 'chat-1' });
  assert.equal(run.calls.length, 0);
  assert.equal(readFileSync(p, 'utf8'), original);
});

test('ensureWatchChannel: канала нет — создаёт «OpenCode Watch HOST» и пишет state.json с дефолтами', async () => {
  const dir = tmp('ew-ensure-new-'); const p = statePath(dir);
  const run = callRun(okCreate('chat-9'));
  const r = await ensureWatchChannel({ statePath: p, hostnameValue: 'HOST', run });
  assert.deepEqual(r, { created: true, id: 'chat-9', name: 'OpenCode Watch HOST' });
  assert.deepEqual(run.calls[0], ['chats', 'create', 'OpenCode Watch HOST', '--type', 'channel', '-o', 'json']);
  assert.deepEqual(readState(p), { seen: [], paused: false, baseline: false, lastToastAt: 0, lastActivityAt: 0, watchChatId: 'chat-9' });
});

test('ensureWatchChannel: state.json без канала — дописываем watchChatId, остальные поля бережём', async () => {
  const dir = tmp('ew-ensure-merge-'); const p = statePath(dir);
  writeFileSync(p, JSON.stringify({ seen: ['a'], paused: true, baseline: true, lastToastAt: 5, lastActivityAt: 7, watchChatId: null }));
  const run = callRun(okCreate('chat-9'));
  const r = await ensureWatchChannel({ statePath: p, hostnameValue: 'HOST', run });
  assert.equal(r.created, true); assert.equal(r.id, 'chat-9');
  assert.deepEqual(readState(p), { seen: ['a'], paused: true, baseline: true, lastToastAt: 5, lastActivityAt: 7, watchChatId: 'chat-9' });
});

test('ensureWatchChannel: chats create упал — ошибка с причиной, state.json не создаём', async () => {
  const dir = tmp('ew-ensure-fail-'); const p = statePath(dir);
  const run = callRun({ ok: false, code: 1, stderr: 'HTTP 401 unauthorized', stdout: '' });
  const r = await ensureWatchChannel({ statePath: p, hostnameValue: 'HOST', run });
  assert.equal(r.created, false);
  assert.match(r.error, /401/);
  assert.ok(!existsSync(p));
});

test('ensureWatchChannel: в ответе нет group_chat_id — ошибка, state.json не трогаем', async () => {
  const dir = tmp('ew-ensure-garbage-'); const p = statePath(dir);
  const run = callRun({ ok: true, code: 0, stdout: '{"unexpected":1}', stderr: '' });
  const r = await ensureWatchChannel({ statePath: p, hostnameValue: 'HOST', run });
  assert.equal(r.created, false);
  assert.match(r.error, /group_chat_id/);
  assert.ok(!existsSync(p));
});

test('greetWatch: шлём в канал сообщение с SELF_PREFIX; нет канала — ошибка без обращения к CLI', async () => {
  const dir = tmp('ew-greet-'); const p = statePath(dir);
  writeFileSync(p, JSON.stringify({ seen: [], paused: false, baseline: false, watchChatId: 'chat-1' }));
  const run = callRun({ ok: true, code: 0, stdout: '', stderr: '' });
  const r = await greetWatch({ statePath: p, run });
  assert.deepEqual(r, { sent: true });
  assert.deepEqual(run.calls[0].slice(0, 3), ['send', 'message', 'chat-1']);
  assert.ok(run.calls[0][3].startsWith(SELF_PREFIX), 'префикс самофильтра: ' + run.calls[0][3]);

  const run2 = callRun({ ok: true, code: 0, stdout: '', stderr: '' });
  const r2 = await greetWatch({ statePath: join(dir, 'nope', 'state.json'), run: run2 });
  assert.equal(r2.sent, false);
  assert.ok(r2.error);
  assert.equal(run2.calls.length, 0);
});

test('greetWatch: send упал — sent:false с причиной', async () => {
  const dir = tmp('ew-greet-fail-'); const p = statePath(dir);
  writeFileSync(p, JSON.stringify({ seen: [], paused: false, baseline: false, watchChatId: 'chat-1' }));
  const run = callRun({ ok: false, code: 1, stderr: 'network', stdout: '' });
  const r = await greetWatch({ statePath: p, run });
  assert.equal(r.sent, false);
  assert.match(r.error, /send/);
});

test('install.ps1: лечит отключённый плагин, сам создаёт канал и ждёт подключения часового к каналу', () => {
  const src = rf(new URL('../../install.ps1', import.meta.url), 'utf8').replace(/^\uFEFF/, '');
  assert.match(src, /index\.ts\.disabled/, 'install чинит переименованный в .disabled файл плагина');
  assert.match(src, /ensure-watch-channel\.mjs/, 'install создаёт канал до регистрации проекта');
  assert.match(src, /greet/, 'после подключения часового — приветствие в новый канал');
  assert.match(src, /watchChatId/, 'ожидание проверяет подключение к каналу, а не только замок');
});
