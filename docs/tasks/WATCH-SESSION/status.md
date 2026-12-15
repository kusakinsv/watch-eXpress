# WATCH-SESSION — часовой = сессия с /watch-express

## Постановка (15.12, заменила WATCH-READY)

Установка ничего не просит и никуда не входит. Дежурство запускает пользователь:
открывает сессию OpenCode в проекте и выполняет `/watch-express`. QR показывается только
когда сессии eXpress нет (или потеряны apigw-ключи); канал проверяется в самом eXpress и
создаётся только при отсутствии. Фоновый плагин — опция (`EXPRESS_WATCH_ENABLE=1`),
по умолчанию выключен (иначе фон и сессия исполняют команду дважды).

## Что сделано

- `install.ps1`: 13 шагов → 10; убраны QR-шаг, создание канала, старт/регистрация сервиса.
  `-SkipQr` выведен. Итог указывает на `/watch-express`.
- `.opencode/command/watch-express.md` (новая, `/express-watch` удалена): диагностика →
  QR только при необходимости (MCP auth_qr_start/poll) → канал через ensure → baseline →
  цикл (будильник wait_for_messages + поллюс messages_list) → стоп-слова.
- `scripts/watch-session.mjs`: `start` (JSON-план needLogin/needChannel/channel/paused),
  `pause`/`resume` (общий state.json). `parseAuthStatus` считает вход потерянным и при
  «Apigw: not configured» (живой токен без ключей — следствие auth logout + refresh).
- `scripts/ensure-watch-channel.mjs`: перед созданием ищет канал `OpenCode Watch <host>`
  по точному имени в eXpress (`chats find --type channel`) и усыновляет (`adopted:true`);
  потеря state.json не плодит второй канал. Ошибка поиска = создание отложено.
- Плагин: гейт `EXPRESS_WATCH_ENABLE` (фон off по умолчанию); авто-QR удалён (тост
  «выполни /watch-express»); перед созданием канала — поиск по имени в eXpress.

## Инцидент 15.12 (обнаружено по ходу)

На этой машине был запущен `uninstall.ps1`: удалён `state.json` каталога данных,
`auth logout` стёр apigw-ключи, а `auth refresh` (не трогавший refreshToken) потом
«воскресил» токен — получился обманчиво-авторизованный стор (auth status OK, сообщения
не читаются). state.json восстановлен с прежним id канала 4c1f8f63-…; для возврата ключей
нужен один QR-скан. Именно поэтому parseAuthStatus проверяет и apigw.

## Проверки

- Тесты: `node --test "tests/express-watch/*.test.mjs"` — 46/46 (новые: поиск-перед-
  созданием/усыновление/реестр-имен/ошибка-поиска, parseAuthStatus с apigw, гейт фона,
  исходники install/команды).
- `node scripts\watch-session.mjs start` живьём: {needLogin:true (ключей нет),
  needChannel:false, channel 4c1f…} — после QR needLogin уйдёт.
- `install.ps1 -Check` — 10/10.
- Полная живая приёмка `/watch-express` (QR-скан, цикл) — за пользователем.

## Файлы

install.ps1, .opencode/command/watch-express.md (удалена express-watch.md),
scripts/watch-session.mjs, scripts/ensure-watch-channel.mjs,
.opencode/plugins/express-watch/index.ts, tests/express-watch/{watch-session,watch-channel,install-helpers}.test.mjs,
README.md, docs/onboarding-new-pc.md.
