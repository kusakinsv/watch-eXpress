import test from 'node:test'; import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { patchMcpPath } from '../../scripts/set-mcp-path.mjs';
import { mergeStates, moveRuntime } from '../../scripts/move-watch-state.mjs';
import { pauseWatch } from '../../scripts/pause-watch.mjs';
import { readJsonSafe } from '../../.opencode/plugins/express-watch/cli.mjs';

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

test('readJsonSafe: файл с BOM (сохранён Notepad/PowerShell) читается', () => {
  const d = mkdtempSync(join(tmpdir(), 'ew-bom-')); const p = join(d, 'state.json');
  writeFileSync(p, '\uFEFF' + JSON.stringify({ seen: ['a'], watchChatId: 'chat-1' }));
  assert.deepEqual(readJsonSafe(p), { seen: ['a'], watchChatId: 'chat-1' });
  const sp = join(d, 'sub-state.json');
  writeFileSync(sp, '\uFEFF' + JSON.stringify({ seen: ['a'], paused: false, watchChatId: 'chat-1' }));
  assert.deepEqual(pauseWatch(sp), { wasPaused: false, created: false });   // BOM не должен «обнулять» состояние
  assert.equal(JSON.parse(readFileSync(sp, 'utf8').replace(/^\uFEFF/, '')).seen.length, 1);
});

test('pauseWatch: ставит paused=true, сохраняет seen/канал, создаёт файл если не было', () => {
  const d = mkdtempSync(join(tmpdir(), 'ew-pause-'));
  const p = join(d, 'state.json');
  writeFileSync(p, JSON.stringify({ seen: ['a'], paused: false, watchChatId: 'chat-1' }));
  assert.deepEqual(pauseWatch(p), { wasPaused: false, created: false });
  const s = JSON.parse(readFileSync(p, 'utf8'));
  assert.equal(s.paused, true); assert.deepEqual(s.seen, ['a']); assert.equal(s.watchChatId, 'chat-1');
  assert.deepEqual(pauseWatch(p), { wasPaused: true, created: false });
  const p2 = join(d, 'new', 'state.json');
  assert.deepEqual(pauseWatch(p2), { wasPaused: false, created: true });
  assert.equal(JSON.parse(readFileSync(p2, 'utf8')).paused, true);
});

test('set-mcp-path CLI: повторная смена пути не перетирает оригинал в .bak', () => {
  const cli = fileURLToPath(new URL('../../scripts/set-mcp-path.mjs', import.meta.url));
  const root = mkdtempSync(join(tmpdir(), 'ew-mcppath-'));
  const file = join(root, 'opencode.json');
  const original = '{\n  "mcp": { "express": { "command": ["node", "C:\\\\orig\\\\tools\\\\express-cli\\\\dist\\\\index.js", "mcp"] } }\n}\n';
  writeFileSync(file, original);
  const r1 = spawnSync(process.execPath, [cli, root], { encoding: 'utf8' });
  assert.equal(r1.status, 0, r1.stderr);
  assert.ok(readFileSync(file, 'utf8').includes('tools'), 'путь клона записан');
  assert.equal(readFileSync(file + '.bak', 'utf8'), original, '.bak = оригинал');
  writeFileSync(file, original.replace('C:\\\\orig', 'C:\\\\second'));   // имитация промежуточного состояния
  const r2 = spawnSync(process.execPath, [cli, root], { encoding: 'utf8' });
  assert.equal(r2.status, 0, r2.stderr);
  assert.ok(readFileSync(file, 'utf8').includes('tools'));
  assert.equal(readFileSync(file + '.bak', 'utf8'), original, '.bak всё ещё оригинал, а не промежуточный');
});

test('install.ps1: проверка сессии не путает «Not authenticated» с авторизованным (регистр/начало строки)', () => {
  const src = readFileSync(fileURLToPath(new URL('../../install.ps1', import.meta.url)), 'utf8').replace(/^\uFEFF/, '');
  assert.doesNotMatch(src, /-match\s+'Authenticated'/, 'осталась регистронезависимая проверка — ловит «Not authenticated»');
  assert.equal((src.match(/-cmatch '\(\?m\)\^Authenticated'/g) || []).length, 2, 'обе проверки — чувствительные и с начала строки');
  const yes = 'Authenticated. Token expires in 8 h.'; const no = 'Not authenticated. Use `express auth import <token>` to login.';
  assert.equal(/^Authenticated/m.test(yes), true); assert.equal(/^Authenticated/m.test(no), false);
});
