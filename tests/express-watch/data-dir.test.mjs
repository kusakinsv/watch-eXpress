import test from 'node:test'; import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, existsSync, readFileSync, mkdirSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { resolveDataDir, readJsonSafe } from '../../.opencode/plugins/express-watch/cli.mjs';
import { pickRawState } from '../../.opencode/plugins/express-watch/core.mjs';

test('resolveDataDir: LOCALAPPDATA\\express-watch, переопределение EXPRESS_WATCH_DATA_DIR', () => {
  assert.equal(resolveDataDir({ LOCALAPPDATA: 'C:\\x\\Local' }), 'C:\\x\\Local\\express-watch');
  assert.equal(resolveDataDir({ LOCALAPPDATA: 'C:\\x\\Local', EXPRESS_WATCH_DATA_DIR: 'D:\\d' }), 'D:\\d');
  assert.equal(resolveDataDir({}), '');                          // нет LOCALAPPDATA — оставаемся в каталоге плагина
});

test('readJsonSafe: объект / null на битом и на отсутствующем', () => {
  const d = mkdtempSync(join(tmpdir(), 'ew-dd-'));
  writeFileSync(join(d, 'ok.json'), JSON.stringify({ seen: ['a'], watchChatId: 'c1' }));
  assert.deepEqual(readJsonSafe(join(d, 'ok.json')), { seen: ['a'], watchChatId: 'c1' });
  writeFileSync(join(d, 'bad.json'), '{не json');
  assert.equal(readJsonSafe(join(d, 'bad.json')), null);
  assert.equal(readJsonSafe(join(d, 'nope.json')), null);
});

test('pickRawState: состояние из каталога данных важнее legacy; пустое состояние данных ≠ legacy', () => {
  const legacy = { seen: ['x'], paused: true, watchChatId: 'chat-старый' };
  const fresh = { seen: [], paused: false, watchChatId: null };
  assert.equal(pickRawState(null, legacy), legacy);              // данных нет — читаем legacy (не стартуем вслепую)
  assert.equal(pickRawState(fresh, legacy), fresh);              // данные есть — legacy не трогаем
  assert.equal(pickRawState(null, null), null);
  assert.equal(pickRawState(undefined, undefined), null);
});

test('регрессия 15.12.2026: пустой каталог данных + живой legacy не должен дать пустое состояние', () => {
  const root = mkdtempSync(join(tmpdir(), 'ew-dd2-'));
  const plugin = join(root, 'plugin'); const data = join(root, 'data');
  mkdirSync(plugin, { recursive: true }); mkdirSync(data, { recursive: true });
  writeFileSync(join(plugin, 'state.json'), JSON.stringify({ seen: ['a', 'b'], paused: true, watchChatId: 'chat-1' }));
  const picked = pickRawState(readJsonSafe(join(data, 'state.json')), readJsonSafe(join(plugin, 'state.json')));
  assert.deepEqual(picked.seen, ['a', 'b']);
  assert.equal(picked.watchChatId, 'chat-1');                    // канал не создаём заново
  assert.equal(existsSync(join(plugin, 'state.json')), true);    // плагин legacy не трогает
});
