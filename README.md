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
  `cdp-capture-token.mjs` (или `auth refresh`, если работает).
- Командный канал: **Ai-Coordinator**, chat_id
  `5a4d0ed5-28e5-52a1-a3dd-e76e343fbe9f` (участник — только владелец аккаунта).

## Как пользоваться

(заполняется по мере реализации: MCP-конфиг OpenCode, `/express-watch`)
