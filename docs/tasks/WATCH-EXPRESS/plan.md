# WATCH-EXPRESS (сторож-плагин) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** плагин OpenCode, принимающий команды из канала eXpress «Ai-Coordinator» и исполняющий их headless-сессиями без открытой интерактивной сессии.

**Architecture:** server-плагин `.opencode/plugins/express-watch/` живёт в фоновом сервисе OpenCode; цикл 60 с поллит канал спавном CLI (`messages list -o json`), новые команды фильтрует чистым модулем `core.mjs`, исполняет `ctx.session.create`+`ctx.session.prompt`. Состояние (seen/paused) — `state.json` рядом с плагином (детерминированно, тестуемо; замена ctx.storage из spec — поведение AC6 идентично).

**Tech Stack:** Node ESM (plain .mjs для ядра, .ts только точка входа плагина), `@opencode/plugin` (Plugin.define), node:test, express-cli форк как эффект-слой.

**Spec:** `docs/tasks/WATCH-EXPRESS/spec.md` (принята 2026-12-15)

## Global Constraints

- Чат: `5a4d0ed5-28e5-52a1-a3dd-e76e343fbe9f` (константа `CHAT_ID`).
- Префикс своих сообщений: `⚡ opencode: ` — по нему фильтруются собственные/прошлые ответы (sender — тот же аккаунт, по нему фильтровать нельзя).
- Все spawn процесса node: env `NODE_OPTIONS=--use-system-ca` (наследовать `process.env`, но сервис может стартовать без него — плагин обязан выставлять сам).
- Плагин НЕ открывает WS; только REST через CLI-spawn.
- Один дочерний CLI-процесс: таймаут 30 000 мс, затем kill.
- Коммиты: `WATCH-EXPRESS | <описание>`; push запрещён.
- `opencode service restart` во время интерактивной работы рвёт текущую сессию — перезапуск сервиса выполняет только пользователь по явной договорённости.

## Review Focus

- Сообщения `decrypted:false` / пустой `body` / типа не `text` — не должны исполняться (Task 1 pin).
- Рестарт сервиса между «получили команду» и «исполнили»: seen пишется ДО запуска сессии → команда может потеряться один раз, но не исполниться дважды — это ожидаемое поведение, дублей тесты не допускают (Task 3 step: порядок «сохрани state → потом prompt»).
- Headless-сессия, вставшая на permission-запросе, не вешает сторож: очередь освобождается таймаутом 15 мин (Task 3 pin: константа `EXEC_TIMEOUT_MS`).
- Зависший CLI (сеть): `runCli` убивает по таймауту, цикл жив (Task 2 pin).
- Точная control-фраза в чужом/своём сообщении: `СТОРОЖ СТОП` от самого себя (эхо собственного ответа) не переключает флаг повторно (Task 1 pin: фильтр isSelf до parseControl в selectNew-пайплайне).

---

### Task 1: Ядро фильтрации `core.mjs` (чистые функции)

**Files:**
- Create: `.opencode/plugins/express-watch/core.mjs`
- Test: `tests/express-watch/core.test.mjs` (node --test)

**Interfaces:**
- Produces: `SELF_PREFIX: string`; `isSelf(body: string|null): boolean`;
  `selectNew(messages: Msg[], seen: string[]): Msg[]` (Msg = элемент JSON из CLI:
  `{sync_id, body, sender, inserted_at, decrypted, type}`);
  `parseControl(text: string): 'stop'|'start'|null`;
  `needsRefresh(expiresAtMs: number|null, nowMs: number, marginMs: number): boolean`.

