# OpenCode ↔ eXpress bridge — план реализации

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** OpenCode-сессия читает команды из канала пользователя в корпоративном eXpress и отвечает результатом, через MCP-сервер express-cli под аккаунтом пользователя.

**Architecture:** express-cli (неофициальный клиент eXpress, клиентский API pull/WS + E2E) собирается локально и подключается к OpenCode как MCP-сервер (stdio). Агент в сессии по команде `/express-watch` крутит цикл: `wait_for_messages` → выполнение → `send_message` с префиксом `⚡ opencode:`.

**Tech Stack:** Node.js ≥ 20 (на машине v26), npm, git; OpenCode project config (MCP, commands); Windows PowerShell 5.1.

**Spec:** `docs/superpowers/specs/2026-12-14-express-opencode-bridge-design.md`

## Global Constraints

- Node.js ≥ 20; на машине v26.2.0 — команды запускать через `node` напрямую, без `npm link` (глобальная ссылка на Windows не нужна).
- Вход — только `auth qr` в терминале пользователя; токены/ключи (conf, `%APPDATA%\express-cli*`) никогда не коммитятся.
- Сервер eXpress: `express.ibs.ru` (intranet, TLS возможен на корпоративном CA).
- PowerShell 5.1: JSON в `curl.exe` только через временный файл (`--data "@file"`); вывод с кириллицей сохранять в файл и читать оттуда.
- Все ответы агента в канал — с префиксом `⚡ opencode:`.
- `tools/express-cli` в `.gitignore` (клон апстрима, не форк).

## Review Focus

- Сообщение в канале от другого участника (если появится) — обрабатывается только текст владельца аккаунта, чужое игнорируется без ответа.
- Таймаут `wait_for_messages` — цикл возобновляет ожидание без ошибки и без «залипания» сессии; выход по стоп-слову («стоп», «хватит») завершает цикл, сессия жива.
- Пустое/пробельное сообщение в канале — молча пропускается; многострочное — одна команда целиком.
- Ошибка выполнения команды — в канал уходит текст ошибки с префиксом, цикл продолжается (молчаливый провал запрещён).
- Старт цикла в середине дня — старые сообщения не переобрабатываются, только прибывшие после старта цикла.

---

### Task 1: Каркас репозитория + сборка express-cli

**Files:**
- Create: `.gitignore`, `README.md`
- Create: `tools/express-cli/` (клон, в git не входит)

**Interfaces:**
- Consumes: —
- Produces: CLI-точка входа `node C:\.ai-dev\eXpressBot\tools\express-cli\dist\index.js <команда>`; далее «экспресс-CLI».

- [ ] **Step 1: git init + .gitignore + первый коммит**

```gitignore
node_modules/
tools/
*.env
```
Коммит: `chore: init repo (spec + plan + gitignore)`.

- [ ] **Step 2: Клонировать и собрать**

```powershell
git clone https://github.com/IH8E/express-cli tools/express-cli
cd tools/express-cli; npm install; npm run build
```
Ожидаемый результат: `tools\express-cli\dist\index.js` существует.
Если `npm install` падает по типам/линтам — не починять апстрим, ставить `--ignore-scripts` только при проблеме с бинарниками; сборки `tsup` достаточно.

- [ ] **Step 3: Проверка запуска**

Run: `node tools\express-cli\dist\index.js --help`
Expected: список подкоманд (`auth`, `chats`, `messages`, `send`, `listen`, `mcp`, `config`, `settings`, `api`, ...).

- [ ] **Step 4: README.md** — одна страница: назначение, команды установки/сборки (теп же шаг 2), ссылка на spec. Коммит `chore: express-cli build + README`.

### Task 2: Определение CTS-хоста и конфиг

**Files:**
- Modify: `README.md` (записать итоговый хост)

**Interfaces:**
- Consumes: экспресс-CLI (Task 1)
- Produces: сохранённый `config.host`, известная команда проверки `settings meta`; имя хоста в README.

- [ ] **Step 1: Разведка хоста.** Вытащить хосты из веб-конфига сервера:

```powershell
curl.exe -s https://express.ibs.ru/ -o $env:TEMP\opencode\exweb.html
Select-String -Path $env:TEMP\opencode\exweb.html -Pattern 'express-config|cts|api' 
```
Кандидаты по умолчанию: `express.ibs.ru`, затем `cts1.express.ibs.ru`-подобные из найденного `express-config` (ключ `ctsHost`/аналог).

- [ ] **Step 2: Проба `settings meta` по кандидатам** (без токена — ждём осмысленный JSON метаданных или 401, а не таймаут):

```powershell
node tools\express-cli\dist\index.js api /api/v1/messengerset/users/self/state --host <кандидат>
```
Примечание: если Node ругается на TLS-корень — экспортнуть корпоративный CA и ставить `NODE_EXTRA_CA_CERTS` (записать в README).

- [ ] **Step 3: Зафиксировать хост:** `node tools\...\index.js config set host <победивший>`. Проверка: повторный `settings meta`/`api` без `--host` даёт тот же результат.
- [ ] **Step 4: Записать хост в README, коммит `docs: express CTS host`.**

### Task 3: Логин пользователя (ручной шаг) + находка канала

**Files:**
- Modify: `README.md` (раздел «логин» — что именно вводить)

