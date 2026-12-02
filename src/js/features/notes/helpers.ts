export interface NoteSummary {
  id: string;
  title: string;
  preview: string;
  pin: boolean;
  color: number;
  theme?: string;
  updated_at_ms: number;
  shot_count: number;
  char_count: number;
}

export interface NoteDetail {
  id: string;
  title: string;
  text: string;
  html?: string;
  pin: boolean;
  color: number;
  theme?: string;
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

export interface NoteThemeDef {
  id: string;
  label: string;
  kind: 'none' | 'art';
  dot: string;
  darkBg: string;
  lightBg?: string;
}

const svgUri = (svg: string): string => `url('data:image/svg+xml;utf8,${encodeURIComponent(svg)}')`;

export const NOTE_THEMES: readonly NoteThemeDef[] = [
  { id: 'default', label: 'Default', kind: 'none', dot: '#2c2f36', darkBg: 'none', lightBg: 'none' },
  {
    id: 'art-aurora',
    label: 'Aurora',
    kind: 'art',
    dot: '#22d3ee',
    darkBg: svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#071526"/><stop offset="1" stop-color="#130e2a"/></linearGradient><radialGradient id="a1" cx=".25" cy=".3" r=".6"><stop offset="0" stop-color="#22d3ee" stop-opacity=".5"/><stop offset="1" stop-color="#22d3ee" stop-opacity="0"/></radialGradient><radialGradient id="a2" cx=".8" cy=".7" r=".6"><stop offset="0" stop-color="#a855f7" stop-opacity=".5"/><stop offset="1" stop-color="#a855f7" stop-opacity="0"/></radialGradient></defs><rect width="400" height="260" fill="url(#b)"/><rect width="400" height="260" fill="url(#a1)"/><rect width="400" height="260" fill="url(#a2)"/><path d="M0 190 Q120 130 220 175 T400 140 L400 260 L0 260 Z" fill="#0ea5e9" opacity=".16"/></svg>')
  },
  {
    id: 'art-botanical',
    label: 'Botanical',
    kind: 'art',
    dot: '#34d399',
    darkBg: svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#0d1f16"/><circle cx="330" cy="45" r="95" fill="#10b981" opacity=".16"/><path d="M290 260 C275 180 315 110 385 60 C350 130 345 190 355 260 Z" fill="#34d399" opacity=".24"/><path d="M220 260 C210 200 250 155 315 130 C275 185 268 220 270 260 Z" fill="#059669" opacity=".30"/></svg>')
  },
  {
    id: 'art-mountain',
    label: 'Peaks',
    kind: 'art',
    dot: '#6366f1',
    darkBg: svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#191642"/><stop offset="1" stop-color="#2a276e"/></linearGradient></defs><rect width="400" height="260" fill="url(#sky)"/><circle cx="310" cy="56" r="22" fill="#fde68a" opacity=".68"/><path d="M0 215 L95 115 L175 185 L265 95 L400 210 L400 260 L0 260 Z" fill="#4f46e5" opacity=".4"/><path d="M0 230 L130 145 L230 215 L320 145 L400 225 L400 260 L0 260 Z" fill="#0b1120" opacity=".72"/></svg>')
  },
  {
    id: 'art-waves',
    label: 'Waves',
    kind: 'art',
    dot: '#38bdf8',
    darkBg: svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0b1626"/><stop offset="1" stop-color="#09334f"/></linearGradient></defs><rect width="400" height="260" fill="url(#w)"/><path d="M0 130 Q100 90 200 130 T400 120 L400 260 L0 260 Z" fill="#0284c7" opacity=".25"/><path d="M0 175 Q110 140 210 175 T400 165 L400 260 L0 260 Z" fill="#38bdf8" opacity=".20"/><path d="M0 215 Q120 190 240 215 T400 205 L400 260 L0 260 Z" fill="#7dd3fc" opacity=".16"/></svg>')
  },
  {
    id: 'art-stars',
    label: 'Night',
    kind: 'art',
    dot: '#fcd34d',
    darkBg: svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><rect width="400" height="260" fill="#060812"/><circle cx="70" cy="50" r="1.8" fill="#fff" opacity=".75"/><circle cx="145" cy="88" r="1.4" fill="#93c5fd" opacity=".7"/><circle cx="240" cy="40" r="2" fill="#fde68a" opacity=".8"/><circle cx="330" cy="70" r="1.5" fill="#fff" opacity=".65"/><path d="M310 125 A36 36 0 1 1 275 88 A28 28 0 1 0 310 125 Z" fill="#fcd34d" opacity=".42"/></svg>')
  },
  {
    id: 'art-sunset',
    label: 'Sunset',
    kind: 'art',
    dot: '#fb923c',
    darkBg: svgUri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#360c22"/><stop offset=".55" stop-color="#6b2610"/><stop offset="1" stop-color="#1b1842"/></linearGradient></defs><rect width="400" height="260" fill="url(#s)"/><circle cx="290" cy="120" r="65" fill="#fb923c" opacity=".28"/><path d="M0 200 Q140 165 260 200 T400 185 L400 260 L0 260 Z" fill="#000" opacity=".44"/></svg>')
  }
];

export function resolveNoteTheme(themeId: string | undefined): NoteThemeDef {
  return NOTE_THEMES.find((t) => t.id === themeId) || NOTE_THEMES[0];
}

export function applyNoteThemeToCard(cardEl: HTMLElement | null, themeId: string | undefined, isLight = false): void {
  if (!cardEl) return;
  const def = resolveNoteTheme(themeId);
  let layer = cardEl.querySelector<HTMLElement>(':scope > .qn-theme-bg');
  let scrim = cardEl.querySelector<HTMLElement>(':scope > .qn-theme-scrim');
  if (def.kind === 'none') {
    cardEl.classList.remove('has-theme-bg');
    if (layer) layer.style.backgroundImage = 'none';
    return;
  }
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'qn-theme-bg';
    cardEl.prepend(layer);
  }
  if (!scrim) {
    scrim = document.createElement('div');
    scrim.className = 'qn-theme-scrim';
    layer.after(scrim);
  }
  cardEl.classList.add('has-theme-bg');
  layer.style.backgroundImage = isLight && def.lightBg && def.lightBg !== 'none' ? def.lightBg : def.darkBg;
}

