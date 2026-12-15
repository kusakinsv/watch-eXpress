import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 15.12.2026: у spawn() default windowsHide=false (доки Node 26). Когда плагин живёт в
// хосте без консоли (OpenCode-сервис/десктоп), каждый запуск CLI поднимал окно cmd с node.
test('cli.mjs: каждый spawn тушит консольное окно (windowsHide: true)', () => {
  const src = readFileSync(fileURLToPath(new URL('../../.opencode/plugins/express-watch/cli.mjs', import.meta.url)), 'utf8');
  const calls = [...src.matchAll(/\bspawn\(/g)];
  assert.ok(calls.length >= 3, 'ожидаем spawn в runCli, toast, spawnQr');
  for (const m of calls) {
    const window = src.slice(m.index, m.index + 600);
    assert.match(window, /windowsHide:\s*true/, 'spawn без windowsHide создаёт окно cmd: ' + window.slice(0, 80).replace(/\s+/g, ' '));
  }
});
