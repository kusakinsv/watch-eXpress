import test from 'node:test'; import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, utimesSync, rmSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { runCli, tokenExpiresMs, logLine, spawnQr, tryClaimLock, reloadState } from '../../.opencode/plugins/express-watch/cli.mjs';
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
test('tryClaimLock: свежий лок не перехватить; протухший — ровно один победитель', () => {
  const p = join(mkdtempSync(join(tmpdir(), 'ew-lock-')), 'watch.lock');
  const now = Date.now();
  const setMtime = (t) => utimesSync(p, new Date(t), new Date(t));
  assert.equal(tryClaimLock(p, 'A', now, 150_000), true);    // файла нет — взят
  assert.equal(tryClaimLock(p, 'B', now + 1_000, 150_000), false); // жив, не протух
  setMtime(0);                                               // искусственно протух
  assert.equal(tryClaimLock(p, 'B', now + 200_000, 150_000), true);  // B перехватил
  setMtime(now + 200_000);                                   // «heartbeat» B в тех же часах
  assert.equal(tryClaimLock(p, 'A', now + 200_100, 150_000), false); // свежий — не взять
  assert.equal(tryClaimLock(p, 'A', now + 400_000, 150_000), true);  // B замолчал — A взял
  assert.equal(readFileSync(p, 'utf8'), 'A');
});
test('reloadState: живой файл перечитывается, битый/отсутствующий сохраняет текущий', () => {
  const d = mkdtempSync(join(tmpdir(), 'ew-st-'));
  const p = join(d, 'state.json');
  const st = { seen: ['x'], paused: true, baseline: true, lastToastAt: 5, lastActivityAt: 7, watchChatId: 'old' };
  writeFileSync(p, JSON.stringify({ seen: ['a', 'b'], paused: false, baseline: true, watchChatId: 'new' }));
  assert.equal(reloadState(st, p), true);
  assert.deepEqual(st.seen, ['a', 'b']);
  assert.equal(st.paused, false);
  assert.equal(st.watchChatId, 'new');
  assert.equal(st.lastToastAt, 5);                                                 // не троган (нет в файле)
  rmSync(p);
  assert.equal(reloadState(st, p), false);
  assert.deepEqual(st.seen, ['a', 'b']);                                           // сохранён
});
