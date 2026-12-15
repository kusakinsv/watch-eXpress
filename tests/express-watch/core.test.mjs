import test from 'node:test'; import assert from 'node:assert/strict';
import { isSelf, selectNew, unansweredAfterLastSelf, messageBody, isSelfMessage, parseControl, needsRefresh, dedupe, nextDelay, machineTag, extractQrPage, SELF_PREFIX } from '../../.opencode/plugins/express-watch/core.mjs';
const msg = (id, body, extra = {}) => ({ sync_id: id, body, sender: '860bf8b7-d8a6-53a7-ae85-fec227e8f3a8', inserted_at: '2026-12-14T18:08:10Z', decrypted: true, type: 'text', ...extra });
test('isSelf толерантно: старый и жирный префиксы, любой регистр; чужое — false', () => {
  assert.equal(isSelf('⚡ opencode: раз'), true);
  assert.equal(isSelf('⚡ **OpenCode:** раз'), true);
  assert.equal(isSelf('⚡ **opencode:** раз'), true);
  assert.equal(isSelf(SELF_PREFIX + 'раз'), true);
  assert.equal(isSelf('Привет'), false);
  assert.equal(isSelf('опенкоде:'), false);
  assert.equal(isSelf(null), false);
});
test('selectNew режет seen, служебное, пустые, свои; невиданное возвращает (baseline — дело вызывающего)', () => {
  const msgs = [msg('a', 'команда'), msg('b', SELF_PREFIX + 'ок'), msg('c', null), msg('d', 'шифр', { decrypted: false }), msg('e', 'картинка', { type: 'file' })];
  assert.deepEqual(selectNew(msgs, []).map(m => m.sync_id), ['a']);       // baseline-режим: всё в seen, но НЕ исполняется — см. Task 3
  assert.deepEqual(selectNew(msgs, ['a']).map(m => m.sync_id), []);       // 'a' уже виден
  assert.deepEqual(selectNew(msgs, ['x']).map(m => m.sync_id), ['a']);
});
test('unansweredAfterLastSelf: pending — только сообщения после последнего ответа часового, по порядку', () => {
  const msgs = [
    msg('old1', 'старая'),
    msg('self1', SELF_PREFIX + 'ответ'),
    msg('q1', 'вопрос 1'),
    msg('q2', 'вопрос 2'),
  ];
  const plan = unansweredAfterLastSelf(msgs);
  assert.deepEqual(plan.baseline, ['old1', 'self1']);
  assert.deepEqual(plan.pending.map((m) => m.sync_id), ['q1', 'q2']);
});

test('unansweredAfterLastSelf: хвост за часовым — pending пуст; пустые и свои после него пропускаются', () => {
  const msgs = [msg('q', 'вопрос'), msg('self', SELF_PREFIX + 'ответ'), msg('empty', '   '), msg('self2', '⚡ **opencode:** ещё')];
  const plan = unansweredAfterLastSelf(msgs);
  assert.deepEqual(plan.pending, []);
  assert.deepEqual(plan.baseline, ['q', 'self', 'empty', 'self2']);
});

test('unansweredAfterLastSelf: ответа часового ещё не было — все непустые чужие pending; понимает MCP-поле message', () => {
  const mcp = (id, message, extra = {}) => ({ sync_id: id, message, ...extra });
  const plan = unansweredAfterLastSelf([mcp('a', 'команда 1'), mcp('b', ''), mcp('c', 'команда 2')]);
  assert.deepEqual(plan.baseline, []);
  assert.deepEqual(plan.pending.map((m) => m.sync_id), ['a', 'c']);
  assert.equal(messageBody(mcp('a', 'x')), 'x');
  assert.equal(isSelfMessage(mcp('s', '⚡ OpenCode: раз')), true);
});

test('parseControl: только /stop и /start (trim, регистр); старое и частичное — null', () => {
  assert.equal(parseControl('/stop'), 'stop'); assert.equal(parseControl('/start'), 'start');
  assert.equal(parseControl(' /START '), 'start');
  assert.equal(parseControl('сторож стоп'), null); assert.equal(parseControl('СТОРОЖ СТАРТ'), null);
  assert.equal(parseControl('/stop пожалуйста'), null); assert.equal(parseControl('привет'), null);
});
test('control-команды извлекаются из fresh, а не из seen (пауза обратима)', () => {
  const msgs = [msg('a', '/START'), msg('b', 'обычная команда')];
  const fresh = selectNew(msgs, []);
  const controls = fresh.map((m) => ({ id: m.sync_id, c: parseControl(m.body) })).filter((x) => x.c !== null);
  assert.deepEqual(controls, [{ id: 'a', c: 'start' }]);                    // parseControl не 'seen'-фильтром подавляется
  fresh.forEach((m) => { assert.ok(m.sync_id !== 'a' || parseControl(m.body) === 'start'); }); // a дошёл до dispatch
});
test('dedupe сохраняет первое вхождение', () => {
  assert.deepEqual(dedupe(['a', 'b', 'a']), ['a', 'b']);
  assert.deepEqual(dedupe([]), []);
});
test('nextDelay: после активности — активный интервал, за окном — простой', () => {
  const o = { activeMs: 10, idleMs: 40, windowMs: 300 };
  assert.equal(nextDelay(60_000, 0, o), 40);
  assert.equal(nextDelay(60_000, 59_900, o), 10);
});
test('machineTag: короткий hostname как есть, длинный — 8 hex sha256', () => {
  assert.equal(machineTag('SKUSAKIN-PC'), 'SKUSAKIN-PC');
  assert.match(machineTag('оченьдлинноехостимякорпорации'), /^[0-9a-f]{8}$/);
});
test('extractQrPage: ловит только file-URL страницы QR, артефакты QR-арта — null', () => {
  assert.equal(
    extractQrPage('blah\n  file:///C:/Users/x/AppData/Local/Temp/express-qr-abc.html\nmore'),
    'file:///C:/Users/x/AppData/Local/Temp/express-qr-abc.html',
  );
  assert.equal(extractQrPage('⣿⣀⣿⣀ junk ⡀⡀'), null);
  assert.equal(extractQrPage(null), null);
});
test('needsRefresh', () => {
  assert.equal(needsRefresh(1000_000, 1_000_000 - 59 * 60_000, 60 * 60_000), true);   // до истечения < 60 мин
  assert.equal(needsRefresh(1000_000, 1_000_000 - 61 * 60_000, 60 * 60_000), false);
  assert.equal(needsRefresh(null, 0, 60 * 60_000), true);                              // нет данных — считай что пора
});
