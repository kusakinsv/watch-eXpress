# WATCH-EXPRESS-ADDONS — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development или superpowers:executing-plans для исполнения по шагам. Шаги — чекбоксы (`- [ ]`).

**Goal:** 4 дополнения к сторожу: control-фразы `/stop`/`/start`, жирный префикс `⚡ OpenCode:`, QR-страница с кликабельной ссылкой при отсутствии сессии, авто-канал `OpenCode Watch <машина>` + адаптивный polling 10/40 с.

**Architecture:** малое изменение поверх готового плагина `.opencode/plugins/express-watch/` (ядро `core.mjs` — чистые функции, эффект-слой `cli.mjs`, оркестратор `index.ts`) и форка `tools/express-cli` (свой git!). Новые чистые функции — в `core.mjs` с тестами `node --test`; эффекты (создание канала, QR-спавн) — в `cli.mjs`; `index.ts` — только проводка.

**Tech Stack:** Node (ESM, node:test, tsx для тестов форка), commander, WebSocket (Phoenix), TypeScript (плагин/форк).

**Spec:** `docs/tasks/WATCH-EXPRESS-ADDONS/spec.md` (принята 15.12) — аргументация оттуда.

## Global Constraints

- Все запуски node, трогающие eXpress: `NODE_OPTIONS=--use-system-ca`.
- Форк `tools/express-cli` — **отдельный git**: коммиты внутри `tools/express-cli`; после правок `npm run build` (tsup). Тесты форка — `npx tsx --test src/<файл>.test.ts` (НЕ `npm test` — он спотыкается об энтриpoint).
- Тесты основного репо: `node --test tests/express-watch/`.
- Коммиты основного репо: `WATCH-EXPRESS-ADDONS | <описание>`; ветка `feat/watch-express`.
- Markdown в исходящих канала: только `**жирный**`, `_курсив_`, fenced-блоки ``` (проверено живьём); inline-бэктики и отступ-код НЕ использовать.
- Секреты (QR payload, токены) — не в канал и не в watch.log сверх пути к HTML-файлу.
- В цикле сторожа — только REST/CLI; одноразовые WS (chat_new) — только вне циклов (создание канала один раз).
- Выходные тексты сторожа — только с `SELF_PREFIX` (см. Task 3).

## Review Focus

- Control-варианты: `« /STOP »` узнаётся, `«/stop пожалуйста»` — НЕ control, а команда (ожидание: исполнится).
- Старые собственные сообщения `⚡ opencode: …` и новые `⚡ **OpenCode:** …` — оба isSelf; после смены префикса самопоедания нет.
- Переезд канала: до создания канала команды шли в Ai-Coordinator; после — новый канал единственный потребитель, старый канал молчит даже на `/stop`.
- QR не спавнится каждые 10–40 с: не более одного живого процесса, повтор не чаще 2 мин.
- Создание канала — ровно один раз при двух контекстах плагина в сервисе (внутри tick-а под локом).
- Смена интервала 10↔40 с не заводит второй таймер: одна цепочка setTimeout на контекст.

---

### Task 1: Форк — создание канала (`chats create`)

**Files:**
- Modify: `tools/express-cli/src/api/websocket.ts` (рядом с `createPersonalChatViaWebSocket:120`)
- Modify: `tools/express-cli/src/cli/chats.ts` (новая subкоманда после `list`)
- Test: `tools/express-cli/src/api/chat-new.test.ts` (создать)

**Interfaces:**
- Produces: CLI `chats create <name> [--type channel] [-o json]` → stdout JSON `{group_chat_id, name, chat_type}`. Из websocket.ts: `buildChatNewPayload(chatType: "chat"|"group_chat"|"channel", name: string, members: string[]): {chat_type; members; name; description: ""; threads_enabled: false}` и `createChatViaWebSocket(p: {host; ctsToken; encryptionKeyId; myHuid; chatType; name; members: string[]; timeoutMs?; webOrigin?}): Promise<string>` (возвращает group_chat_id). `createPersonalChatViaWebSocket` остаётся с прежней сигнатурой и делегирует.

- [ ] **Step 1: падающий тест** `chat-new.test.ts`: `buildChatNewPayload("channel","OpenCode Watch X",["h1"])` → `{chat_type:"channel", members:["h1"], name:"OpenCode Watch X", description:"", threads_enabled:false}`.
- [ ] **Step 2:** `npx tsx --test src/api/chat-new.test.ts` → FAIL (нет экспорта).
- [ ] **Step 3:** вынести `buildChatNewPayload` в websocket.ts (тело `chat_new` из `createPersonalChatViaWebSocket`), обобщить сокет-функцию в `createChatViaWebSocket` (event-обёртка та же, payload — из buildChatNewPayload, members из params), `createPersonalChatViaWebSocket` → тонкий делегат (members `[targetHuid, myHuid]`, name "personal chat").
- [ ] **Step 4:** `npx tsx --test src/api/chat-new.test.ts` → PASS; прогнать соседние тесты (`chat-changes`, `history`).
- [ ] **Step 5:** subкоманда `chats create <name>`: opts `--type` (default `channel`), `-o` (default json); внутри — как `ChatsApi.createDm`: loadConfig/getAuthToken/loadApigwKeys/myHuid через UserApi + `createChatViaWebSocket`; печать `{group_chat_id, name, chat_type}`.
- [ ] **Step 6:** `npm run build`; живьём: `node dist/index.js chats create "OpenCode Watch probe" -o json` → json с group_chat_id; `chats find "OpenCode Watch probe"` находит. (Канал-пробу скрываем/забываем в Task 6.)
- [ ] **Step 7:** коммит в форке: `chats create: WS chat_new channel/group`. Обновить `tools/express-cli/AGENTS.md`: строка в раздел «Чаты».

### Task 2: Форк — QR-страница с кликабельной ссылкой

**Files:**
- Modify: `tools/express-cli/src/auth/qr-browser.ts`
- Test: `tools/express-cli/src/auth/qr-browser.test.ts` (создать)

**Interfaces:**
- Produces: `qrPageHtml(registrationId: string, pngDataUrl: string, fileUrl: string): string` — страница содержит `<img src=pngDataUrl>` и `<a href="${fileUrl}">открыть эту страницу</a>` + `registrationId` моноширинно. Поведение `openQrInBrowser` не меняется (тот же файл `express-qr-<id>.html`, 0600), но html строится после вычисления fileUrl.

- [ ] **Step 1: падающий тест**: `qrPageHtml("rid-1","data:image/png;base64,AAA","file:///tmp/express-qr-rid-1.html")` содержит `href="file:///tmp/express-qr-rid-1.html"` и `rid-1`, НЕ содержит строку-секрет (тестовый payload не передаётся в html).
- [ ] **Step 2:** `npx tsx --test src/auth/qr-browser.test.ts` → FAIL.
- [ ] **Step 3:** рефакторинг: filePath/fileUrl считать до html; экспорт `qrPageHtml`; в страницу добавить `<p><a href="${fileUrl}">…</a></p>`. Секретный payload в html НЕ печатать.
- [ ] **Step 4:** тест → PASS. Живьём: `node -e "import('.../dist-проверка')"` не нужен — проверка в Task 5 AC-C.
- [ ] **Step 5:** `npm run build`; коммит в форке: `qr page: clickable file link`.

### Task 2.5: Форк — жёсткий fence-балансер на пути отправки

**Files:**
- Modify: `tools/express-cli/src/api/messaging-ws.ts` (`buildTextPayload`)
- Test: `tools/express-cli/src/api/fence-balance.test.ts` (создать)

**Interfaces:**
- Produces: `balanceFences(text: string): string` — если число вхождений ` ``` ` нечётное, дописать `"\n```"`; иначе без изменений. Вызывается из `buildTextPayload` над body (единственный chokepoint текста сообщения для CLI и MCP).

