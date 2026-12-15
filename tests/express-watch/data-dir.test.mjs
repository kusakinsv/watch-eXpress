import test from 'node:test'; import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, existsSync, readFileSync, mkdirSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { resolveDataDir, migrateLegacyFiles } from '../../.opencode/plugins/express-watch/cli.mjs';

test('resolveDataDir: LOCALAPPDATA\\express-watch, переопределение EXPRESS_WATCH_DATA_DIR', () => {
  assert.equal(resolveDataDir({ LOCALAPPDATA: 'C:\\x\\Local' }), 'C:\\x\\Local\\express-watch');
  assert.equal(resolveDataDir({ LOCALAPPDATA: 'C:\\x\\Local', EXPRESS_WATCH_DATA_DIR: 'D:\\d' }), 'D:\\d');
  assert.equal(resolveDataDir({}), '');                          // нет LOCALAPPDATA — оставаемся в каталоге плагина
});

test('migrateLegacyFiles: переносит state/log/lock, существующие не трогает', () => {
  const root = mkdtempSync(join(tmpdir(), 'ew-dd-'));
  const plugin = join(root, 'plugin'); const data = join(root, 'data');
  mkdirSync(plugin);
  for (const f of ['state.json', 'watch.log', 'watch.lock']) writeFileSync(join(plugin, f), 'старый:' + f);
  assert.deepEqual(migrateLegacyFiles(plugin, data).sort(), ['state.json', 'watch.lock', 'watch.log']);
  assert.equal(readFileSync(join(data, 'state.json'), 'utf8'), 'старый:state.json');
  assert.equal(existsSync(join(plugin, 'state.json')), false);
  writeFileSync(join(data, 'state.json'), 'новый'); writeFileSync(join(plugin, 'state.json'), 'старый');
  assert.deepEqual(migrateLegacyFiles(plugin, data), []);        // второй запуск — ничего не переносим
  assert.equal(readFileSync(join(data, 'state.json'), 'utf8'), 'новый');
  assert.equal(readFileSync(join(plugin, 'state.json'), 'utf8'), 'старый');
});
