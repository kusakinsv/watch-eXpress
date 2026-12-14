import test from 'node:test'; import assert from 'node:assert/strict';
import { isSelf, selectNew, parseControl, needsRefresh, SELF_PREFIX } from '../../.opencode/plugins/express-watch/core.mjs';
const msg = (id, body, extra = {}) => ({ sync_id: id, body, sender: '860bf8b7-d8a6-53a7-ae85-fec227e8f3a8', inserted_at: '2026-12-14T18:08:10Z', decrypted: true, type: 'text', ...extra });
test('isSelf только по префиксу', () => { assert.equal(isSelf(SELF_PREFIX + 'раз'), true); assert.equal(isSelf('Привет'), false); assert.equal(isSelf(null), false); });
test('selectNew режет seen, служебное, пустые, свои; невиданное возвращает (baseline — дело вызывающего)', () => {
  const msgs = [msg('a', 'команда'), msg('b', SELF_PREFIX + 'ок'), msg('c', null), msg('d', 'шифр', { decrypted: false }), msg('e', 'картинка', { type: 'file' })];
  assert.deepEqual(selectNew(msgs, []).map(m => m.sync_id), ['a']);       // baseline-режим: всё в seen, но НЕ исполняется — см. Task 3
  assert.deepEqual(selectNew(msgs, ['a']).map(m => m.sync_id), []);       // 'a' уже виден
  assert.deepEqual(selectNew(msgs, ['x']).map(m => m.sync_id), ['a']);
});
test('parseControl точные фразы, регистронезависимо, по всему тексту', () => {
  assert.equal(parseControl('сторож стоп'), 'stop'); assert.equal(parseControl(' СТОРОЖ СТАРТ '), 'start');
  assert.equal(parseControl('сторож стоп пожалуйста'), null); assert.equal(parseControl('привет'), null);
});
test('control-команды извлекаются из fresh, а не из seen (пауза обратима)', () => {
  const msgs = [msg('a', 'СТОРОЖ СТАРТ'), msg('b', 'обычная команда')];
  const fresh = selectNew(msgs, []);
  const controls = fresh.map((m) => ({ id: m.sync_id, c: parseControl(m.body) })).filter((x) => x.c !== null);
  assert.deepEqual(controls, [{ id: 'a', c: 'start' }]);                    // parseControl не 'seen'-фильтром подавляется
  fresh.forEach((m) => { assert.ok(m.sync_id !== 'a' || parseControl(m.body) === 'start'); }); // a дошёл до dispatch
});
test('needsRefresh', () => {
  assert.equal(needsRefresh(1000_000, 1_000_000 - 59 * 60_000, 60 * 60_000), true);   // до истечения < 60 мин
  assert.equal(needsRefresh(1000_000, 1_000_000 - 61 * 60_000, 60 * 60_000), false);
  assert.equal(needsRefresh(null, 0, 60 * 60_000), true);                              // нет данных — считай что пора
});
