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

- Сервер eXpress (CTS-хост): `express.ibs.ru` (`config set host express.ibs.ru`;
  API проверен: `GET /api/v1/settings/server/meta/` → 401 без токена, JSON с
  токеном). `ets_host`/`web_origin` выводятся из хоста автоматически.
- Логин: QR-код сканируется мобильным приложением eXpress. Токены и ключи —
  в локальном хранилище `conf` (вне репозитория), в git не попадают.
  Осторожно: `auth qr` только когда реально нужен (модель ключей — один
  общий cts-ключ на аккаунт, детали в `tools/express-cli/AGENTS.md`).

## Как пользоваться

(заполняется по мере реализации: MCP-конфиг OpenCode, `/express-watch`)
