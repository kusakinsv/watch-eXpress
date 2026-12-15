# WATCH-INSTALL — установочный и удалочный скрипты: план реализации

> **REQUIRED:** выполнять по этапам 4–5 скилла feature-flow (реализация → ревью);
> журнал — `status.md` рядом с этим планом. Шаги размечены чекбоксами `- [ ]`.

**Goal:** после `git clone` часовой поднимается одним запуском `install.ps1`, а `uninstall.ps1`
убирает только то, что поставил eXpressBot.

**Architecture:** два PowerShell-скрипта в корне репо (оркестраторы над существующими
скриптами и CLI) + минимальная правка плагина (рантайм-файлы в каталог данных
пользователя) + одна правка фoorка (удаление временной QR-страницы). Никакого
установщика пакетов, npm-публикации и правок чужих конфигураций.

**Tech Stack:** Windows PowerShell 5.1, Node.js ≥ 22 (node --test), форк express-cli
(tsup/tsx), плагины OpenCode.

**Spec:** `docs/tasks/WATCH-INSTALL/spec.md` (AC — в `statement.md` рядом)

## Global Constraints

- Только Windows; запуск в **Windows PowerShell 5.1** (`pwsh` не требовать, `#Requires -Version 5.1`).
- Все `.ps1` сохраняются **UTF-8 с BOM** (без BOM PS 5.1 читает кириллицу как мусор) и
  выводят `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8` первой строкой после `#Requires`.
- Все вызовы node/npm — с `NODE_OPTIONS=--use-system-ca` (self-signed CA).
- Тексты вывода — на русском, формат: `[N/11] <что делает>` → `OK` или
  `ОШИБКА: <что делать>`; код возврата 0/1.
- Скрипты не устанавливают и не обновляют Node, OpenCode, npm-глобально; не трогают
  `~/.config/opencode/*`, `~/.cache/opencode/*`, реестр.
- Значения конфига CLI (verbatim): `host=express.ibs.ru`, `ets_host=ru.public.express`,
  `web_origin=https://express.ibs.ru`, `qr_register_ets=true`.
- Каталог данных: `%LOCALAPPDATA%\express-watch`. Стор CLI: `%APPDATA%\express-cli-nodejs`.
- Тесты мейна: `node --test "tests/express-watch/*.test.mjs"`. Тесты фoorка:
  `npx tsx --test <файлы>` (npm test ломается) + обязательный `npm run build`.
- Коммиты: `WATCH-INSTALL | <что в коммите>`. Push — только по явному запросу.

## Review Focus

- Путь клона с пробелами/кириллицой/`&` — команды не должны разваливаться (ожидание: установка работает из `C:\Мои проекты\eXpressBot`).
- Повторный `install.ps1` поверх рабочей установки — `state.json`/`watchChatId` не теряются, канал не создаётся второй.
- `uninstall.ps1` там, где установка не запускалась (нет `.bak`, нет каталога данных, нет стора) — не падает, печатает «нечего удалять».
- Нет токена / нет провайдера на шаге активации — установка честно говорит «нужен QR-скан»/«настрой провайдер», а не молчит до таймаута.
- JSON/аргументы, переданные node из PS 5.1, не ломаются на кавычках (никаких `--data` с кавычками из PS: только аргументы без кавычек или обход через временный файл).

---

### Task 1: Каталог данных плагина + миграция

**Files:**
- Modify: `.opencode/plugins/express-watch/cli.mjs`
- Modify: `.opencode/plugins/express-watch/index.ts`
- Test: `tests/express-watch/data-dir.test.mjs` (new)

**Interfaces:**
- Consumes: ничего нового.
- Produces: `cli.mjs` → `export const DATA_DIR: string`,
  `export function resolveDataDir(env?: object): string`,
  `export function migrateLegacyFiles(pluginDir: string, dataDir: string): string[]`;
  `index.ts` → константы `LOG`/`STATE`/`LOCK` берутся из `DATA_DIR`.

- [ ] **Step 1: Написать падающий тест** `tests/express-watch/data-dir.test.mjs`

