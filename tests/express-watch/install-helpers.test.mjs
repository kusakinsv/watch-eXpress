import test from 'node:test'; import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { patchMcpPath } from '../../scripts/set-mcp-path.mjs';
import { mergeStates, moveRuntime } from '../../scripts/move-watch-state.mjs';

test('patchMcpPath: меняет чужой абсолютный путь на путь клона, верный не трогает', () => {
  const src = '{\n  "mcp": { "express": { "command": ["node", "C:\\\\other\\\\repo\\\\tools\\\\express-cli\\\\dist\\\\index.js", "mcp"] } }\n}\n';
  const r = patchMcpPath(src, 'C:\\Мои проекты\\eXpressBot');
  assert.equal(r.found, true); assert.equal(r.changed, true);
  assert.ok(r.text.includes('C:\\\\Мои проекты\\\\eXpressBot\\\\tools\\\\express-cli\\\\dist\\\\index.js'), r.text);
  const again = patchMcpPath(r.text, 'C:\\Мои проекты\\eXpressBot');
  assert.equal(again.changed, false);                                    // повторный запуск — без записи
  assert.equal(patchMcpPath('{"mcp":{}}', 'C:\\x').found, false);        // секции нет — сигналит, а не молчит
});

test('mergeStates: нет данных — берём legacy; есть оба — объединяем seen, chat из данных, paused = ИЛИ', () => {
  const legacy = { seen: ['a', 'b'], paused: true, baseline: true, lastToastAt: 5, lastActivityAt: 7, watchChatId: 'chat-legacy' };
  assert.deepEqual(mergeStates(null, legacy).state, legacy);
  const data = { seen: ['b', 'c'], paused: false, baseline: true, lastToastAt: 9, lastActivityAt: 3, watchChatId: 'chat-data' };
  const m = mergeStates(data, legacy).state;
  assert.deepEqual(m.seen, ['b', 'c', 'a']);
  assert.equal(m.watchChatId, 'chat-data');
  assert.equal(m.paused, true);
  assert.equal(m.lastToastAt, 9); assert.equal(m.lastActivityAt, 7);
  assert.equal(mergeStates(data, null).changed, false);
});

test('moveRuntime: переносит пустой каталог данных, при конфликте объединяет и оставляет .legacy', () => {
  const root = mkdtempSync(join(tmpdir(), 'ew-mv-'));
  const plugin = join(root, 'plugin'); const data = join(root, 'data');
  mkdirSync(plugin, { recursive: true });
  writeFileSync(join(plugin, 'state.json'), JSON.stringify({ seen: ['a'], paused: true, baseline: true, watchChatId: 'chat-1' }));
  writeFileSync(join(plugin, 'watch.log'), 'старая строка\n');
  let r = moveRuntime({ pluginDir: plugin, dataDir: data });
  assert.deepEqual(r.moved.sort(), ['state.json', 'watch.log']);
  assert.equal(JSON.parse(readFileSync(join(data, 'state.json'), 'utf8')).watchChatId, 'chat-1');
  assert.ok(readFileSync(join(data, 'watch.log'), 'utf8').includes('старая строка'));

  writeFileSync(join(data, 'state.json'), JSON.stringify({ seen: ['z'], paused: false, baseline: true, watchChatId: 'chat-new' }));
  writeFileSync(join(plugin, 'state.json'), JSON.stringify({ seen: ['a'], paused: true, baseline: true, watchChatId: 'chat-1' }));
  writeFileSync(join(plugin, 'watch.lock'), 'token');
  r = moveRuntime({ pluginDir: plugin, dataDir: data });
  assert.deepEqual(r.merged, ['state.json']);
  const st = JSON.parse(readFileSync(join(data, 'state.json'), 'utf8'));
  assert.equal(st.watchChatId, 'chat-new'); assert.equal(st.paused, true); assert.ok(st.seen.includes('a') && st.seen.includes('z'));
  assert.ok(existsSync(join(plugin, 'state.json.legacy')));               // ничего не удаляется
  assert.ok(!existsSync(join(plugin, 'watch.lock')));
  assert.ok(existsSync(join(data, 'watch.lock')));
});
