# WATCH-EXPRESS — журнал работ
Updated: 2026-12-15
Workspace: C:\.ai-dev\eXpressBot
Инструкция: нет формальных; архитектурное указание — оформить как плагин/расширение OpenCode
Материалы: statement.md, spec.md, ../AUTH-EXPRESS/ (закрытая фаза 1)

## Сделано
- [2026-12-15] карта: WATCH-EXPRESS=eXpressBot; постановка первичная `statement.md`
- [2026-12-15] **этап 1 (brainstorming) закрыт**: rulings — форма = плагин OpenCode
  (указание пользователя), цикл 60 с, scope «только команды»; цель и AC1–AC7 в
  statement.md
- [2026-12-15] разведка OpenCode V2: server-плагины из `.opencode/plugins/` загружает
  фоновый сервис (v2.4.5, порт 28894); ctx = серверный клиент (session.create/prompt,
  storage, события) — architectura подтверждена документацией
- [2026-12-15] **этап 2: `spec.md`** (компоненты, состояние в ctx.storage, OFFLINE-режим
  с toast, спики S1–S4, план приёмки по AC) — на согласование пользователю

## Проблемы и решения
- Объём фазы 2 не задан детально → закрыт этапами 1–2 (вопросы заданы, ответы в rulings) | closed
- Сервис OpenCode может завершаться по idle (риск AC1) → spike S1; план Б — Scheduled
  Task `opencode service start` на логин (форма плагина сохраняется) | open (решение после S1)
- Permissions headless-сессии могут требовать интерактива → spike S3 | open

## Следующие шаги
- Согласовать spec.md с пользователем → этап 3 plan.md (writing-plans)
- Выполнить спики S1 (живучесть сервиса) и S4 (smoke плагина) первыми задачами плана