```js
test('resolveDataDir: %LOCALAPPDATA%\\express-watch, override EXPRESS_WATCH_DATA_DIR', () => {
  assert.equal(resolveDataDir({ LOCALAPPDATA: 'C:\\x\\Local' }), 'C:\\x\\Local\\express-watch');
  assert.equal(resolveDataDir({ EXPRESS_WATCH_DATA_DIR: 'D:\\d' }), 'D:\\d');
  assert.equal(resolveDataDir({}), '');                       // нет LOCALAPPDATA — миграция в каталог плагина
});
test('migrateLegacyFiles: переносит state/log/lock, существующие не трогает', () => { /* mkdtemp: пишем state.json+watch.log+watch.lock в pluginDir, вызываем, проверяем содержимое в dataDir и отсутствие в pluginDir; затем кладём свой state.json в dataDir и ещё state.json в pluginDir -> свой остался, вернулся ['state.json'] не перенесённым (в возвращаемом списке его нет) */ });
```

- [ ] **Step 2: Прогнать, убедиться что падает**

Run: `node --test "tests/express-watch/data-dir.test.mjs"`
Expected: FAIL (`resolveDataDir` не экспортируется)

- [ ] **Step 3: Реализовать в `cli.mjs`**

`resolveDataDir(env)` → `env.EXPRESS_WATCH_DATA_DIR` (если непустая), иначе
`env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'express-watch') : ''`.
`DATA_DIR = resolveDataDir(process.env)`.
`migrateLegacyFiles(pluginDir, dataDir)` → переносит `renameSync` файлы
`state.json`, `watch.log`, `watch.lock`, если они есть в `pluginDir` и их нет в
`dataDir`; создаёт `dataDir`; возвращает имена перенесённых; при любой ошибке файла —
оставляет его на месте и не бросает.

- [ ] **Step 4: Перевести `index.ts` на каталог данных**

`const DIR = DATA_DIR || fileURLToPath(new URL('.', import.meta.url))`;
`LOG/STATE/LOCK = join(DIR, 'watch.log'|'state.json'|'watch.lock')`; перед `readState()`
в `setup` — `migrateLegacyFiles(<каталог плагина>, DIR)` при непустом `DATA_DIR`,
результат в `logLine(LOG, "migrated: …")`. `saveState` создаёт каталог (`mkdirSync recursive`).

- [ ] **Step 5: Прогнать всю сюиту мейна**

Run: `node --test "tests/express-watch/*.test.mjs"`
Expected: PASS, 16 тестов (было 14 + 2 новых), 0 fail

- [ ] **Step 6: Коммит**

`git add .opencode/plugins/express-watch tests/express-watch && git commit -m "WATCH-INSTALL | рантайм-файлы плагина в каталог данных (read-only откат на legacy)"`

> **Поправка плана после живьёма (15.12.2026, см. журнал).** Перенос файлов *в момент
> загрузки плагина* оказался гонкой: при хот-релодеде старый инстанс ещё держит
> `state.json` открытым, `renameSync` падает, ошибка проглочена — новый инстанс стартует
> с пустым состоянием и **создаёт дублирующий канал** (на этой машине так и вышло:
> появился `OpenCode Watch SKusakin` `14f77e72…` вместо `0ab0bcdf…`, состояние слито
> вручную, дубль помечен техническим). Поэтому плагин **не переносит** файлы: он читает
> `state.json` из каталога данных, а если его нет — только читает legacy-файл рядом с
> плагином (пишет всегда в каталог данных). Реальный перенос с объединением делает
> `install.ps1` (Task 2, шаг 6) — единственным писателем, когда пересменка инстансов
> закончена.

---

### Task 2: `install.ps1` — проверки, сборка, конфиг (шаги 1–8)

**Files:**
- Create: `install.ps1`, `install.cmd`
- Test: временные проверки выводом (тестовой инфраструктуры для PS нет — фиксируем в журнале)

**Interfaces:**
- Consumes: `scripts\watch-smoke.mjs`, `scripts\mcp-smoke.mjs`, `tools\express-cli\dist\index.js`
  (`auth status`, `auth qr`), `opencode.json` (ключ `mcp.express.command[1]`).
- Produces: флаги `-Check` (только диагностика, ничего не пишет), `-SkipQr` (пропустить
  шаги QR и ожидания канала — для повторных прогонов); файлы `opencode.json.bak`,
  `%LOCALAPPDATA%\express-watch\`; коды возврата 0/1.

- [ ] **Step 1: Скелет с выводом и флагами**

`[CmdletBinding()][OutputType()] param([switch]$Check,[switch]$SkipQr)`;
`#Requires -Version 5.1`; UTF-8 BOM; функция `Step($n,$msg)` / `Fail($msg)` (пишет
`ОШИБКА:`, `exit 1`); `Push-Location $PSScriptRoot`.