- [ ] **Step 1: падающий тест**: `balanceFences("а ``` б") === "а ``` б\n```"`; `balanceFences("``` a ``` b")` без изменений; `balanceFences("")` без изменений; `buildTextPayload` со сломанным body содержит в `payload.body` закрытый блок (тест через экспорт buildTextPayload, без сети).
- [ ] **Step 2:** `npx tsx --test src/api/fence-balance.test.ts` → FAIL.
- [ ] **Step 3:** реализовать `balanceFences` (split("```").length - 1), применить в `buildTextPayload`.
- [ ] **Step 4:** тест → PASS; соседние тесты messaging не сломаны.
- [ ] **Step 5:** `npm run build`; коммит в форке: `balance fences in outgoing text`. Строка в `tools/express-cli/AGENTS.md` (формат тела).

### Task 3: Ядро — новые control, префикс, дедуп, интервал, тег машины

**Files:**
- Modify: `.opencode/plugins/express-watch/core.mjs`
- Modify: `tests/express-watch/core.test.mjs`

**Interfaces:**
- Produces: `SELF_PREFIX = "⚡ **OpenCode:** "`; `isSelf(body)` — толерантно: после trim+lowercase+удаления всех `*` начинается с `⚡ opencode:`; `parseControl(text)` → `"stop"` для `/stop`, `"start"` для `/start`, иначе null (старые «СТОРОЖ …» → null); `dedupe(list: string[]): string[]`; `POLL_ACTIVE_MS=10_000`, `POLL_IDLE_MS=40_000`, `ACTIVE_WINDOW_MS=300_000`; `nextDelay(now, lastActivityAt, opts?): number` (opts по умолчанию — константы); `machineTag(hostname: string, hash?: string): string` — hostname как есть если ≤16 символов, иначе первые 8 hex sha256 (crypto import допустим в core).
- Consumes: ничего нового.

