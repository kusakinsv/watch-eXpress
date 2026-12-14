export const SELF_PREFIX = '⚡ opencode: ';

export function isSelf(body) {
  return typeof body === 'string' && body.startsWith(SELF_PREFIX);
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
  if (t === 'сторож стоп') return 'stop';
  if (t === 'сторож старт') return 'start';
  return null;
}

export function needsRefresh(expiresAtMs, nowMs, marginMs) {
  return expiresAtMs == null || expiresAtMs - nowMs < marginMs;
}