export interface NoteIconDef {
  id: string;
  label: string;
  path: string;
}

export const NOTE_ICONS: readonly NoteIconDef[] = [
  { id: 'star',   label: 'Important', path: '<polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9"/>' },
  { id: 'check',  label: 'Done',      path: '<polyline points="20 6 9 17 4 12"/>' },
  { id: 'warn',   label: 'Warning',   path: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>' },
  { id: 'idea',   label: 'Idea',      path: '<path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.4 1 2.3h6c0-.9.3-1.7 1-2.3A7 7 0 0 0 12 2z"/>' },
  { id: 'pin',    label: 'Pinned',    path: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>' },
  { id: 'link',   label: 'Link',      path: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>' },
  { id: 'clock',  label: 'Reminder',  path: '<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>' },
  { id: 'cart',   label: 'Buy',       path: '<circle cx="9" cy="20" r="1.5"/><circle cx="17" cy="20" r="1.5"/><path d="M3 4h2l2.2 10.5a2 2 0 0 0 2 1.5h7.8a2 2 0 0 0 2-1.6L21 8H6"/>' },
  { id: 'folder', label: 'Project',   path: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' },
  { id: 'flame',  label: 'Urgent',    path: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-4 2.5-5.5C9.5 9.5 11 10 11 10s-1-4 1-8z"/>' }
];

export function noteIconHtml(ic: NoteIconDef): string {
  return `<span class="ni" data-ni="${ic.id}" contenteditable="false" title="${ic.label}"><svg viewBox="0 0 24 24">${ic.path}</svg></span>`;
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