- [ ] **Step 1: правка теста (RED)** — в `core.test.mjs`: тест parseControl → `/stop`,`/start`,`« /START »` true; `«сторож стоп»`, `«/stop пожалуйста»` → null; isSelf: `«⚡ opencode: раз»`, `«⚡ **OpenCode:** раз»`, `«⚡ **opencode:** раз»` → true; `«Привет»`, `«опенкоде:»` → false; новые тесты `dedupe(["a","b","a"])=["a","b"]`, `nextDelay(60_000, 0, {activeMs:10,idleMs:40,windowMs:300})===40`, `nextDelay(60_000, 45_000, …)===10`, `machineTag("SKUSAKIN-PC")==="SKUSAKIN-PC"`, `machineTag("оченьдлинноехостимякорпорации")` — 8 hex.
- [ ] **Step 2:** `node --test tests/express-watch/` → FAIL (parseControl/isSelf/новые экспорты).
- [ ] **Step 3:** реализация в `core.mjs` (селекты из Interfaces; `parseControl` — trim+lowercase точное совпадение).
- [ ] **Step 4:** `node --test tests/express-watch/` → PASS (все, включая прежние needsRefresh/selectNew).
- [ ] **Step 5:** коммит: `WATCH-EXPRESS-ADDONS | ядро: /stop //start, жирный префикс, дедуп, adaptive delay, machineTag`.

### Task 4: Плагин — префикс, adaptive timer, дедуп state

**Files:**
- Modify: `.opencode/plugins/express-watch/index.ts`
- Modify: `scripts/watch-smoke.mjs` (если хардкодит старый префикс)

**Interfaces:**
- Consumes: Task 3 (`SELF_PREFIX`, `parseControl`, `dedupe`, `nextDelay`).
- Produces: `WatchState` дополнен `lastActivityAt: number` (0 по умолчанию); вся исходящая строка строится `SELF_PREFIX + текст` (включая execPrompt — там текст «начиная с „${SELF_PREFIX}“»); `markActivity()` — обновляет `state.lastActivityAt` + save.

- [ ] **Step 1:** заменить литералы `⚡ opencode: ` на `SELF_PREFIX` (send-вызовы, execPrompt, «сторож вернулся/на паузе/активен/занят»). В execPrompt добавить правило оформления ответа: «Код, диффы и логи в ответе оборачивай в ЗАКРЫТЫЕ fenced-блоки (тройные кавычки открывать и закрывать); тройные кавычки внутри текста ответа не использовать иначе как парные блоки; одиночные `бэктики` и код отступами не применять — eXpress их не отображает; блоки **жирный** и _курсив_ допустимы».
- [ ] **Step 2:** тексты control-ответов — с новым префиксом; `lastActivityAt`: markActivity() при dispatch команды и при отправке control/serve-уведомлений.
- [ ] **Step 3:** `setInterval` → самовзводящийся `setTimeout`: `const arm = () => { timer = setTimeout(() => { void tick().finally(arm); }, nextDelay(Date.now(), state.lastActivityAt)); }`; cleanup чистит текущий timer; `tick()` вызывается сразу один раз, как сейчас.
- [ ] **Step 4:** `state.seen = dedupe([...state.seen, ...]).slice(-MAX_SEEN)`.
- [ ] **Step 5:** `node --test tests/express-watch/` → PASS (smoke не трогаем, если не ломается; иначе — синхронизировать префикс и прогнать `node scripts/watch-smoke.mjs` → OK).
- [ ] **Step 6:** коммит: `WATCH-EXPRESS-ADDONS | плагин: новый префикс, adaptive 10/40с, дедуп seen`.

### Task 5: Плагин — авто-канал + QR при отсутствии сессии

**Files:**
- Modify: `.opencode/plugins/express-watch/cli.mjs` (QR-спавн без 30-с килла)
- Modify: `.opencode/plugins/express-watch/index.ts` (bootstrap канала, CHAT из state)
- Test: `scripts/qr-rehearsal.mjs` (создать; изолированный стор, без реального токена)

**Interfaces:**
- Consumes: Task 1 (`chats create … -o json`), Task 2 (QR-страница со ссылкой), Task 3 (`machineTag`, `SELF_PREFIX`).
- Produces: `cli.mjs`: `spawnQr(onLog: (s: string) => void, onExit: (code: number) => void): { kill(): void }` — spawn `auth qr` (entry CLI_ENTRY, env --use-system-ca), stdout/stderr → onLog, по close → onExit. `WatchState.watchChatId: string | null`. Рабочий канал: `const chat = () => state.watchChatId ?? CHAT_ID`.

