# AUTH-EXPRESS — постановка

## Инструкция пользователя
> Сейчас токен живет 25-30 минут и есть необходимоть каждые 25-30 минут перезапускать клиент. Нужно найти альтернативное решение
(пользователь, 2026-12-15)

## Постановка (от вызывающего, 2026-12-15)
В текущем мосте OpenCode ↔ eXpress (проект eXpressBot) доступ к API идёт под живым
Bearer-токеном десктоп-клиента, который перехватывается `scripts/cdp-capture-token.mjs`
через CDP-порт. Токен живёт ~25–30 мин, refresh-эндпоинт CLI отдаёт 401, поэтому каждые
25–30 мин пользователь должен вручную перезапускать клиент eXpress с
`--remote-debugging-port=9222` и перезахватывать токен. Это убивает сценарий
удалённого управления (`/express-watch` падает по 401 ровно через полчаса).

Нужен альтернативный способ аутентификации/поддержания токена, не требующий действий
пользователя каждые полчаса.

## Что уже известно (разведка 2026-12-15)
- HTTP-refresh существует: `POST /api/v1/ad_integration/token/refresh` — его использует и
  CLI (`tools/express-cli/src/auth/token-refresh.ts`), и десктоп-клиент (та же строка в
  app.asar). Наш тест `auth refresh` дал 401, но тестировался на УЖЕ истёкшем токене;
  клиент обновляется ДО истечения (`tokenExpiresAt`, saги `watchTokenRefreshNeeded`).
- refresh-токен, судя по строкам клиента (`keycloak_refresh_error`,
  `openid_session_not_found`, `refresh_token_not_found`), ротируется; наш снимок из
  Credential Manager мог протухнуть. Неизвестно: refresh-цепочка на аккаунт одна или
  на устройство/сессию (device-login выдаёт свою пару access+refresh — признак
  session-per-device).
- CLI `auth login` (device-login.ts): device-регистрация `PUT /api/v1/ad_integration/token`
  под существующим Bearer + activation; полный цикл не проверялся на этом деплое после
  фикса `ets_host`.
- Фоновый эксперимент (запущен 2026-12-15): `docs/tasks/AUTH-EXPRESS/attachments/keytar-watch.mjs`
  50 мин пишет хэши `auth.user.ctsAuthToken`/`auth.user.refreshToken` из Credential Manager —
  проверяет, синхронизирует ли клиент токены в Credential Manager при фоновом refresh
  (лог: `%TEMP%\opencode\keytar-watch.log`). Если да — возможен «тихий resync» без CDP.
- Материалы предыдущей задачи: README проекта, `docs/superpowers/specs/2026-12-14-express-opencode-bridge-design.md`,
  журнал `.superpowers/sdd/2026-12-14-express-opencode-bridge/progress.md`.

## Цель и AC
TBD — уточняются на этапе brainstorming.

## Открытые вопросы
- см. status.md «Проблемы и решения».