- [ ] **Step 2: Шаги 1–3 (платформа, Node ≥ 22, OpenCode)**

`$PSVersionTable.PSVersion.Major -ge 5`; `node -v` → мажор ≥ 22, иначе
`ОШИБКА: установите Node.js LTS — https://nodejs.org/ru , затем перезапустите скрипт`;
`opencode --version`, иначе `ОШИБКА: установите OpenCode — https://opencode.ai/ , затем перезапустите скрипт`.
При `-Check` эти же шаги печатают статус и продолжают дальше без записи файлов.

- [ ] **Step 3: Шаг 4 — сборка фoorка**

`npm install` и `npm run build` в `tools\express-cli` (вывод — в `$env:TEMP\ew-install-npm.log`,
в консоль только последние 3 строки при провале); проверка `Test-Path tools\express-cli\dist\index.js`,
иначе `ОШИБКА: сборка не дала dist\index.js — см. $env:TEMP\ew-install-npm.log (корпоративный прокси?)`.

- [ ] **Step 4: Шаг 5 — конфиг CLI**

Если `Config\config.json` в `%APPDATA%\express-cli-nodejs\` нет или в нём нет
`config.ets_host` — создать файл с четырьмя значениями из Global Constraints
(`ConvertTo-Json`, `UTF8` без BOM). Если есть — `OK (конфиг уже был, не трогали)`.

- [ ] **Step 5: Шаг 6 — путь MCP в `opencode.json`**

Читать текст; регуляркой заменить содержимое между кавычками строки, содержащей
`tools\express-cli\dist\index.js`, на `"$PSScriptRoot\tools\express-cli\dist\index.js"`
(обратные слеши удвоены); если совпадений 0 — `ОШИБКА: в opencode.json нет секции mcp.express`;
если путь уже верный — ничего не писать. При первой записи — `Copy-Item opencode.json opencode.json.bak`.

- [ ] **Step 6: Шаг 7 — каталог данных (единственный писатель)**

`New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\express-watch"`; для каждого из
`state.json`/`watch.log`/`watch.lock` в каталоге плагина: нет в каталоге данных →
перенести; есть в обоих → `state.json` **объединить** (`seen` — объединение, `paused` —
истина если хотя бы в одном, `watchChatId` — из данных, `lastActivityAt`/`lastToastAt` —
максимум), а legacy-файл переименовать в `state.json.legacy`; `watch.log` — дописать в
данные с разделителем и убрать legacy под `.legacy`. Операция повторяемая (идемпотентна)
и делается до запуска/перезагрузки сервиса.

- [ ] **Step 7: Шаг 8 — тесты ядра**

`node --test "tests/express-watch/*.test.mjs"`; при коде ≠ 0 —
`ОШИБКА: тесты плагина не прошли — установка остановлена`. При `-Check` — тот же прогон,
но провал печатается предупреждением.

- [ ] **Step 8: `install.cmd`**

`@echo off` + `powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*`
(кириллица в `.cmd` не используется).

- [ ] **Step 9: Проверка на этой машине**

Run: `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Check -SkipQr`
Expected: шаги 1–8 напечатаны с `OK`, файл `opencode.json` не изменён (`git status --short` пуст),
код возврата 0.
Run: `$env:PATH="C:\Windows\system32;C:\Windows"; powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Check`
Expected: `ОШИБКА: установите Node.js LTS` и код возврата 1.
Run (пути с пробелом и кириллицей): скопировать `install.ps1`+`opencode.json` во временный
каталог вида `$env:TEMP\ew установка test` и запустить `-Check -SkipQr` оттуда.
Expected: те же `OK`/предупреждения, ни одной ошибки парсинга (`Точное совпадение не найдено`,
`Не удается связать`), `opencode.json` в фикстуре указывает на каталог фикстуры.

- [ ] **Step 10: Коммит**

`git add install.ps1 install.cmd && git commit -m "WATCH-INSTALL | install.ps1: проверки, сборка, конфиг, путь MCP, каталог данных, тесты"`

---

### Task 3: `install.ps1` — вход, проверки сервиса, ожидание канала (шаги 9–11)

**Files:**
- Modify: `install.ps1`

**Interfaces:**
- Consumes: `tools\express-cli\dist\index.js auth status|qr`, `scripts\mcp-smoke.mjs`,
  `scripts\watch-smoke.mjs`, `opencode service start`, `opencode run --archived --auto`,
  `Get-Content "$env:LOCALAPPDATA\express-watch\watch.log"`.
