# WATCH-EXPRESS-ADDONS — журнал работ
Updated: 2026-15.12 (ночь)
Workspace: C:\.ai-dev\eXpressBot (ветка feat/watch-express) + форк tools/express-cli (свой git, main)
Инструкция: spec.md (принята), plan.md (native/executing-plans). SDD-ledger: `.superpowers/sdd/plan-WATCH-EXPRESS-ADDONS/progress.md`

## Сделано
- [fork 9e9bf9a] Task 1: `chats create` + `createChatViaWebSocket`/`buildChatNewPayload` (тесты chat-new.test.ts; живьём канал probe создан)
- [fork e2fa6b6] Task 2: QR-страница с кликабельной file:// ссылкой (`qrPageHtml`)
- [fork 1c764f3] Task 2.5: `balanceFences` в `buildTextPayload` (все исходящие text докрывают fenced-блок)
- [main 29496de] spec + plan
- [main 0be39bc] Task 3: ядро — `/stop` `/start`, `⚡ **OpenCode:** `, isSelf-толерантность, dedupe, nextDelay 10/40с, machineTag
- [main 2064c0c] Task 4: плагин — префикс везде, adaptive setTimeout-цепочка, дедуп seen, правило fenced в execPrompt
- [main efdf8a2] Task 5: авто-канал `OpenCode Watch <host>` + watchChatId-state + QR-режим (spawnQr, toast со ссылкой) + scripts/qr-rehearsal.mjs ([OK] живьём)
- [main ...] Task 6: README, команда /express-watch синхронизирована (усилен запрет двойного слежения), spike-каналы помечены «не использовать» (53a2b0f4…06f2, ed3c7b04…1099)

## Осталось (приёмка, требует пользователя)
1. `opencode service restart` (AC6 прошлой фазы + загрузка нового плагина — сейчас сервис на старом коде/мёртвом плагине).
2. AC-D: переименовать/удалить state.json плагина → рестарт → создать канал «OpenCode Watch <host>», переезд, уведомление в Ai-Coordinator; повторный рестарт — канал не дублируется.
3. AC-A/B/F/G: с телефона — `/stop` (жирный ответ) → `СТОРОЖ СТОП` игнор → `/start` → команда «покажи git log -3» (один ответ, fenced-блок) → метки watch.log 10/40с.
4. AC-C — по первому естественному «нет токена» (или после `auth logout`, решать пользователю; репетиция уже [OK]).
5. ~~Финальное ревью~~ СДЕЛАНО (DeepSeek V4 Pro, пакет c553152..e5d527b + коммиты форка): вердикт «with fixes»; Critical (QR-секрет в watch.log) и 3 Important (TOCTOU лока, несвежий state, шум QR-режима) исправлены 7674e7e + форк 336a05b, тесты RED→GREEN (мейн 14/14, форк 118/118). Миноры — в ledger (deferred).

## Проблемы и решения
- Отправка на НЕСУЩЕСТВУЮЩИ chat_id возвращает sync_id, но сообщение не находимо (серверное поведение, проверено на опечатке …06f6) | принято, не наша код-ошибка
- state.json правился вручную (снятие паузы по «/start» в сессии) — сервис перезапишет своё состояние; после рестарта актуально состояние файла | закрыто рестартом
- Тест-кейс nextDelay в плане был арифметически неверен — поправлен (роллинг в ledger) | closed
