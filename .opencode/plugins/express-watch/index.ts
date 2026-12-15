import { Plugin } from "@opencode/plugin";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { hostname } from "node:os";
import { needsRefresh, parseControl, selectNew, unansweredAfterLastSelf, isSelfMessage, dedupe, nextDelay, machineTag, pickRawState, pickWatchChatId, SELF_PREFIX } from "./core.mjs";
import { logLine, runCli, toast, tokenExpiresMs, tryClaimLock, reloadState, readJsonSafe, DATA_DIR } from "./cli.mjs";

const CHAT_ID = "5a4d0ed5-28e5-52a1-a3dd-e76e343fbe9f"; // канал по умолчанию до переезда (фолбэк)
const EXEC_TIMEOUT_MS = 900_000;
const REFRESH_MARGIN_MS = 3_600_000;
const TOAST_COOLDOWN_MS = 3_600_000;
const MAX_SEEN = 500;
const MAX_BACKLOG = 5;

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const PLUGIN_DIR = fileURLToPath(new URL(".", import.meta.url));
const DIR = DATA_DIR || PLUGIN_DIR;
try { mkdirSync(DIR, { recursive: true }); } catch {}
const LOG = join(DIR, "watch.log");
const STATE = join(DIR, "state.json");

interface WatchState {
  seen: string[];
  paused: boolean;
  baseline: boolean;
  lastToastAt: number;
  lastActivityAt: number;
  watchChatId: string | null;
}

const LEGACY_STATE = join(PLUGIN_DIR, "state.json");
let legacyWarned = false;

function readState(): WatchState {
  // Каталог данных — единственный, куда пишем. Если там ещё пусто, а рядом с плагином
  // лежит state.json прошлых версий, читаем его (не переносим: при хот-релодеде старый
  // инстанс держит файл открытым, и перенос гонит состояние в ноль — см. 15.12.2026).
  const legacy = DATA_DIR ? readJsonSafe(LEGACY_STATE) : null;
  const raw = pickRawState(readJsonSafe(STATE), legacy);
  if (raw && legacy && raw === legacy && DATA_DIR && !legacyWarned) {
    legacyWarned = true;
    logLine(LOG, "state read from legacy plugin dir file (перенос делает install.ps1)");
  }
  if (!raw) {
    return { seen: [], paused: false, baseline: false, lastToastAt: 0, lastActivityAt: 0, watchChatId: null };
  }
  return {
    seen: Array.isArray(raw.seen) ? raw.seen : [],
    paused: raw.paused === true,
    baseline: raw.baseline === true,
    lastToastAt: typeof raw.lastToastAt === "number" ? raw.lastToastAt : 0,
    lastActivityAt: typeof raw.lastActivityAt === "number" ? raw.lastActivityAt : 0,
    watchChatId: typeof raw.watchChatId === "string" && raw.watchChatId ? raw.watchChatId : null,
  };
}

function saveState(s: WatchState): void {
  try {
    writeFileSync(STATE, JSON.stringify(s));
  } catch (e) {
    logLine(LOG, "state save failed: " + e);
  }
}

function execPrompt(cmd: string, chatId: string): string {
  return (
    "Ты — исполнитель одной команды из мессенджера eXpress, канал часового OpenCode " +
    `(chat_id ${chatId}). Выполни команду и отправь ОДИН итоговый ответ в этот канал ` +
    "инструментом express send_message, начиная его с «" + SELF_PREFIX + "». Не следи за каналом " +
    "(никаких wait_for_messages/циклов/слежения), ждущих инструментов не вызывай. Команда " +
    "деструктивная или неоднозначная — не выполняй, а отправь в канал запрос уточнения. " +
    "Оформление ответа: код, диффы и логи оборачивай в ЗАКРЫТЫЕ fenced-блоки (тройные кавычки " +
    "открывать и закрывать); одиночные `бэктики` и код отступами не применять — eXpress их не " +
    "отображает; **жирный** и _курсив_ допустимы. " +
    `Команда: """${cmd}"""`
  );
}

// The service loads this plugin into several contexts (globalThis not shared) and may
// hot-reload WITHOUT running cleanup, so the singleton is a lock file refreshed by the
// holder every tick (heartbeat). A dead holder's lock goes stale in ~2.5 min and any
// idle instance takes it over on its next tick.
const LOCK = join(DIR, "watch.lock");
const LOCK_STALE_MS = 150_000;
// Сессия-часовой (watch-session.mjs) держит тот же замок с токеном `session:<id>` и продлевает
// его раз в LLM-круг (~60 с, а на длинной команде — минуты): такой замок протухает через 10 мин.
const SESSION_LOCK_STALE_MS = 600_000;
const lockStaleMs = (): number => {
  try {
    return readFileSync(LOCK, "utf8").startsWith("session:") ? SESSION_LOCK_STALE_MS : LOCK_STALE_MS;
  } catch {
    return LOCK_STALE_MS;
  }
};

