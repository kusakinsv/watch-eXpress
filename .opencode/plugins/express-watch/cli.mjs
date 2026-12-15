import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync, statSync, mkdirSync, renameSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export const CLI_ENTRY = fileURLToPath(new URL('../../../tools/express-cli/dist/index.js', import.meta.url));
export const STORE_PATH = join(process.env.APPDATA ?? '', 'express-cli-nodejs', 'Config', 'config.json');

export function resolveDataDir(env) {
  const e = env ?? process.env;
  if (e.EXPRESS_WATCH_DATA_DIR) return e.EXPRESS_WATCH_DATA_DIR;
  return e.LOCALAPPDATA ? join(e.LOCALAPPDATA, 'express-watch') : '';
}

export const DATA_DIR = resolveDataDir(process.env);
const RUNTIME_FILES = ['state.json', 'watch.log', 'watch.lock'];

export function migrateLegacyFiles(pluginDir, dataDir) {
  if (!pluginDir || !dataDir || pluginDir === dataDir) return [];
  try { mkdirSync(dataDir, { recursive: true }); } catch {}
  const moved = [];
  for (const f of RUNTIME_FILES) {
    const from = join(pluginDir, f);
    const to = join(dataDir, f);
    try {
      if (existsSync(from) && !existsSync(to)) { renameSync(from, to); moved.push(f); }
    } catch {}
  }
  return moved;
}

export function runCli(args, timeoutMs = 30_000, entry = CLI_ENTRY) {
  return new Promise((resolve) => {
    let child;
    try {
      // process.execPath inside the OpenCode service is opencode.exe (Bun bundle), NOT node —
      // spawning it runs the opencode CLI with our args as its own flags. Use PATH 'node' (14.12.2026).
      child = spawn('node', entry === null ? args : [entry, ...args], {
        env: { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : '') + '--use-system-ca' },
      });
    } catch (e) {
      resolve({ ok: false, stdout: '', stderr: String(e), code: -1 });
      return;
    }
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr, code });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      finish(-2);
    }, timeoutMs);
    timer.unref?.();
    child.stdout?.on('data', (d) => (stdout += d));
    child.stderr?.on('data', (d) => (stderr += d));
    child.on('error', (e) => { stderr += String(e); finish(-1); });
    child.on('close', (code) => finish(code));
  });
}

export function tokenExpiresMs(storePath = STORE_PATH) {
  try {
    const raw = JSON.parse(readFileSync(storePath, 'utf8'));
    const v = raw?.tokenExpiresAt;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    const t = Date.parse(v ?? '');
    return Number.isNaN(t) ? null : t;
  } catch {
    return null;
  }
}

export function toast(title, text) {
  try {
    const esc = (s) => String(s).replace(/['"`$;]/g, '');
    const ps =
      "Add-Type -AssemblyName System.Windows.Forms;" +
      `$n=New-Object System.Windows.Forms.NotifyIcon;$n.Icon=[System.Drawing.SystemIcons]::Information;$n.Visible=$true;` +
      `$n.BalloonTipTitle='${esc(title)}';$n.BalloonTipText='${esc(text)}';$n.ShowBalloonTip(5000);` +
      'Start-Sleep 6;$n.Visible=$false;$n.Dispose()';
    const c = spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', ps], { stdio: 'ignore' });
    c.on('error', () => {});
    c.unref();
  } catch {}
}

export function logLine(file, line) {
  try {
    appendFileSync(file, new Date().toISOString() + ' ' + line + '\n');
  } catch {}
}

/**
 * Атомарный захват lock-файла: wx-создание; иначе — только stale-перехват с
 * перечиткой (победитель ровно один: проигравший увидит в файле чужой токен).
 */
export function tryClaimLock(lockFile, token, nowMs, staleMs) {
  try {
    writeFileSync(lockFile, token, { flag: 'wx' });
    return true;
  } catch {}
  try {
    if (nowMs - statSync(lockFile).mtimeMs <= staleMs) return false;
    writeFileSync(lockFile, token);
    return readFileSync(lockFile, 'utf8') === token;
  } catch {
    return false;
  }
}

/** Перечитать state.json в живой объект (после захвата замка). Битый/отсутствующий
 *  файл — false, текущие поля сохранены. */
export function reloadState(state, path) {
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    Object.assign(state, {
      seen: Array.isArray(raw.seen) ? raw.seen : state.seen,
      paused: raw.paused === true,
      baseline: raw.baseline === true,
      lastToastAt: typeof raw.lastToastAt === 'number' ? raw.lastToastAt : state.lastToastAt,
      lastActivityAt: typeof raw.lastActivityAt === 'number' ? raw.lastActivityAt : state.lastActivityAt,
      watchChatId: typeof raw.watchChatId === 'string' && raw.watchChatId ? raw.watchChatId : null,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Long-running spawn of `auth qr` without runCli's 30s kill (QR long-poll needs minutes).
 * stdout/stderr stream into onLog; process exit reported via onExit.
 */
export function spawnQr(onLog, onExit, entry = CLI_ENTRY) {
  let child;
  try {
    child = spawn('node', [entry, 'auth', 'qr'], {
      env: { ...process.env, NODE_OPTIONS: (process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : '') + '--use-system-ca' },
    });
  } catch (e) {
    onExit(-1);
    return { kill() {} };
  }
  child.stdout?.on('data', (d) => onLog(String(d)));
  child.stderr?.on('data', (d) => onLog(String(d)));
  child.on('error', (e) => { onLog('spawnQr error: ' + e); onExit(-1); });
  child.on('close', (code) => onExit(code ?? -1));
  return { kill() { try { child.kill(); } catch {} } };
}
