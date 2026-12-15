import { createHash } from 'node:crypto';

export const SELF_PREFIX = '⚡ **OpenCode:** ';
export const POLL_ACTIVE_MS = 10_000;
export const POLL_IDLE_MS = 40_000;
export const ACTIVE_WINDOW_MS = 300_000;

export function isSelf(body) {
  if (typeof body !== 'string') return false;
  const norm = body.trim().toLowerCase().replaceAll('*', '');
  return norm.startsWith('⚡ opencode:');
}

export function messageBody(m) {
  if (typeof m?.body === 'string') return m.body;
  if (typeof m?.message === 'string') return m.message;
  return '';
}

export function isSelfMessage(m) {
  return isSelf(messageBody(m));
}

/** Хронологический список (старые → новые): всё до последнего сообщения часового включительно —
 *  baseline, непустые чужие сообщения после него — pending (без ответа). */
export function unansweredAfterLastSelf(messages) {
  const list = Array.isArray(messages) ? messages : [];
  let lastSelf = -1;
  for (let i = 0; i < list.length; i++) if (isSelfMessage(list[i])) lastSelf = i;
  const baseline = [];
  const pending = [];
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m) continue;
    if (i <= lastSelf) {
      if (typeof m.sync_id === 'string' && m.sync_id) baseline.push(m.sync_id);
      continue;
    }
    if (isSelfMessage(m)) continue;
    if (typeof m.sync_id !== 'string' || !m.sync_id) continue;
    if (messageBody(m).trim() === '') continue;
    pending.push(m);
  }
  return { baseline, pending };
}

export function selectNew(messages, seen) {
  const seenSet = new Set(seen);
  return messages.filter(
    (m) =>
      m.type === 'text' &&
      m.decrypted === true &&
      typeof m.body === 'string' &&
      m.body.trim() !== '' &&
      !isSelf(m.body) &&
      !seenSet.has(m.sync_id),
  );
}

export function parseControl(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (t === '/stop') return 'stop';
  if (t === '/start') return 'start';
  return null;
}

export function needsRefresh(expiresAtMs, nowMs, marginMs) {
  return expiresAtMs == null || expiresAtMs - nowMs < marginMs;
}

export function dedupe(list) {
  return [...new Set(list)];
}

/** Из сырого вывода `auth qr` берём только ссылку на HTML-страницу QR; QR-арт (секретный
 *  payload в юникод-блоках) в лог попадать не должен. */
export function extractQrPage(text) {
  const m = String(text ?? '').match(/file:\/\/\/\S*express-qr-\S*\.html/);
  return m ? m[0] : null;
}

export function nextDelay(now, lastActivityAt, opts = {}) {
  const { activeMs = POLL_ACTIVE_MS, idleMs = POLL_IDLE_MS, windowMs = ACTIVE_WINDOW_MS } = opts;
  return now - (lastActivityAt || 0) < windowMs ? activeMs : idleMs;
}

export function machineTag(hostname, hash) {
  const h = String(hostname ?? '');
  if (h.length <= 16) return h;
  return hash ?? createHash('sha256').update(h).digest('hex').slice(0, 8);
}

export function pickRawState(dataRaw, legacyRaw) {
  return dataRaw ?? legacyRaw ?? null;
}

/** Чей id канала часового использовать: живой приоритетнее; иначе — прочитанный с
 *  диска (гонка: установщик создал канал, а живой экземпляр плагина ещё помнит null). */
export function pickWatchChatId(memId, diskRaw) {
  if (typeof memId === 'string' && memId) return memId;
  return diskRaw && typeof diskRaw.watchChatId === 'string' && diskRaw.watchChatId ? diskRaw.watchChatId : null;
}
