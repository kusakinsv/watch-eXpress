# WATCH-EXPRESS — журнал работ
Updated: 2026-12-15 (вечер, ПАУЗА до завтра)
Workspace: C:\.ai-dev\eXpressBot (ветка **feat/watch-express**, не в main)
Инструкция: нет формальных; архитектурное указание — оформить как плагин/расширение OpenCode
Материалы: statement.md, spec.md (принята), plan.md (исполняется), ../AUTH-EXPRESS/ (фаза 1)
Исполнение: native (executing-plans). SDD-ledger: `.superpowers/sdd/plan/progress.md`
(gitignored; при compaction/потере контекста — читать его и git log, задачи 1–4 помечены complete).

## Состояние: код ГОТОВ и работает живьём; остались финальное ревью + 2 шага приёмки

## Сделано
- [2026-12-15] этапы 1–3: brainstorming (AC1–AC7, форма=плагин), spec.md (принята), plan.md
- [2026-12-15] Task 1 (98989fe): ядро `core.mjs` + тесты (node --test, 5 шт)
- [2026-12-15] Task 2 (b2b7d6c): эффект-слой `cli.mjs` (spawn CLI — ВАЖНО: process.execPath
  в сервисе = opencode.exe, спавним PATH 'node'; tokenExpiresAt в сторе = epoch числом)
- [2026-12-15] Task 3 (168c092): плагин `index.ts` — цикл 60 с, lock-файл с heartbeat
  (150 s stale-takeover; globalThis между контекстами не общий, cleanup при хот-релоде
  не всегда), сериализация по durable events session.execution.succeeded/failed/interrupted
  (prompt() НЕ блокирует до конца!), OFFLINE+toast, очередь 1+5. Spike S4 закрыт (плагин
  грузится хот-релоадом, v2.5.1), S3 закрыт (permission не запрашивались, 3+ реальные
  команды отвечены в канале за 27–43 с)
- [2026-12-15] Task 4 (40a3938): scripts/watch-smoke.mjs (OK: poll=16...), README раздел
  «Сторож без открытой сессии», пометка в .opencode/command/express-watch.md
- [2026-12-15] Task 5 шаг 1 (AC7) ПРОВЕРЕН ЖИВОМ: СТОП → пауза глушит команды; найден и
  исправлен баг: control-фразы подавлялись паузой (СТАРТ не работал) — фикс 9c38e77,
  возобновление подтверждено в канале («сторож активен», «Привет от сторожа 👋»)
- [2026-12-15] таймаут-путь очереди проверен принудительно (EXEC_TIMEOUT=1000 →
  «exec timeout, releasing queue»; константа возвращена 900_000)

## Остановлено на вечере (по просьбе пользователя)
- Финальное ревью ветки ОЛОЖЕНО на завтра: ревьюер (DeepSeek V4 Pro) прерван. Готовый
  промпт для повторного диспатча: `.superpowers/sdd/plan/reviewer-prompt-2026-12-15.md`,
  пакет диффа: `.superpowers/sdd/plan/review-c553152..9c38e77.diff` (пересоздать если
  появятся новые коммиты: review-package docs/tasks/WATCH-EXPRESS/plan.md c553152 HEAD)

## Осталось (завтра, по порядку)
1. Финальное ревью (промпт выше, модель deepseek/deepseek-v4-pro; пакет пересоздать при
   новых коммитах). Критичное/важное — чинить с RED→GREEN, миноры в ledger.
2. Task 5 шаг 2 (AC6): `opencode service restart` (ДЕЛАЕТ ПОЛЬЗОВАТЕЛЬ — рвёт сессию)
   сразу после исполненной команды → дубля ответа нет.
3. Task 5 шаг 3 (AC1/S1): закрыть ВСЕ терминалы OpenCode, ~15 мин, команда с телефона →
   ответ есть. Если сервис помер — план Б: Scheduled Task на логин `opencode service start`
   (решение пользователя; форма плагина сохраняется).
4. Task 5 шаг 4 (AC5): наблюдательно при первом естественном 401 (toast + «сторож вернулся»).
5. Итоги сюда + ledger; finishing-a-development-branch (слияние feat/watch-express → main
   — с согласия пользователя; push нет, remote нет).

## Проблемы и решения
- Пауза была необратима (control-фразы гасились до dispatch) → воспроизведено живьём,
  исправлено 9c38e77, проверено в канале | closed
- ctx.session.prompt не блокирует → сериализация через durable events | closed (ruling в ledger)
- process.execPath ≠ node в сервисе → runCli спавнит 'node' из PATH | closed (ruling)
- Spike S4/S3 → закрыты живьём (см. Сделано) | closed
- S1 живучесть сервиса после закрытия всех клиентов → завтра шаг 3 | open
- WS-конфликт с десктопом не усугубляется (сторож REST-поллюс, своих WS нет) | принято AC3