- Produces: полностью рабочий `install.ps1` (шаги 1–11, 11 шагов в выводе).

- [ ] **Step 1: Шаг 9 — вход по QR**

`node tools\express-cli\dist\index.js auth status` → если токен недейвителен и нет
`-SkipQr`: запустить `auth qr` фоном (`Start-Process -NoNewWindow -PassThru`), из его
вывода вытащить `file:///…express-qr-….html` и напечатать «открой ссылку и отсканируй
телефоном»; ждать до 300 с, каждые 5 с проверяя `auth status`; по истечении —
`ОШИБКА: скан не получен за 5 минут — запусти install.ps1 без -SkipQr ещё раз`.
С `--use-system-ca` в окружении процесса.

- [ ] **Step 2: Шаг 10 — проверки и поднимание сервиса**

`node scripts\mcp-smoke.mjs` и `node scripts\watch-smoke.mjs` (провал mcp-smoke =
`ОШИБКА: нет токена/профиля`, провал watch-smoke = `ОШИБКА: канал недоступен`);
`opencode service start` (если `opencode service status` не «running»).

- [ ] **Step 3: Шаг 10 — активация локации проекта**

Из каталога клона: `opencode run --archived --auto "ok"` (таймаут 180 с; это единственный
платный шаг установки — одна короткая сессия, чтобы сервис «увидел» проект и поднял его
плагины). Затем цикл до 180 с: в `watch.log` появились `lock acquired` **или** `часовой активен`.
Не дождались — предупреждение (не ошибка):
`ВНИМАНИЕ: часов не объявился. Открой OpenCode в папке проекта один раз, дальше он сам.`
При `-SkipQr` шаг пропускается.

- [ ] **Step 4: Шаг 11 — финальное сообщение**

Напечатать: имя машины и имя канала `OpenCode Watch <machineTag>`, где `watch.log`,
как продиагностировать (`install.ps1 -Check`, `node scripts\watch-smoke.mjs`), как
поставить на паузу/возобновить (`/stop`, `/start`), и что делать при смене пароля
(`tools\express-cli\dist\index.js auth qr`).

- [ ] **Step 5: Проверка живьём (идемпотентность)**

Run: `powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1`
Expected: все 11 шагов `OK`; `state.json` содержит прежний `watchChatId`; в канале — не
более одного нового сообщения «часовой активен»; `git status --short` без изменений
`opencode.json` (путь уже верный). Повторный запуск даёт тот же результат.

- [ ] **Step 6: Коммит**

`git add install.ps1 && git commit -m "WATCH-INSTALL | install.ps1: QR-вход, smoke-проверки, активация проекта, финальная подсказка"`

---

### Task 4: `uninstall.ps1` — удаление только своего

**Files:**
- Create: `uninstall.ps1`, `uninstall.cmd`
- Test: прогон в изолированном окружении (`APPDATA`/`LOCALAPPDATA`/`TEMP` → временный фикстур)

**Interfaces:**
- Consumes: `state.json` каталога данных (пауза), `tools\express-cli\dist\index.js auth logout`,
  `opencode.json.bak`.
- Produces: флаги `-WhatIf` (из `SupportsShouldProcess`), `-KeepLogs`; список удаления —
  ровно пять позиций (каталог данных, стор CLI, QR-файлы в TEMP, `opencode.json.bak`,
  лога-файлы скрипта); коды возврата 0/1.

- [ ] **Step 1: Скелет с SupportsShouldProcess**

`[CmdletBinding(SupportsShouldProcess=$true)][OutputType()] param([switch]$KeepLogs)`;
`#Requires -Version 5.1`; UTF-8 BOM; `if ($PSCmdlet.ShouldProcess(...))` на каждой удаляющей операции.

- [ ] **Step 2: Пауза часового**

Если `state.json` в каталоге данных есть — выставить `paused=true` (`node -e` с путями
через аргументы процесса, не через кавычки в PS) и `Try` остановить `opencode service stop`
**не** вызывая (сервис принадлежит пользователю) — только сообщение «часовой снят с дежурства».

- [ ] **Step 3: Отзыв локальной сессии**

Если `dist\index.js` есть — `node … auth logout` (ошибку не считаем фатальной).

- [ ] **Step 4: Удаление**