- [ ] **Step 1:** `spawnQr` в cli.mjs + проверка без сети: `node --input-type=module -e "…spawnQr на 'node -v'…"` → onExit(0), onLog содержит версию.
- [ ] **Step 2:** QR-режим в index.ts: в tick ПЕРЕД poll — если `tokenExpiresMs()` == null или < now и нет живого qr-процесса и `now - lastQrSpawnAt > 120_000`: `lastQrSpawnAt = now`, `spawnQr`: onLog — logLine + ловля пути `express-qr-*.html` из вывода (CLI печатает page URL); при поимке — `toast("eXpress watch", "QR для скана: <file:///…>")`. onExit — log, обнулить процесс-флаг. При успешном poll после QR-режима — обычный ONLINE-путь («сторож вернулся» с новым префиксом).
- [ ] **Step 3:** bootstrap канала (в tick, после успешного poll, под тем же tick-локом): если `!state.watchChatId` — `runCli(["chats","create", "OpenCode Watch " + machineTag(os.hostname()), "--type","channel","-o","json"])`; из JSON `group_chat_id` → `state.watchChatId`, save; в СТАРЫЙ `CHAT_ID` одно уведомление `SELF_PREFIX + "сторож переехал в канал OpenCode Watch <tag> — пиши туда"`; в новый — `SELF_PREFIX + "сторож активен"`. Ошибка создания — log + повтор на следующем тике (не спам в канал).
- [ ] **Step 4:** все места `CHAT_ID` в tick → `chat()`; control/pause/queue-логика не меняется (в Ai-Coordinator после переезда команды не доходят — сам факт, теста не нужен).
- [ ] **Step 5: QR-репетиция (AC-C без риска токену)**: `scripts/qr-rehearsal.mjs` — spawn CLI `auth qr` с `EXPRESS_CLI_CONFIG_DIR=<temp>`; ждёт появления `express-qr-*.html` в tempdir (папку QR-страницы задавать env CLI, если есть; иначе tmpdir), печатает `[OK] page=<путь>` и `</a>`-содержимое; killer по 10 с. Запуск → `[OK]`.
- [ ] **Step 6:** живьём (AC-D): удалить `watchChatId` из state нельзя — проверка на «чистом» state: остановить сторож (сервис рестартит пользователь), временно переименовать state.json → старт сервиса → в канале «сторож активен», канал `OpenCode Watch <host>` в списке, в Ai-Coordinator «переехал»; state.json содержит watchChatId; повторный рестарт — нового канала НЕТ (id из state).
- [ ] **Step 7:** AC-A/B живьём: `/stop` (регистр/пробелы) → «⚡ **OpenCode:** сторож на паузе» (жирный глазами), `СТОРОЖ СТОП` — игнор, `/start` → активен, команда → ответ одним сообщением, дублей нет (AC-F).
- [ ] **Step 8:** коммит: `WATCH-EXPRESS-ADDONS | авто-канал на машину + QR-режим при отсутствии сессии`.

### Task 6: Документация, синхронизация команды, уборка

**Files:**
- Modify: `README.md` (раздел «Сторож без открытой сессии»)
- Modify: `.opencode/command/express-watch.md`
- Create: `docs/tasks/WATCH-EXPRESS-ADDONS/status.md`
- Modify: spike-канал (сообщение/сокрытие)

- [ ] **Step 1:** README: префикс `⚡ **OpenCode:**` (жирный в клиенте), `/stop` `/start`, adaptive 10/40 с, «канал на машину + как найти id», QR-режим (HTML-страница открывается сам, ссылка в тосте), упоминание `chats create`.
- [ ] **Step 2:** `.opencode/command/express-watch.md`: префикс и стоп-слова (`/stop`) по тексту; предупреждение «не запускать со сторожем» усилить: «иначе двойное исполнение — у каждого своё множество прочитанного».
- [ ] **Step 3:** spike-канал(ы) («OpenCode Watch spike», «OpenCode Watch probe»): попробовать скрытие (`chat_settings hidden` нет в CLI — тогда WS-событие chat_settings_update не исследуем) → в каждый пост: `⚡ **OpenCode:** технический канал — не использовать` (AC из spec «Открытое»: не смогли скрыть — оставляем с табличкой).
- [ ] **Step 4:** `docs/tasks/WATCH-EXPRESS-ADDONS/status.md`: журнал (что/коммиты/AC-статусы AC-A…G), куда складывать дальнейшие шаги.
- [ ] **Step 5:** `node scripts/verify-no-secrets.mjs` → OK; `node --test tests/express-watch/` → PASS.
- [ ] **Step 6:** коммит: `WATCH-EXPRESS-ADDONS | документация, синхронизация команды, уборка spike-каналов`.