export default Plugin.define({
  id: "express-watch",
  async setup(ctx: any) {
    // Фоновое дежурство — опционально и по умолчанию ВЫКЛЮЧЕНО: штатный часовой —
    // сессия, запустившая /watch-express (иначе плагин и сессия исполнят команду дважды).
    // Включается переменной окружения EXPRESS_WATCH_ENABLE=1 в процессе OpenCode-сервиса.
    if (process.env.EXPRESS_WATCH_ENABLE !== "1") {
      logLine(LOG, "background watch off — дежурит сессия /watch-express (включить фон: EXPRESS_WATCH_ENABLE=1)");
      return () => {};
    }
    const state = readState();
    let lockToken: string | null = null;
    const tryAcquire = (): void => {
      const token = `${process.pid}-${Math.random().toString(36).slice(2)}`;
      if (tryClaimLock(LOCK, token, Date.now(), lockStaleMs())) {
        lockToken = token;
        logLine(LOG, "lock acquired");
        // stale-takeover: предыдущий держатель мог продвинуть seen/watchChatId — берём его состояние
        if (reloadState(state, STATE)) logLine(LOG, "state reloaded on claim");
      }
    };
    const releaseLock = (): void => {
      if (!lockToken) return;
      try {
        if (readFileSync(LOCK, "utf8") === lockToken) unlinkSync(LOCK);
      } catch {}
      lockToken = null;
    };
    logLine(LOG, `loaded v${ctx?.app?.version ?? "?"} root=${ROOT}`);

    let offline = false;
    let failN = 0;
    let running = false;
    const backlog: string[] = [];
    let execBusy = false;

    const chat = () => state.watchChatId ?? CHAT_ID;
    const send = (text: string) => {
      state.lastActivityAt = Date.now();
      saveState(state);
      return runCli(["send", "message", chat(), SELF_PREFIX + text]);
    };

    // prompt() resolves as soon as the prompt is ACCEPTED, not when the agent finishes
    // (observed 14.12). True completion = durable execution event for our session.
    function waitForEnd(sid: string): Promise<string> {
      return new Promise((resolve) => {
        (async () => {
          try {
            for await (const ev of ctx.event.subscribe({
              types: ["session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"],
            })) {
              if (JSON.stringify(ev ?? "").includes(sid)) {
                resolve(String((ev as any)?.type ?? "ended"));
                return;
              }
            }
          } catch (e) {
            logLine(LOG, "event subscription ended: " + e);
            resolve("sub-error");
          }
        })().catch(() => resolve("sub-error"));
      });
    }

    async function pumpQueue(): Promise<void> {
      if (execBusy) return;
      const cmd = backlog.shift();
      if (cmd === undefined) return;
      execBusy = true;
      try {
        const s: any = await ctx.session.create({ location: { directory: ROOT } });
        logLine(LOG, `exec start session=${s?.id ?? "?"} cmd=${JSON.stringify(cmd.slice(0, 120))}`);
        const ended = waitForEnd(String(s?.id ?? ""));
        await ctx.session.prompt({ sessionID: s.id, text: execPrompt(cmd, chat()) });
        const timeout = new Promise<"timeout">((res) => setTimeout(() => res("timeout"), EXEC_TIMEOUT_MS));
        const raced = await Promise.race([ended, timeout]);
        logLine(LOG, `exec ${raced} session=${s?.id ?? "?"}`);
        if (raced === "timeout") logLine(LOG, "exec timeout, releasing queue");
      } catch (e) {
        logLine(LOG, "exec error: " + e);
      } finally {
        execBusy = false;
        void pumpQueue();
      }
    }

    async function tick(): Promise<void> {
      if (running) return;
      running = true;
      try {
        if (!lockToken) {
          tryAcquire();
          if (!lockToken) return;
        } else {
          try {
            writeFileSync(LOCK, lockToken);
          } catch {
            lockToken = null;
            return;
          }
        }
        const exp = tokenExpiresMs();
        if (exp == null || exp < Date.now()) {
          // QR просит только /watch-express в сессии проекта — плагин страницу не плодит.
          if (Date.now() - state.lastToastAt > TOAST_COOLDOWN_MS) {
            state.lastToastAt = Date.now();
            saveState(state);
            logLine(LOG, "no valid token: открой проект в OpenCode и выполни /watch-express");
            toast("eXpress watch", "Сессия eXpress истекла — выполни /watch-express в сессии проекта");
          }
          return;
        }
        if (needsRefresh(tokenExpiresMs(), Date.now(), REFRESH_MARGIN_MS)) {
          const r = await runCli(["auth", "refresh"]);
          logLine(LOG, "auth refresh code=" + r.code + (r.ok ? "" : " " + (r.stderr || r.stdout).slice(0, 200)));
        }
        const poll = await runCli(["messages", "list", chat(), "-n", "50", "-o", "json"]);
        let msgs: any[] | null = null;
        if (poll.ok) {
          try {
            const parsed = JSON.parse(poll.stdout);
            if (Array.isArray(parsed)) msgs = parsed.slice().reverse();
          } catch {}
        }
        if (!msgs) {
          failN++;
          const blob = (poll.stdout + poll.stderr).toLowerCase();
          if (!offline && (blob.includes("401") || blob.includes("unauthorized") || blob.includes("invalid token"))) {
            offline = true;
            logLine(LOG, "OFFLINE: auth rejected by server");
            if (Date.now() - state.lastToastAt > TOAST_COOLDOWN_MS) {
              state.lastToastAt = Date.now();
              saveState(state);
              toast("eXpress watch", "Сессия истекла — нужен QR-скан: auth qr");
            }
          } else if (!offline && failN === 1) {
            logLine(LOG, `poll failed: code=${poll.code} err=${(poll.stderr || poll.stdout).slice(0, 300)}`);
          }
          return;
        }
        if (offline || failN > 0) {
          const wasOffline = offline;
          offline = false;
          failN = 0;
          logLine(LOG, "ONLINE");
          if (wasOffline) void send("часовой вернулся");
        }
        if (!state.watchChatId) {
          // Гонка с установкой: install.ps1 мог создать канал, пока этот экземпляр держал
          // в памяти null. Сначала перечитаем диск — иначе завели бы второй канал.
          const adopted = pickWatchChatId(state.watchChatId, readJsonSafe(STATE));
          if (adopted) {
            state.watchChatId = adopted;
            saveState(state);
            logLine(LOG, "watch channel adopted from state file: " + adopted);
          }
        }
        if (!state.watchChatId) {
          // Состояние потеряно — ищем канал по точному имени в самом eXpress, второй не заводим.
          const tagName = "OpenCode Watch " + machineTag(hostname());
          const fr = await runCli(["chats", "find", tagName, "--type", "channel", "-o", "json"]);
          if (fr.ok) {
            try {
              const list = JSON.parse(fr.stdout);
              const want = tagName.trim().toLowerCase();
              const hit = Array.isArray(list) ? list.find((c: any) => typeof c?.name === "string" && c.name.trim().toLowerCase() === want && typeof c?.group_chat_id === "string" && c.group_chat_id) : null;
              if (hit) {
                state.watchChatId = hit.group_chat_id;
                saveState(state);
                logLine(LOG, "watch channel adopted from eXpress: " + tagName + " " + hit.group_chat_id);
              }
            } catch {}
          }
        }
        if (!state.watchChatId) {
          const tag = machineTag(hostname());
          const name = "OpenCode Watch " + tag;
          const cr = await runCli(["chats", "create", name, "--type", "channel", "-o", "json"]);
          let newId: string | null = null;
          if (cr.ok) {
            try {
              const j = JSON.parse(cr.stdout);
              if (j && typeof j.group_chat_id === "string") newId = j.group_chat_id;
            } catch {}
          }
          if (!newId) {
            logLine(LOG, "channel create failed: code=" + cr.code + " " + (cr.stderr || cr.stdout).slice(0, 200));
            return;
          }
          state.watchChatId = newId;
          saveState(state);
          logLine(LOG, "watch channel created: " + name + " " + newId);
          void runCli(["send", "message", CHAT_ID, SELF_PREFIX + "часовой переехал в канал " + name + " — пиши туда"]);
          void send("часовой активен");
        }
        if (!state.baseline) {
          const plan = unansweredAfterLastSelf(msgs);
          state.seen = dedupe([...state.seen, ...plan.baseline]).slice(-MAX_SEEN);
          state.baseline = true;
          saveState(state);
          logLine(LOG, `baseline recorded: ${plan.baseline.length} msgs, pending after last self: ${plan.pending.length}`);
        }
        const fresh = selectNew(msgs, state.seen);
        state.seen = dedupe([...state.seen, ...msgs.map((m) => m.sync_id)]).slice(-MAX_SEEN);
        saveState(state);
        for (const m of fresh) {
          const control = parseControl(m.body);
          if (control === "stop") {
            state.paused = true;
            saveState(state);
            void send("часовой на паузе");
            continue;
          }
          if (control === "start") {
            state.paused = false;
            saveState(state);
            void send("часовой активен");
            continue;
          }
          if (state.paused) { void send("часовой на паузе"); continue; } // команды во время паузы не исполняются, control — выше
          if (backlog.length >= MAX_BACKLOG) {
            void send("занят, подожди");
            continue;
          }
          state.lastActivityAt = Date.now();
          saveState(state);
          backlog.push(m.body.trim());
          void pumpQueue();
        }
        if (!fresh.length && msgs.length > 0 && !isSelfMessage(msgs[msgs.length - 1])) void send("часовой на месте");
      } catch (e) {
        logLine(LOG, "tick error: " + e);
      } finally {
        running = false;
      }
    }

    // Self-rescheduling chain (no setInterval): the delay adapts — active window after the
    // last command/reply vs. idle. Exactly one pending timer per context.
    let timer: any;
    const arm = (): void => {
      timer = setTimeout(() => void tick().finally(arm), nextDelay(Date.now(), state.lastActivityAt));
    };
    void tick().finally(arm);
    return () => {
      clearTimeout(timer);
      releaseLock();
      logLine(LOG, "unloaded (lock released)");
    };
  },
});