**Interfaces:**
- Consumes: экспресс-CLI с `config.host` (Task 2)
- Produces: авторизованный профиль; `chat_id` командного канала (ожидается `708a6618-f998-580c-b481-6c599eea0305` из ссылки-приглашения) — значение записано в README.

- [ ] **Step 1: Пользователь в своём терминале** (не через агента — QR-секрет):

```powershell
cd C:\.ai-dev\eXpressBot
node tools\express-cli\dist\index.js auth qr
```
Сканирует QR мобильным eXpress. Проверка: `... auth status` — авторизован.

- [ ] **Step 2: Резолв канала:**

```powershell
node tools\...\index.js chats list --type channel -o json > $env:TEMP\opencode\chans.json
```
Найти канал по UUID `708a6618-f998-...` (или по имени — `chats find "<имя канала>"`). Expected: канал в списке, точный chat_id зафиксирован.
- [ ] **Step 3: Имя+chat_id канала в README, коммит `docs: channel id`** (id канала не секрет, UUID приглашения в README не класть).

### Task 4: Дымовая проверка чтения/отправки

**Files:** — (проверочная сессия, изменений в git нет)

**Interfaces:**
- Consumes: auth (Task 3), `chat_id` (Task 3)
- Produces: подтверждение, что `messages list` расшифровывает и `send message` доходит (для приёмки Task 6).

- [ ] **Step 1: Чтение:** `node tools\...\index.js messages list <chat_id> --limit 10 -o json > $env:TEMP\opencode\msgs.json` — прочитать файл: сообщения канала расшифрованы.
- [ ] **Step 2: Отправка:** `node tools\...\index.js send message <chat_id> "ping: express-cli"` — пользователь подтверждает, что видит строку в канале с телефона.
- [ ] **Step 3: Если чужие сообщения не расшифровываются (E2E чужими ключами) — задокументировать в README, не блокровать: владельцу достаточно своих.**

### Task 5: MCP-подключение к OpenCode

**Files:**
- Create: `.opencode/opencode.json` (или `opencode.json` в корне — что читает текущая версия OpenCode)

**Interfaces:**
- Consumes: `node tools/express-cli/dist/index.js mcp` (stdio), auth из conf (Task 3)
- Produces: MCP-инструменты в сессиях OpenCode этого проекта: `chats_list`, `chats_find`, `messages_list`, `send_message`, `wait_for_messages`, `contacts_search`, `contacts_self`, `status`, `auth_qr_start`, `auth_qr_poll`.

- [ ] **Step 1: Конфиг** (проверить синтаксис MCP-конфига текущей версии OpenCode для local stdio):

```json
{ "$schema": "https://opencode.ai/config/schema.json",
  "mcp": { "express": { "type": "local",
    "command": ["node", "C:\\.ai-dev\\eXpressBot\\tools\\express-cli\\dist\\index.js", "mcp"] } } }
```

- [ ] **Step 2: Перезапустить сессию OpenCode, проверить доступность инструментов** (вызвать `contacts_self` / `chats_list` из сессии после перезагрузки конфига). Expected: реальный профиль/список чатов.
- [ ] **Step 3: Коммит `feat: express MCP config`** (`.opencode` в `.gitignore` не класть — конфиг проекта нужный; убедиться, что секретов там нет).

### Task 6: Команда `/express-watch`

**Files:**
- Create: `.opencode/command/express-watch.md`

**Interfaces:**
- Consumes: MCP-инструменты (Task 5), `chat_id` из README (Task 3)
- Produces:slash-команда `/express-watch [chat_id]` для сессий проекта.

- [ ] **Step 1: Написать тело команды** — промпт-цикл со следующими правилами (все 5 пунктов Review Focus — прямо в тексте команды):
  - канал: аргумент `$ARGUMENTS`, по умолчанию chat_id из README;
  - цикл: `wait_for_messages` (канал, таймаут ~60 с) → на каждую ошибку/таймаут сразу новый `wait_for_messages` (без лимита итераций);
  - фильтр: только сообщения автора = владелец аккаунта; пустые/пробельные — пропуск; многострочное = одна команда;
  - стоп-слова «стоп»/«хватит» → сообщить в канал `⚡ opencode: слежение остановлено` и выйти из цикла (сессия жива);
  - перед первым `wait_for_messages` запомнить время старта; сообщения, прибывшие раньше — не выполнять;
  - каждая команда: выполнить как обычную задачу сессии, результат (или текст ошибки) → `send_message` в канал, первым символом `⚡ opencode: `;
  - исходящие не из цикла — тоже только с префиксом.
- [ ] **Step 2: Ручная приёмка (сценарий из spec):**
  1. `/express-watch` в новой сессии;
  2. с телефона: `покажи содержимое C:\.ai-dev` → в канале появляется `⚡ opencode: <листинг>`;
  3. «заверши цикл» проверкой ошибки: заведомо падающая команда → в канале текст ошибки, цикл живой;
  4. `хватит` → подтверждение в канале, сессия отвечает в TUI как обычно.
- [ ] **Step 3: Итог приёмки — в README (раздел «Как пользоваться»), коммит `feat: /express-watch command`.**

### Task 7: Финальная сверка со spec

**Files:** Modify: README.md

- [ ] Пройти «Приёмку» и «Риски» spec; незакрытые хвосты (TLS-сертификат, поведение 204) задокументировать в README «Известные особенности». Коммит `docs: acceptance notes`.

---

Фаза 2 (cron-сторож) — отдельный план, вне этого.
