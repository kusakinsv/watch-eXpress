# WATCH-SESSION-CONTROL Implementation Plan

**Goal:** `/stop` в канале ставит сессию-часового на паузу (а не выключает дежурство), `/start` возобновляет; одновременно дежурит ровно один часовой на машину (общий `watch.lock`).

**Architecture:** Lock-хелперы в `scripts/watch-session.mjs` (поверх `tryClaimLock` из плагинного `cli.mjs`, файл `watch.lock` в каталоге данных, токен сессии `session:<OPENCODE_SESSION_ID>`, протухание session-замка 10 мин против 150 с у фонового). Плагин `index.ts` учитывает префикс `session:` при проверке протухания. Инструкция `/watch-express` переписывает шаг 5 (пауза/возобновление) и добавляет heartbeat/stop/blocked.

**Tech Stack:** Node 22 ESM (`.mjs`), `node:test`; TypeScript-плагин (точечная правка).

**Spec:** `docs/superpowers/specs/2026-12-15-watch-session-control-design.md`

## Global Constraints

- Тесты мейна: `node --test "tests/express-watch/*.test.mjs"` (сейчас 52/52, все зелёные).
- Все запуски node — с `$env:NODE_OPTIONS='--use-system-ca'`.
- Инструкция `/watch-express` остаётся строгой последовательностью; текст ответов в канал — только с префиксом `⚡ **OpenCode:** `.
- `state.paused` — флаг фонового плагина, его семантику не меняем.

## Review Focus

- Сессия-часовой держит замок, а LLM-круг занят долгой командой >150 с → фоновый плагин не должен отбирать замок (10 мин для `session:`-замков).
- Повторный `/watch-express` в той же сессии (замок уже её) → `watcher:true`, не `blocked`.
- `/start` без предшествующего `/stop` → отвечает «часовой активен» и продолжает (не душит команды).
- Команды, пришедшие во время паузы, гасятся (в `PROCESSED`), а не исполняются после `/start`.
- `heartbeat` при потерянном/чужом замке → `ok:false` (молча не «продлевать»).

---

### Task 1: Lock-хелперы в `scripts/watch-session.mjs`

**Files:**
- Modify: `scripts/watch-session.mjs`
- Test: `tests/express-watch/watch-session.test.mjs`

**Interfaces:**
- Produces: `SESSION_LOCK_PREFIX='session:'`, `SESSION_LOCK_STALE_MS=600_000`, `BACKGROUND_LOCK_STALE_MS=150_000`, `sessionToken(env) -> string`, `lockHolder(raw) -> {by:'session'|'background', id:string}|null`, `claimWatcherLock({lockFile, token, nowMs?, sessionStaleMs?, backgroundStaleMs?}) -> {acquired:boolean, by?, id?, ageMs?}`, `touchWatcherLock({lockFile, token}) -> boolean`, `releaseWatcherLock({lockFile, token}) -> boolean`.
- CLI: `start` (к прежнему JSON добавляет `watcher` и `blocked:{by,id,ageMs}`), `heartbeat`, `stop`, `pause`, `resume`.

- [x] **Step 1: Failing tests** — sessionToken (`session:<id>` / `session:manual`), lockHolder (session/background/пусто), claim: свободен → acquired + файл = токен; тот же токен → acquired; другая сессия свежая → `{acquired:false, by:'session', id, ageMs}`; другая сессия протухла (nowMs + 700000) → acquired; фоновый свежий → `by:'background'`; фоновый протух (nowMs + 200000) → acquired; touch продлевает mtime / чужой → false; release свой удаляет / чужой не трогает.
- [x] **Step 2: Run** `node --test "tests/express-watch/watch-session.test.mjs"` → FAIL (экспортов нет).
- [x] **Step 3: Implement** хелперы и режимы CLI.
- [x] **Step 4: Run** → PASS.

### Task 2: Инструкция `/watch-express` и README

**Files:**
- Modify: `.opencode/command/watch-express.md`, `README.md`
- Test: `tests/express-watch/watch-session.test.mjs` (строковые проверки команды)

- [x] **Step 1: Failing tests** — команда: `blocked`/«второй часовой» выход; `/stop` → «часовой на паузе» (полл продолжается, обычные команды игнорируются); `/start` → «часовой активен»; `heartbeat` каждый круг; `watch-session\.mjs stop` при выходе; стоп-слова только в сессии.
- [x] **Step 2: Run** → FAIL.
- [x] **Step 3: Rewrite** шаги 1, 5, 6 команды; README «Как пользоваться»/«Дежурство в сессии»/«Известные особенности».
- [x] **Step 4: Run** → PASS.

### Task 3: Плагин — не отбирать session-замок 150 с

**Files:**
- Modify: `.opencode/plugins/express-watch/index.ts`
- Test: `tests/express-watch/watch-session.test.mjs` (строковая проверка исходника)

- [x] **Step 1: Test** — исходник содержит `SESSION_LOCK_STALE_MS` и `startsWith("session:")` (или эквивалент) для выбора срока.
- [x] **Step 2: Implement** `lockStaleMs()` → `SESSION_LOCK_STALE_MS` для `session:`-замка, иначе `LOCK_STALE_MS`; передавать в `tryClaimLock`.
- [x] **Step 3: Run все тесты** → PASS.

### Task 4: Живая проверка и журнал

- [x] `watch-session.mjs start` (наша сессия) → `watcher:true`, `watch.lock` = `session:ses_d874…`.
- [x] `OPENCODE_SESSION_ID=other` `start` → `watcher:false, blocked:{by:'session', id:'ses_d874…'}`; замок не тронут.
- [x] `heartbeat` → `{ok:true}`, mtime обновился.
- [x] `stop` → `{released:true}`, файл удалён.
- [x] `docs/tasks/WATCH-SESSION-CONTROL/status.md`, коммит.
