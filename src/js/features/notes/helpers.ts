export interface NoteSummary {
  id: string;
  title: string;
  preview: string;
  pin: boolean;
  color: number;
  updated_at_ms: number;
  shot_count: number;
  char_count: number;
}

export interface NoteDetail {
  id: string;
  title: string;
  text: string;
  pin: boolean;
  color: number;
  updated_at_ms: number;
  shots: string[];
}

export interface NotesConfig {
  dir: string;
  default_dir: string;
  shortcut: string;
}

export const NOTE_COLORS = ['#ff9f0a', '#30d158', '#0a84ff', '#bf5af2', '#ff453a'] as const;

export function noteColorHex(idx: number): string {
  const n = Math.abs(Math.floor(Number(idx) || 0)) % NOTE_COLORS.length;
  return NOTE_COLORS[n];
}

export function sortNotes<T extends { pin: boolean; updated_at_ms: number }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    return (b.updated_at_ms || 0) - (a.updated_at_ms || 0);
  });
}

export function notePreviewLine(text: string): string {
  const lines = String(text || '').split(/\r?\n/);
  const first = lines.find((l) => l.trim().length > 0)?.trim() || '';
  return first.slice(0, 72);
}

export function formatNoteTime(ms: number, nowMs = Date.now()): string {
  if (!ms || ms <= 0) return 'now';
  const diff = nowMs - ms;
  if (diff < 60_000) return 'now';

  const d = new Date(ms);
  const now = new Date(nowMs);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startToday - startDay) / 86_400_000);

  if (dayDiff === 0) {
    const h = String(d.getHours()).padStart(2, '0');
    const m = String(d.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }
  if (dayDiff === 1) return 'Yesterday';
  if (dayDiff > 1 && dayDiff < 7) {
    return d.toLocaleDateString('en-US', { weekday: 'short' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function escHtmlText(s: unknown): string {
  return String(s ?? '').replace(/[&<>"]/g, (m) => (
    m === '&' ? '&amp;' : m === '<' ? '&lt;' : m === '>' ? '&gt;' : '&quot;'
  ));
}

export function formatShortcutFromEvent(e: KeyboardEvent): string | null {
  const modOnly = ['Control', 'Alt', 'Shift', 'Meta', 'OS'].includes(e.key);
  if (modOnly) return null;

  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Win');
  if (mods.length === 0) return null;

  let keyName = '';
  const code = e.code || '';
  if (code.startsWith('Key') && code.length === 4) {
    keyName = code.slice(3).toUpperCase();
  } else if (code.startsWith('Digit') && code.length === 6) {
    keyName = code.slice(5);
  } else if (/^F([1-9]|1[0-2])$/.test(code)) {
    keyName = code;
  } else if (code === 'Space') {
    keyName = 'Space';
  } else if (code === 'Tab') {
    keyName = 'Tab';
  } else if (code === 'Enter') {
    keyName = 'Enter';
  } else if (code === 'Insert') {
    keyName = 'Insert';
  } else if (code === 'Delete') {
    keyName = 'Delete';
  } else {
    return null;
  }

  return `${mods.join('+')}+${keyName}`;
}
