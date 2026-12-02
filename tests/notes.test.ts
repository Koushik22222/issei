import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/shared.js';
import {
  NOTE_COLORS,
  NOTE_THEMES,
  NOTE_ICONS,
  resolveNoteTheme,
  noteIconHtml,
  noteColorHex,
  sortNotes,
  notePreviewLine,
  formatNoteTime,
  escHtmlText,
  formatShortcutFromEvent
} from '../src/js/features/notes/helpers.js';
import { safeHttpUrl, plainToRichHtml } from '../src/js/features/notes/rich.js';

describe('Quick Notes helpers & settings schema', () => {
  it('defines Quick Notes defaults cleanly', () => {
    expect(DEFAULTS.notes).toEqual({
      enabled: true,
      shortcut: 'Ctrl+Alt+N'
    });
  });

  it('provides Keep-style wallpaper themes (Default + artworks only) and 10 monochrome note icons', () => {
    expect(NOTE_THEMES.length).toBeGreaterThanOrEqual(6);
    expect(NOTE_THEMES.filter((t) => t.kind !== 'none').every((t) => t.kind === 'art')).toBe(true);
    expect(resolveNoteTheme('art-aurora').id).toBe('art-aurora');
    expect(resolveNoteTheme('unknown-id').id).toBe('default');
    expect(NOTE_ICONS).toHaveLength(10);
    const html = noteIconHtml(NOTE_ICONS[0]);
    expect(html).toContain('class="ni"');
    expect(html).not.toContain('amber');
  });

  it('validates http/https links and formats plain lines cleanly', () => {
    expect(safeHttpUrl('https://example.com/path?a=1')).toBe('https://example.com/path?a=1');
    expect(safeHttpUrl('http://localhost:8080/test')).toBe('http://localhost:8080/test');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('file:///C:/Windows/System32')).toBeNull();
    expect(plainToRichHtml('a\n\n<b>b</b>')).toBe('<div>a</div><div><br></div><div>&lt;b&gt;b&lt;/b&gt;</div>');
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

  it('escapes HTML tags and blank lines cleanly in plainToRichHtml', () => {
    expect(plainToRichHtml('')).toBe('');
    expect(plainToRichHtml('Line 1\n\nLine 2')).toBe('<div>Line 1</div><div><br></div><div>Line 2</div>');
    expect(plainToRichHtml('<script>x</script>')).toBe('<div>&lt;script&gt;x&lt;/script&gt;</div>');
  });
});
