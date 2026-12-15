# WATCH-READY — канал сразу после установки

> ЗАМЕНЕНО (15.12): см. `docs/tasks/WATCH-SESSION/status.md` — по просьбе пользователя
> установка больше не логинится и не создаёт канал; QR и канал делает `/watch-express`
> в сессии. Из этого задачи живучи: идемпотентный ensure (он же ищет канал в eXpress
> по имени), починка index.ts.disabled в install, тесты watch-channel.

## Постановка

Сценарий «клон → install.cmd → скан QR» должен заканчиваться готовым каналом часового:
пользователь сразу пишет команды, а не ждёт, когда сервис поднимет плагин. Случай
2026-12-15: install прошёл «зелёным», канал не появился (плагин был отключён
переименованием в `index.ts.disabled`; install этого не замечал, канал создаёт только
плагин — неоткуда было взяться).

## Решение (вариант A, выбран 15.12)

- `scripts/ensure-watch-channel.mjs` — `ensure` создаёт канал `OpenCode Watch <host>`
  CLI-командой `chats create` и дописывает `watchChatId` в `state.json` (чужие поля
  сохраняет); `greet` шлёт приветствие с SELF_PREFIX. Идемпотентен: канал есть — ничего
  не делает.
- install.ps1: 11 шагов → 13. Новые: «Проверяем файлы часового» (чинит `index.ts.disabled`,
  отсутствует `index.ts` — Fail) и «Создаём канал часового» (сразу после QR, `-Check`
  только смотрит). Ожидание после регистрации проверяет подключение к каналу
  (`watchChatId` + живой замок / строки лога), после него — приветствие в свежий канал.
- Плагин: перед созданием канала перечитывает `watchChatId` с диска
  (`pickWatchChatId` в `core.mjs`) — гонка «установщик создал канал, живой экземпляр
  помнит null» больше не плодит второй канал.

## Проверки

- `node --test tests/express-watch/*.test.mjs` — 35/35 (новые 9 — TDD, краснели до реализации).
- `install.ps1 -Check` — 13/13 зелёный (живьём, канал существующий).
- `ensure` на живом состоянии → `{created:false,id:4c1f…}`, exit 0; `greet` без состояния →
  exit 1 с причиной.
- Полная цепочка «чистый ПК → install → свежий канал» — за пользователем (приёмка AC-A на
  чистой машине, как в WATCH-INSTALL).

## Файлы

`scripts/ensure-watch-channel.mjs`, `tests/express-watch/watch-channel.test.mjs`,
`install.ps1`, `.opencode/plugins/express-watch/{core.mjs,index.ts}`, `README.md`,
`docs/onboarding-new-pc.md`.