- [ ] **Step 1: написан падающий тест** `tests/express-watch/core.test.mjs` — кейсы (данные — реальная форма CLI):

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { isSelf, selectNew, parseControl, needsRefresh, SELF_PREFIX } from '../../.opencode/plugins/express-watch/core.mjs';
const msg = (id, body, extra = {}) => ({ sync_id: id, body, sender: '860bf8b7-d8a6-53a7-ae85-fec227e8f3a8', inserted_at: '2026-12-14T18:08:10Z', decrypted: true, type: 'text', ...extra });
test('isSelf только по префиксу', () => { assert.equal(isSelf(SELF_PREFIX + 'раз'), true); assert.equal(isSelf('Привет'), false); assert.equal(isSelf(null), false); });
test('selectNew режет seen, служебное, пустые; первый прогон пуст', () => {
  const msgs = [msg('a', 'команда'), msg('b', SELF_PREFIX + 'ок'), msg('c', null), msg('d', 'шифр', { decrypted: false }), msg('e', 'картинка', { type: 'file' })];
  assert.deepEqual(selectNew(msgs, []).map(m => m.sync_id), ['a']);       // baseline-режим: всё в seen, но НЕ исполняется — см. Task 3
  assert.deepEqual(selectNew(msgs, ['a']).map(m => m.sync_id), []);       // 'a' уже виден
  assert.deepEqual(selectNew(msgs, ['x']).map(m => m.sync_id), ['a']);
});
test('parseControl точные фразы, регистронезависимо, по всему тексту', () => {
  assert.equal(parseControl('сторож стоп'), 'stop'); assert.equal(parseControl(' СТОРОЖ СТАРТ '), 'start');
  assert.equal(parseControl('сторож стоп пожалуйста'), null); assert.equal(parseControl('привет'), null);
});
test('needsRefresh', () => {
  assert.equal(needsRefresh(1000_000, 1_000_000 - 59 * 60_000, 60 * 60_000), true);   // до истечения < 60 мин
  assert.equal(needsRefresh(1000_000, 1_000_000 - 61 * 60_000, 60 * 60_000), false);
  assert.equal(needsRefresh(null, 0, 60 * 60_000), true);                              // нет данных — считай что пора
});
```

Примечание: первый кейс `selectNew` фиксирует, что «ещё не виден» ≠ «к исполнению» при пустом baseline — разделение делает Task 3 (`selectNew` возвращает сообщения, пригодные к записи baseline ИЛИ исполнению; флаг baseline там). Если реализация кажется двусмысленной — см. Step 3: `selectNew` НЕ различает baseline, это делает вызывающий; тест это и фиксирует.

- [ ] **Step 2:** `node --test tests/express-watch/` → FAIL (модуль не найден).
- [ ] **Step 3: реализация `core.mjs`** — экспорты из Interfaces, без зависимостей. `SELF_PREFIX = '⚡ opencode: '`. `selectNew`: `type==='text' && decrypted && body` непустая после trim, sync_id ∉ seen. `parseControl`: trim, lowercase, сравнение с `'сторож стоп'`/`'сторож старт'`. `needsRefresh`: `expiresAtMs == null || expiresAtMs - nowMs < marginMs`.
- [ ] **Step 4:** `node --test tests/express-watch/` → PASS (4 теста).
- [ ] **Step 5:** `git add .opencode/plugins/express-watch/core.mjs tests/express-watch; git commit -m "WATCH-EXPRESS | ядро фильтрации команд сторожа"`

### Task 2: Эффекты `cli.mjs` (spawn CLI, состояние стора, toast)

**Files:**
- Create: `.opencode/plugins/express-watch/cli.mjs`
- Test: `tests/express-watch/cli.test.mjs`

**Interfaces:**
- Consumes: пути констант проекта. Produces:
  `runCli(args: string[], timeoutMs = 30_000): Promise<{ ok: boolean; stdout: string; code: number }>`
  (spawn `process.execPath` + `dist/index.js` форка, cwd каталога форка, env `NODE_OPTIONS='--use-system-ca'` принудительно, kill по таймауту → `ok:false`);
  `tokenExpiresMs(storePath?: string): number|null` (читает `tokenExpiresAt` из config.json, путь по умолчанию `%APPDATA%\express-cli-nodejs\Config\config.json`, absence/null → null);
  `toast(title: string, text: string): void` (spawn powershell NotifyIcon, ошибки глотает);
  `logLine(file: string, line: string): void` (append, ISO-префикс).

- [ ] **Step 1: падающий тест** `tests/express-watch/cli.test.mjs`:

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { runCli, tokenExpiresMs, logLine } from '../../.opencode/plugins/express-watch/cli.mjs';
test('tokenExpiresMs из фикстуры и null когда нет файла', () => {
  const d = mkdtempSync(join(tmpdir(), 'ew-')); const p = join(d, 'config.json');
  writeFileSync(p, JSON.stringify({ tokenExpiresAt: '2026-12-14T21:56:15.061Z' }));
  assert.equal(tokenExpiresMs(p), Date.parse('2026-12-14T21:56:15.061Z'));
  writeFileSync(p, JSON.stringify({})); assert.equal(tokenExpiresMs(p), null);
  assert.equal(tokenExpiresMs(join(d, 'nope.json')), null);
});
test('runCli: kill по таймауту', async () => {
  const r = await runCli(['-e', 'setTimeout(()=>{},60000)'], 300);
  assert.equal(r.ok, false);
});
```