`Remove-Item -Recurse -Force` каталога данных (без `-KeepLogs` — только `state.json` и
`watch.lock`, журнал оставляем), каталога стора `%APPDATA%\express-cli-nodejs`,
`Get-ChildItem $env:TEMP -Filter express-qr-*.html`. Каждое — через `ShouldProcess`,
отсутствие пути = «не найдено, пропускаем» (не ошибка).

- [ ] **Step 5: Восстановление `opencode.json` и финальное сообщение**

Если рядом `opencode.json.bak` — восстановить поверх (через `ShouldProcess`), `.bak`
оставить. Напечатать: путь клону и команду `Remove-Item -Recurse -Force '<путь>'` как
последний шаг; отдельно перечислить, что **не** тронуто (Node, OpenCode, `~/.config/opencode`).

- [ ] **Step 6: Проверка в фикстуре + на этой машине без удаления**

Run (фикстура): временный каталог с подставными `APPDATA`/`LOCALAPPDATA`/`TEMP` и копией
`opencode.json`+`.bak` → `powershell -File uninstall.ps1` → ожидаем: подставные файлы
удалены, `opencode.json` восстановлен из `.bak`, код 0.
Run (эта машина): `powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1 -WhatIf`
Expected: список из пяти позиций с пометками, `Get-Content "$env:LOCALAPPDATA\express-watch\state.json"`
(если каталог уже есть) не изменён, `$LASTEXITCODE` = 0.

- [ ] **Step 7: Коммит**

`git add uninstall.ps1 uninstall.cmd && git commit -m "WATCH-INSTALL | uninstall.ps1: удаление только файлов eXpressBot"`

---

### Task 5: Форк — QR-страница не переживает вход

**Files:**
- Modify: `tools/express-cli/src/auth/qr-browser.ts`
- Test: `tools/express-cli/src/auth/qr-browser.test.ts`

**Interfaces:**
- Consumes/Produces: `closeQrPage(): void` (или эквивалент уже существующего API модуля) —
  удаляет записанный HTML; идемпотентна при отсутствии файла.

- [ ] **Step 1: Падающий тест**

В `qr-browser.test.ts`: после записи страницы (во временный каталог) вызов закрытия
удаляет файл; повторный вызов не бросает.
Run: `npx tsx --test src/auth/qr-browser.test.ts` (с `EXPRESS_CLI_CONFIG_DIR` во временный
каталог) → Expected: FAIL.

- [ ] **Step 2: Реализовать удаление** в точке завершения `auth qr` (успех, отказ, таймаут) —
  в `qr-login.ts` после остановки поллинга, чтобы страница с секретом не оставалась в TEMP
  (сейчас там 10 висящих файлов — проверено 15.12.2026).

- [ ] **Step 3: Прогон сюиты фoorка и сборка**

Run: `npx tsx --test <все *.test.ts>`; `npm run build`
Expected: 119/119 pass (было 118), build success.

- [ ] **Step 4: Коммит** (файлы фoorка — в тот же репо, `git add tools/express-cli`)

`git commit -m "WATCH-INSTALL | форк: временная QR-страница удаляется после входа"`

---

### Task 6: Документация и финальная сверка

**Files:**
- Modify: `docs/onboarding-new-pc.md`, `README.md`, `docs/tasks/WATCH-INSTALL/status.md`

- [ ] **Step 1: Переписать онбординг**

Скачать Node LTS → установить OpenCode (и настроить провайдера — иначе часовому нечем
отвечать) → `git clone https://github.com/kusakinsv/watch-eXpress.git` →
двойной клик `install.cmd` → отсканировать QR → писать в канал. Убрать ручные шаги
сборки/config.json; добавить раздел «Удаление: `uninstall.cmd`».

- [ ] **Step 2: README** — раздел «Установка» = тот же путь ссылкой на онбординг;
  раздел «Удаление»; про каталог данных `%LOCALAPPDATA%\express-watch`.

- [ ] **Step 3: Финальные проверки**

Run: `node --test "tests/express-watch/*.test.mjs"`; `node scripts\watch-smoke.mjs`;
`node scripts\verify-no-secrets.mjs`; `powershell -File .\install.ps1 -Check`
Expected: 16/16 pass; smoke OK; «history clean»; install `-Check` без ошибок.

- [ ] **Step 4: Коммит**

`git commit -am "WATCH-INSTALL | документация: установка одним скриптом, удаление, каталог данных"`
