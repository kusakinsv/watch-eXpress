# WATCH-CHANNEL-ALIVE — канал часового проверяется на живость

## Симптом (15.12)

Пользователь выполнил `/watch-express`, дежурство «запустилось», но в eXpress канала нет.

## Доказательства (сняты до правок)

- `state.json`: `watchChatId = 4c1f8f63-…` (тот же, что был восстановлен руками после
  `uninstall.ps1`, см. WATCH-SESSION).
- `chats find "OpenCode Watch" --type channel` → «No chats matching» — канала нет в списке чатов.
- `chats info 4c1f8f63-…`: `left: true`, `left_reason: left_from_chat`, `left_at:
  2026-12-15T07:16:34Z`, `chat_settings.hidden: true`, `members_count: 0`,
  `member_huids: []`, `keys: []`, `active: false`.
- Отправка в него падает до сети: «The chat lists no keys to encrypt for; the server would
  answer invalid_keys».
- Так же выглядит и прежний командный канал `Ai-Coordinator` (5a4d0ed5-…): `left: true`,
  `hidden: true`, `members_count: 0`, вышел в 04:46:16Z. В `chats list` (74 чата) каналов нет
  вовсе, у всех остальных `left: false` — то есть признак различает живой/потерянный канал.
- `auth logout` в форке — локальный (`setAuthToken(null)`), кода выхода из чатов в форке и в
  плагине нет вообще. Значит `left` — действие не моста.

## Причина

Два слоя.

1. Внешний: канал, из которого аккаунт «вышел» (в клиенте «покинуть»/«удалить»), сервер
   помечает `left` + `hidden` и убирает из списка чатов; единственный участник — сам аккаунт,
   поэтому `members` и `keys` пустеют и писать в канал нельзя.
2. Наш пробел: и `watch-session.mjs start` (`needChannel`), и `ensure-watch-channel.mjs`
   верили `watchChatId` из `state.json` на слово. Покинутый канал для них — «канал есть»,
   поэтому новый не искался и не создавался, а дежурство молчало в несуществующий канал.

## Фикс

- `scripts/ensure-watch-channel.mjs`: перед использованием сохранённого id он проверяется
  живьём (`chats info -o json`), критерий — `isChatAlive` (не `left`, не удалён, есть
  участники И есть `keys`). Мёртвый/«Chat not found» → id выбрасывается (`dropped`),
  дальше обычная ветка: поиск живого канала по точному имени → усыновление → создание.
  Сетевой сбой/401 проверки — НЕ угадываем: прежний id сохранён, возвращена `error`.
- `.opencode/command/watch-express.md`, шаг 3: `ensure` вызывается **всегда**, а не только при
  `needChannel=true`: диагностика `watch-session.mjs start` смотрит только в `state.json` и
  про покинутый канал не знает.
- README: пункт в «Известные особенности» + переписан шаг 3.
- `install.ps1 -Check`: подсказка про канал больше не обещает, что он есть, — живость
  проверяет `/watch-express`.

## Проверки

- Тесты: `node --test "tests/express-watch/*.test.mjs"` — 52/52 (было 46; новые: таблица
  `isChatAlive`, живой канал → только `chats info`, мёртвый + живой тёзка → `adopted`,
  мёртвый без тёзки → `created` + `dropped`, «Chat not found» → пересоздание, сбой `chats
  info` → id цел, команда зовёт ensure всегда).
- Живьём: `node scripts\ensure-watch-channel.mjs ensure` →
  `{created:false, adopted:true, id:bff580e3-83e5-50a4-93b3-0372d8748b6c,
  name:"OpenCode Watch SKusakin", dropped:4c1f8f63-…}`; `state.json` перезаписан на новый id.
- `chats info bff580e3-…`: `left:false`, `hidden:false`, `members_count:1`, ключ cts на месте;
  канал возвращается `chats find`; `greet` (`⚡ **OpenCode:** часовой активен — пиши команды
  сюда`) доставлен и читается `messages list`.

## Открытый вопрос

Кто-то (или что-то) вывел аккаунт из ОБОИХ каналов: `Ai-Coordinator` в 04:46:16Z и
`OpenCode Watch SKusakin` в 07:16:34Z (15.12). Совпадений с нашим кодом нет. Версии: действие
в клиенте (удаление «пустого» канала из списка) или серверная чистка канала без участников.
Проверяется наблюдением за `bff580e3-…`: если и он станет `left` без действий пользователя —
причина серверная, и канал надо заводить не `chat_new`, а руками в клиенте (код тогда только
усыновляет его по имени).