Примечание: `runCli` в этом тесте спавнит `process.execPath`, а не CLI-путь, если первый аргумент начинается с `-e` — это allowed: реализация `runCli` = spawn(`process.execPath`, [CLI_ENTRY, ...args]), но для теста разрешён прямой режим; самый простой честный путь — `runCli(args, timeoutMs, entry = CLI_ENTRY)` с третьим параметром. Зафиксируй подпись именно так.

- [ ] **Step 2:** `node --test tests/express-watch/cli.test.mjs` → FAIL.
- [ ] **Step 3: реализация `cli.mjs`.** `CLI_ENTRY = <абс. путь>/tools/express-cli/dist/index.js` — вычисляется от `import.meta.url` (два уровня вверх от `.opencode/plugins/express-watch/`). `runCli`: `spawn(process.execPath, [entry, ...args], { env: { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : '') + '--use-system-ca' } })`, сбор stdout, `setTimeout(kill)`, resolve `{ok: code===0, stdout, code}`. Никаких бросков наружу.
- [ ] **Step 4:** тесты PASS (весь каталог).
- [ ] **Step 5:** коммит `WATCH-EXPRESS | эффект-слой сторожа: spawn CLI, чтение токена, toast, лог`

### Task 3: Точка входа плагина `index.ts` (цикл, очередь, состояния)

**Files:**
- Create: `.opencode/plugins/express-watch/package.json` (`{ "name": "express-watch", "type": "module", "exports": { ".": "./index.ts" } }`)
- Create: `.opencode/plugins/express-watch/index.ts`
- Ignore: `.opencode/plugins/express-watch/state.json`, `watch.log` (дописать в корневой `.gitignore`)

**Interfaces:**
- Consumes: Task 1 `selectNew/parseControl/needsRefresh/isSelf`, Task 2 `runCli/tokenExpiresMs/toast/logLine`.
- Produces: плагин `id: "express-watch"`; state-файл `{ seen: string[], paused: boolean, baseline: boolean }`; константы `CHAT_ID`, `POLL_MS=60_000`, `EXEC_TIMEOUT_MS=900_000`, `REFRESH_MARGIN_MS=3_600_000`.

