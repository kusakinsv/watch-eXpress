# WATCH-SESSION-CONTROL — пауза/возобновление в сессии + один часовой на машину

## Симптом (15.12)

В канале `OpenCode Watch SKusakin` (`21d328ae-…`): `/stop` (`10:23:56`) →
«⚡ **OpenCode:** слежение остановлено» (`10:24:00`); `/start` (`10:24:03`) → СНОВА
«слежение остановлено» (`10:24:06`); затем «Следишь?» (`10:24:42`) и `/start` (`10:24:54`)
остались без ответа.

## Факты (экспорт сессий `opencode session export`, `chats messages list`)

- Канал служили ДВЕ сессии-часовых:
  - `ses_d8735570…` «Часовой eXpress в сессии» — с `08:21:17`;
  - `ses_d86cdec4…` «Часовой eXpress: вход и дежурство» — с `10:14:28`, взяла свой baseline
    (9 сообщений) и тоже дежурила.
  Следствие — дубли: «Сколько задач висит в todo?» (`10:18:34`) получил два разных ответа
  (про Jira в `10:19:23` и про TODO в репо в `10:20:43–50`), «Ты тут?» отвечали обе.
- Второе «слежение остановлено» (`10:24:06`) — ответ `ses_d8735570…` на `/stop`: её поллюс
  `10:24:03.380` (за 0.4 с до `/start`) ещё видел `/stop`. Обе сессии на `/stop` вышли из
  цикла; `/start` стало принимать некому.
- Кода выхода из чатов/страниц нет; `watch.lock` сессия не брала (файла не было), брал только
  плагин — а он выключен (`EXPRESS_WATCH_ENABLE` не задан, watch.log «background watch off»).

## Причины

1. Нет исключения второго сессионного часового (замок был только у плагина).
2. `/stop` в сессии завершал дежурство, а ветка `/start` в команде существовала — после выхода
   её некому было обработать (у плагина `/stop` — пауза, поэтому там она рабочая).

## Что сделано (решения пользователя: «A — пауза до /start» + «общий watch.lock»)

- `scripts/watch-session.mjs`:
  - `watch.lock` в каталоге данных, общий с плагином; токен сессии `session:<OPENCODE_SESSION_ID>`
    (без env — `session:manual`). `claimWatcherLock` (свой замок освежает, чужой свежий →
    `{acquired:false, by, id, ageMs}`, протухший → перехват), `touchWatcherLock`,
    `releaseWatcherLock` (только свой), `lockHolder` (session/background).
  - Протухание: `session:`-замок 10 мин (`SESSION_LOCK_STALE_MS=600000`), фоновый 150 с —
    сессия может думать над командой минутами.
  - CLI: `start` добавляет `watcher` и `blocked`; новые `heartbeat` (`{ok}`, exit 1 при
    потере замка) и `stop` (`{released}`).
- `.opencode/plugins/express-watch/index.ts`: `lockStaleMs()` — для замка с префиксом
  `session:` берёт 10 мин, иначе прежние 150 с (живую сессию плагин не отбирает; пока сессия
  держит замок, фон молчит).
- `.opencode/command/watch-express.md`: `watcher=false/blocked` → сообщить и не дежурить;
  цикл начинается с `heartbeat`; `/stop` → «часовой на паузе» (цикл продолжается, обычные
  команды гасятся и кладутся в PROCESSED), `/start` → «часовой активен»; выход — только
  стоп-слова в сессии → `watch-session.mjs stop` + `resume`.
- README: «Как пользоваться», шаги команды, «Известные особенности» (один часовой на машину).

## Проверки

- `node --test "tests/express-watch/*.test.mjs"` — **61/61** (было 52; новые: sessionToken,
  lockHolder, claim (свободен/свой/чужая сессия/протухание session- и background-замка),
  touch, release, строки команды и плагина). До правок те же тесты красные (нет экспортов,
  в HEAD-команде было «слежение остановлено» и не было `heartbeat`/`blocked`, в плагине не было
  `SESSION_LOCK_STALE_MS`).
- Живьём:
  - `watch-session.mjs start` → `watcher:true`, `watch.lock` = `session:ses_d874…`;
  - `OPENCODE_SESSION_ID=ses_other_fake` `start` → `watcher:false`,
    `blocked:{by:"session", id:"ses_d874…", ageMs:1403}`, замок не тронут;
  - `heartbeat` → `{"ok":true}`; `stop` → `{"released":true}`, файл удалён.
- После проверки замок снят: часового сейчас нет, нужно `/watch-express` в ОДНОЙ сессии.
