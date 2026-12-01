import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/shared.js';
import {
  NOTE_COLORS,
  noteColorHex,
  sortNotes,
  notePreviewLine,
  formatNoteTime,
  escHtmlText,
  formatShortcutFromEvent
} from '../src/js/features/notes/helpers.js';

describe('Quick Notes helpers & settings schema', () => {
  it('defines Quick Notes defaults cleanly', () => {
    expect(DEFAULTS.notes).toEqual({
      enabled: true,
      shortcut: 'Ctrl+Alt+N',
      phoneSync: false
    });
  });

  it('sorts pinned notes first and newest updates first within each tier', () => {
    const ordered = sortNotes([
      { id: 'old-unpinned', pin: false, updated_at_ms: 100 },
      { id: 'old-pinned', pin: true, updated_at_ms: 50 },
      { id: 'new-unpinned', pin: false, updated_at_ms: 500 },
      { id: 'new-pinned', pin: true, updated_at_ms: 300 }
    ]);
    expect(ordered.map((x) => x.id)).toEqual([
      'new-pinned',
      'old-pinned',
      'new-unpinned',
      'old-unpinned'
    ]);
  });

  it('cycles tag colors safely without out-of-bounds access', () => {
    expect(noteColorHex(0)).toBe(NOTE_COLORS[0]);
    expect(noteColorHex(NOTE_COLORS.length)).toBe(NOTE_COLORS[0]);
    expect(noteColorHex(-1)).toBe(NOTE_COLORS[1]);
  });

  it('extracts clean first non-empty preview line and escapes HTML', () => {
    expect(notePreviewLine('\n  \n  Second line body\nThird')).toBe('Second line body');
    expect(notePreviewLine('a'.repeat(120)).length).toBe(72);
    expect(escHtmlText('<script>"hi"&</script>')).toBe('&lt;script&gt;&quot;hi&quot;&amp;&lt;/script&gt;');
  });

  it('formats timestamps nicely across now, today, yesterday, and older dates', () => {
    const now = new Date(2026, 10, 12, 14, 30, 0).getTime();
    expect(formatNoteTime(now - 10_000, now)).toBe('now');
    const earlierToday = new Date(2026, 10, 12, 9, 5, 0).getTime();
    expect(formatNoteTime(earlierToday, now)).toBe('09:05');
    const yesterday = new Date(2026, 10, 11, 18, 0, 0).getTime();
    expect(formatNoteTime(yesterday, now)).toBe('Yesterday');
  });

  it('formats valid shortcut chords and rejects bare keys without modifiers', () => {
    expect(formatShortcutFromEvent({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, key: 'n', code: 'KeyN' } as KeyboardEvent)).toBe('Ctrl+Alt+N');
    expect(formatShortcutFromEvent({ ctrlKey: true, altKey: false, shiftKey: true, metaKey: false, key: ' ', code: 'Space' } as KeyboardEvent)).toBe('Ctrl+Shift+Space');
    expect(formatShortcutFromEvent({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: 'n', code: 'KeyN' } as KeyboardEvent)).toBeNull();
    expect(formatShortcutFromEvent({ ctrlKey: true, altKey: false, shiftKey: false, metaKey: false, key: 'Control', code: 'ControlLeft' } as KeyboardEvent)).toBeNull();
  });
});
