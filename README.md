# eXpressBot — мост OpenCode ↔ eXpress

Удалённое управление OpenCode через корпоративный eXpress: команды текстом в
личный канал, агент читает их из сессии и отвечает результатом. Вместо
Telegram (недоступен) — eXpress, вместо бота (нет прав на создание) —
неофициальный клиент [express-cli](https://github.com/IH8E/express-cli) под
своим аккаунтом, подключённый к OpenCode как MCP-сервер.

Дизайн: `docs/superpowers/specs/2026-12-14-express-opencode-bridge-design.md`
План: `docs/superpowers/plans/2026-12-14-express-opencode-bridge.md`

## Установка

Требования: Node.js ≥ 20, git.

```powershell
git clone https://github.com/IH8E/express-cli tools/express-cli
cd tools/express-cli; npm install; npm run build
```

Дальше `node C:\.ai-dev\eXpressBot\tools\express-cli\dist\index.js <команда>`
(далее «экспресс-CLI»).

## Конфигурация

- Сервер eXpress (CTS-хост): `express.ibs.ru` (всё — REST, WS, «ETS» — на одном хосте;
  `ets_host`/`web_origin` выставлены в `express.ibs.ru`, дефолтный
  `ets.<domain>` на этом деплое не существует).
- TLS: корпоративный self-signed CA. **Все** запуски node — с
  `$env:NODE_OPTIONS='--use-system-ca'` (иначе `fetch failed` / SELF_SIGNED_CERT_IN_CHAIN).
- Вход через Keycloak; `auth qr`/`auth login` на этом деплое НЕ работают
  (apigw/ETS-эндпоинты другие). Рабочий способ — перехват живого токена клиента:

```powershell
taskkill /IM eXpress.exe /F
& "$env:LOCALAPPDATA\Programs\eXpress\eXpress.exe" --remote-debugging-port=9222 "--remote-allow-origins=*"
# дождаться окна, затем из tools\express-cli:
cd tools\express-cli; $env:NODE_OPTIONS='--use-system-ca'
node ..\..\scripts\cdp-capture-token.mjs 90000
```

  Скрипт слушает трафик клиента через DevTools-порт, забирает Bearer и кладёт в
  хранилище CLI (`%APPDATA%\express-cli-nodejs\Config\config.json`). E2E cts-ключ
  аккаунта засеян один раз (`auth.encryptionKeys.user` из Credential Manager,
  см. scripts/seed-cli-store.mjs). Токен живёт ~30 мин — при истечении повторить
  `cdp-capture-token.mjs` (`auth refresh` этот деплой отклоняет 401 — только перезахват).
- Командный канал: **Ai-Coordinator**, chat_id
  `5a4d0ed5-28e5-52a1-a3dd-e76e343fbe9f` (участник — только владелец аккаунта).

## Как пользоваться

1. Сессия OpenCode в этом проекте: `/express-watch` (можно с аргументом — chat_id
   другого канала). Агент следит каналом: каждое новое сообщение владельца =
   команда; результат приходит в канал с префиксом `⚡ opencode:`. «стоп» /
   «хватит» — остановить слежение.
2. Токен живёт ~30 минут: при `401` агент предупредит в канал. Обновить:
   перезапустить клиент с `--remote-debugging-port=9222 "--remote-allow-origins=*"`
   и прогнать `scripts/cdp-capture-token.mjs` (из `tools\express-cli`, с
   `$env:NODE_OPTIONS='--use-system-ca'`).

## Известные особенности (проверено живьём 14.12.2026)

- Мост работает под твоим же аккаунтом: сервер подавляет self-echo — сообщения
  аккаунта не приходят пушем в `wait_for_messages`, поэтому цикл поллит историю
  (`messages_list`) и фильтрует по baseline-множеству sync_id.
- `messages_list` с `since` + timezone не фильтрует (баг клиента) — не использовать.
- На аккаунте **одно WS-соединение на cts key_id**: десктоп и MCP-сессия взаимно
  выбивают друг друга; десктоп переподключается сам, но возможны кратковременные
  «нет соединения» в клиенте, пока активен `/express-watch`.
- Отправленные мостом сообщения не поднимают на телефон push (тот же аккаунт) —
  видно при открытии канала.
- Фаза 2 (cron-сторож вне интерактивной сессии) — отдельный план.

## Проверки

- `node scripts/mcp-smoke.mjs` — MCP сервер поднимается, ключевые инструменты есть,
  профиль активен (т.е. токен жив).
- `node scripts/verify-no-secrets.mjs` — история git на сигнатуры реальных ключей.
  Сигнатуры (`scripts/.secret-signatures.json`, gitignored) генерируются из
  Credential Manager этой машины: `node scripts/make-secret-signatures.mjs`; на
  чужом клоне без этого файла проверка честно откажется запускаться (канарейка
  работоспособности механизма при этом отрабатывает).

