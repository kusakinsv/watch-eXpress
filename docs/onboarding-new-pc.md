# Подключение сторожа на новом компьютере

**Пререквизиты**
1. Node.js ≥ 22 (`node -v`; форк CLI использует нативный WebSocket).
2. OpenCode (та же версия, что на рабочей машине) и Git.
3. Корпоративный корневой сертификат в «Доверенные корневые центры сертификации» Windows
   (CLI/MCP работают с `NODE_OPTIONS=--use-system-ca`).
4. Телефон с приложением eXpress в ТОМ ЖЕ аккаунте, что на старом ПК.

**1. Перенос проекта.** Remote нет — папка `C:\.ai-dev\eXpressBot` копируется целиком,
включая `.opencode` и `tools\express-cli` (форк — отдельный git; ветка feat/watch-express).
`node_modules` не копировать. Вариант «через git» — завести remote для обоих репо.

**2. Сборка форка:**
```
cd C:\.ai-dev\eXpressBot\tools\express-cli
npm install
npm run build
```

**3. opencode.json:** абсолютный путь `C:\.ai-dev\eXpressBot\tools\express-cli\dist\index.js`
в MCP `express` — поправить, если проект лежит в другой папке.

**4. Конфиг CLI** — `%APPDATA%\express-cli-nodejs\Config\config.json`:
```json
{ "config": { "host": "express.ibs.ru", "ets_host": "ru.public.express", "web_origin": "https://express.ibs.ru", "qr_register_ets": true } }
```
Токена нет — получит через QR.

**5. Запуск:** `cd C:\.ai-dev\eXpressBot && opencode service start` (или открыть OpenCode
в проекте). Нет токена → сторож откроет HTML с QR (ссылка в toast/watch.log, повтор ≤2 мин);
сканировать приложением телефона. Вручную:
`$env:NODE_OPTIONS='--use-system-ca'; node tools\express-cli\dist\index.js auth qr`.
После скана: авто-создание канала `OpenCode Watch <hostname>`, «часовой активен» в нём,
«часовой переехал в канал …» в Ai-Coordinator.

**6. Проверка с телефона (в новом канале):** `Привет` (жирный ответ) → `/stop` →
`/start` → «покажи git log -3» (fenced-блок).

**Подводные камни**
- НЕ переносить с старого ПК `%APPDATA%\express-cli-nodejs` и
  `.opencode\plugins\express-watch\{state.json,watch.log,watch.lock}` — свой QR-логин
  и свой state на каждую машину, иначе дубли команд.
- Общий аккаунт: у каждой машины свой канал; Ai-Coordinator — только уведомления.
- Сторож живёт, пока поднят OpenCode-сервис (после перезагрузки — `opencode service start`
  или Scheduled Task на логин).
- Интерактивный `/express-watch` вместе со сторожем не запускать (двойное исполнение).
- Токен 8 ч, авторефреш; при потере цепочки сторож сам покажет новый QR.
