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

- Сервер eXpress (CTS-хост): см. ниже, фиксируется в Task 2.
- Логин: QR-код сканируется мобильным приложением eXpress. Токены и ключи —
  в локальном хранилище `conf` (вне репозитория), в git не попадают.

## Как пользоваться

(заполняется по мере реализации: MCP-конфиг OpenCode, `/express-watch`)
