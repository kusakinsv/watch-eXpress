import test from 'node:test'; import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { runCli, tokenExpiresMs, logLine, spawnQr } from '../../.opencode/plugins/express-watch/cli.mjs';
test('tokenExpiresMs из фикстуры и null когда нет файла', () => {
  const d = mkdtempSync(join(tmpdir(), 'ew-')); const p = join(d, 'config.json');
  writeFileSync(p, JSON.stringify({ tokenExpiresAt: '2026-12-14T21:56:15.061Z' }));
  assert.equal(tokenExpiresMs(p), Date.parse('2026-12-14T21:56:15.061Z'));
  writeFileSync(p, JSON.stringify({ tokenExpiresAt: 1797285375061 }));
  assert.equal(tokenExpiresMs(p), 1797285375061);                          // боевой стор хранит epoch ms числом
  writeFileSync(p, JSON.stringify({})); assert.equal(tokenExpiresMs(p), null);
  writeFileSync(p, JSON.stringify({ tokenExpiresAt: 'не дата' })); assert.equal(tokenExpiresMs(p), null);
  assert.equal(tokenExpiresMs(join(d, 'nope.json')), null);
});
test('runCli: kill по таймауту', async () => {
  const r = await runCli(['-e', 'setTimeout(()=>{},60000)'], 300, null);
  assert.equal(r.ok, false);
});
test('spawnQr: стримит вывод в onLog и зовёт onExit по завершении', async () => {
  const entry = join(mkdtempSync(join(tmpdir(), 'ew-qr-')), 'fake-entry.mjs');
  writeFileSync(entry, "console.log('QR-PAGE file:///tmp/fake.html'); console.error('err-chunk');\n");
  const logs = [];
  const code = await new Promise((res) => spawnQr((s) => logs.push(s), res, entry));
  assert.equal(code, 0);
  assert.ok(logs.join('').includes('QR-PAGE file:///tmp/fake.html'));
  assert.ok(logs.join('').includes('err-chunk'));
});