- [ ] **Step 1: скелет плагина** — `import { Plugin } from "@opencode/plugin"` (если импорт не резолвится сервером — `npm i @opencode/plugin` внутри каталога плагина и повтор; это spike S4), `setup(ctx)` пишет `logLine(...'loaded v' + ctx.app.version)` и стартует `setInterval(tick, POLL_MS)`; cleanup по возврату из setup снимает интервал. Проверка: файл сохранён → через ≤30 с (watch-автозагрузка) в `watch.log` строка `loaded`. Если не появилось — попросить пользователя `opencode service restart` (НЕ делать самому — оборвёт текущую сессию).
- [ ] **Step 2: tick-каркас**: try/catch вокруг всего; `state = readState()`; если `!state.baseline` — poll, записать ВСЕ sync_id в seen, `baseline=true`, выйти. Если `paused` — только auth-шаг (c), выйти.
- [ ] **Step 3: auth-страховка + poll**: `needsRefresh(tokenExpiresMs(), Date.now(), REFRESH_MARGIN_MS)` → `runCli(['auth','refresh'])`; `runCli(['messages','list',CHAT_ID,'-n','50','-o','json'])`; `ok:false` или stdout не парсится → счётчик `failN`, при первом провале после серии успех-репорт в лог; при тексте 401/unauthorized в stdout → `offline` (toast не чаще раза в час, флаг `lastToastAt` в state), следующий online-успех → `⚡ opencode: сторож вернулся` через send.
- [ ] **Step 4: dispatch**: `fresh = selectNew(msgs, state.seen)`; `state.seen = [...state.seen, ...msgs.map(m=>m.sync_id)].slice(-500)`; **сохранить state ДО исполнения** (Review Focus п.2). Для каждого fresh: `isSelf` → skip; `parseControl` → flip `paused` + send-ответ `⚡ opencode: сторож на паузе`/`⚡ opencode: сторож активен`; иначе в закрытую очередь (active 1 + backlog 5, переполнение → send `⚡ opencode: занят, подожди`).
- [ ] **Step 5: исполнение**: очередь → `const s = await ctx.session.create({ location: { directory: <корень проекта от ctx.location/directory> } })`; `await Promise.race([ctx.session.prompt({ sessionID: s.id, text: EXEC_PROMPT(body) }), timeout(EXEC_TIMEOUT_MS)])` — при гонке с таймаутом `logLine` «exec timeout, releasing queue». `EXEC_PROMPT` — константа-шаблон: правила из `.opencode/command/express-watch.md` без цикла слежения (один абзац: выполнить команду, один ответ send_message с префиксом, канал не поллить, деструктивное — только уточнив в канале) + текст команды.
  Проверка таймаут-пути: временно `EXEC_TIMEOUT_MS=1000`, команда в канал с телефона → лог «exec timeout», очередь освобождена; вернуть 900_000.
- [ ] **Step 6: сквозной smoke**: сообщение в канал «эхо: скажи Привет» → в канале `⚡ opencode: Привет` (пользователь подтверждает визуально или через MCP messages_list). Сброс `state.json`/`watch.log` не коммитить.
- [ ] **Step 7:** коммит `WATCH-EXPRESS | плагин-сторож: цикл 60с, очередь, пауза из канала, OFFLINE-режим`

### Task 4: Сухой smoke + документация

**Files:**
- Create: `scripts/watch-smoke.mjs`
- Modify: `README.md` (раздел «Фаза 2 — сторож» после «Как пользоваться»), `.opencode/command/express-watch.md` (строка про плагин: интерактивный цикл теперь опция, дефолт — сторож)

**Interfaces:**
- Consumes: `core.mjs`, `cli.mjs` по путям.

- [ ] **Step 1: `scripts/watch-smoke.mjs`**: один цикл `runCli(['messages','list',...])` → `selectNew(msgs, ['<все sync_id которые вернул CLI>'])` → печатает `OK: poll=<n>, new=0, filter ok`; nonzero exit при падении. Назначение — регрессия формы JSON при апдейтах форка. Запуск: `node scripts/watch-smoke.mjs` → `OK`.
- [ ] **Step 2: README**: как включить/выключить сторожа из канала, где логи/state, поведение после ребута (см. Task 5), что интерактивный `/express-watch` больше не нужен для дежурства.
- [ ] **Step 3:** `node scripts/verify-no-secrets.mjs` → clean; коммит `WATCH-EXPRESS | сухой smoke-прогон и документация фазы 2`

### Task 5: Приёмка AC + spike S1 (с участием пользователя)

**Files:**
- Modify: `docs/tasks/WATCH-EXPRESS/status.md` (итоги AC, вердикт S1)

- [ ] **Step 1 (AC7)**: с телефона `СТОРОЖ СТОП` → ответ «на паузе»; команда «сколько новых задач» → молчание ≥3 цикла; `СТОРОЖ СТАРТ` → команда исполняется.
- [ ] **Step 2 (AC6)**: `opencode service restart` (пользователь) сразу после исполненной команды → дубля ответа нет.
- [ ] **Step 3 (AC1/S1)**: пользователь закрывает ВСЕ терминалы OpenCode; через ~15 мин с телефона «эхо: пора» → ответ есть. Сервис умер — план Б: Scheduled Task на логин `opencode service start`, зафиксировать в status.md как accepted deviation.
- [ ] **Step 4 (AC5, наблюдательно)**: при первом естественном случае 401 проверить toast и «сторож вернулся» после QR; допустимо закрыть code-review ветки.
- [ ] **Step 5:** итоги в status.md; финальный ревью всей фазы; коммит.
