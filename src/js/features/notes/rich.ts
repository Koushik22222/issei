// Shared modular Rich Note Editor + Formatting/Icons/Themes inline strip (used by Deck, Classic, and Settings)
import {
  NOTE_ICONS,
  NOTE_THEMES,
  escHtmlText,
  noteIconHtml
} from './helpers.js';

const ALLOWED_FG = new Set(['coral', 'amber', 'mint', 'sky', 'plum']);
const ALLOWED_HL = new Set(['yellow', 'green', 'blue', 'pink']);

export function safeHttpUrl(raw: string): string | null {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
  } catch {
    // invalid url
  }
  return null;
}

export function plainToRichHtml(text: string): string {
  const clean = String(text || '');
  if (!clean) return '';
  return clean
    .split(/\r?\n/)
    .map((line) => (line ? `<div>${escHtmlText(line)}</div>` : '<div><br></div>'))
    .join('');
}

export function sanitizeNoteHtml(raw: string): string {
  const doc = new DOMParser().parseFromString(`<div>${String(raw || '')}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement | null;
  if (!root) return '';

  const walk = (node: Node): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode((node.textContent || '').replace(/\u200B/g, ''));
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'br') return document.createElement('br');

    if (tag === 'a') {
      const safe = safeHttpUrl(el.getAttribute('href') || el.textContent || '');
      if (safe) {
        const a = document.createElement('a');
        a.className = 'qn-link';
        a.setAttribute('href', safe);
        a.setAttribute('title', safe);
        a.textContent = el.textContent?.trim() || safe;
        return a;
      }
    }

    if (tag === 'span' && el.classList.contains('ni') && el.dataset.ni) {
      const def = NOTE_ICONS.find((x) => x.id === el.dataset.ni);
      if (!def) return null;
      const tmp = document.createElement('span');
      tmp.innerHTML = noteIconHtml(def);
      return tmp.firstElementChild;
    }

    if (tag === 'div' && el.classList.contains('chk-row')) {
      const row = document.createElement('div');
      row.className = el.classList.contains('done') ? 'chk-row done' : 'chk-row';
      const box = document.createElement('span');
      box.className = 'chk-box';
      box.setAttribute('contenteditable', 'false');
      box.textContent = row.classList.contains('done') ? '\u2713' : '';
      const txt = document.createElement('span');
      txt.className = 'chk-txt';
      const srcTxt = el.querySelector('.chk-txt') || el;
      srcTxt.childNodes.forEach((ch) => {
        if (ch instanceof HTMLElement && ch.classList.contains('chk-box')) return;
        const c = walk(ch);
        if (c) txt.appendChild(c);
      });
      if (!txt.childNodes.length) txt.appendChild(document.createElement('br'));
      row.append(box, txt);
      return row;
    }

    if (tag === 'b' || tag === 'strong') {
      const frag = document.createDocumentFragment();
      el.childNodes.forEach((ch) => { const c = walk(ch); if (c) frag.appendChild(c); });
      return frag;
    }

    if (tag === 'span') {
      const fg = el.getAttribute('data-fg') || '';
      const hl = el.getAttribute('data-hl') || '';
      const sp = document.createElement('span');
      if (ALLOWED_FG.has(fg)) sp.setAttribute('data-fg', fg);
      if (ALLOWED_HL.has(hl)) sp.setAttribute('data-hl', hl);
      el.childNodes.forEach((ch) => { const c = walk(ch); if (c) sp.appendChild(c); });
      if (!sp.hasAttribute('data-fg') && !sp.hasAttribute('data-hl')) {
        const frag = document.createDocumentFragment();
        while (sp.firstChild) frag.appendChild(sp.firstChild);
        return frag;
      }
      return sp;
    }

    if (tag === 'div' || tag === 'p') {
      const d = document.createElement('div');
      el.childNodes.forEach((ch) => { const c = walk(ch); if (c) d.appendChild(c); });
      if (!d.childNodes.length) d.appendChild(document.createElement('br'));
      return d;
    }

    const frag = document.createDocumentFragment();
    el.childNodes.forEach((ch) => { const c = walk(ch); if (c) frag.appendChild(c); });
    return frag;
  };

  const out = document.createElement('div');
  root.childNodes.forEach((ch) => { const c = walk(ch); if (c) out.appendChild(c); });
  return out.innerHTML;
}

export function extractPlainTextFromEl(editorEl: HTMLElement): string {
  const lines: string[] = [];
  const collectInline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent || '').replace(/\u200B/g, '');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    if (el.classList.contains('ni') || el.classList.contains('chk-box')) return '';
    if (el.tagName === 'BR') return '';
    let s = '';
    el.childNodes.forEach((ch) => { s += collectInline(ch); });
    return s;
  };

  let curInline = '';
  editorEl.childNodes.forEach((ch) => {
    if (ch.nodeType === Node.ELEMENT_NODE && ['DIV', 'P'].includes((ch as HTMLElement).tagName)) {
      if (curInline) { lines.push(curInline); curInline = ''; }
      lines.push(collectInline(ch));
    } else if (ch.nodeType === Node.ELEMENT_NODE && (ch as HTMLElement).tagName === 'BR') {
      lines.push(curInline);
      curInline = '';
    } else {
      curInline += collectInline(ch);
    }
  });
  if (curInline) lines.push(curInline);
  return lines.join('\n').replace(/\n+$/, '');
}

export interface RichEditorController {
  setContent: (text: string, html?: string) => void;
  setEditable: (on: boolean) => void;
  setTheme: (themeId: string) => void;
  toggleSubPanel: (which: 'icons' | 'themes') => void;
  hideSubPanel: () => void;
  readValue: () => { text: string; html: string };
}

export interface RichEditorOptions {
  editorEl: HTMLElement;
  barEl?: HTMLElement | null;
  onChange: (text: string, html: string) => void;
  onThemeChange?: (themeId: string) => void;
  onLinkClick?: (url: string) => void;
  onImagePaste?: (file: File) => void;
  onImagePasteFallback?: () => void;
  allowThemePicker?: boolean;
}

export function attachRichController(opts: RichEditorOptions): RichEditorController {
  const {
    editorEl,
    barEl = null,
    onChange,
    onThemeChange,
    onLinkClick,
    onImagePaste,
    onImagePasteFallback,
    allowThemePicker = true
  } = opts;

  let editable = false;
  let activeTheme = 'default';
  let brushFg = '';
  let brushHl = '';
  let lastRange: Range | null = null;
  let subMode: 'none' | 'icons' | 'themes' = 'none';

  const getMainRow = (): HTMLElement | null => barEl?.querySelector('.qn-fmt-main') || null;
  const getStripRow = (): HTMLElement | null => barEl?.querySelector('.qn-inline-strip') || null;

  const updateBrushUi = (): void => {
    if (!barEl) return;
    const isNorm = !brushFg && !brushHl;
    barEl.querySelectorAll('.fmt-btn.norm').forEach((b) => b.classList.toggle('active', isNorm));
    barEl.querySelectorAll<HTMLElement>('.swatch').forEach((s) => s.classList.toggle('on', s.dataset.fg === brushFg));
    barEl.querySelectorAll<HTMLElement>('.hl-swatch').forEach((s) => s.classList.toggle('on', s.dataset.hl === brushHl));
    barEl.querySelector<HTMLElement>('[data-fmt="icons"]')?.classList.toggle('active', subMode === 'icons');
    barEl.querySelector<HTMLElement>('[data-fmt="themes"]')?.classList.toggle('active', subMode === 'themes');
  };

  const renderStrip = (): void => {
    const strip = getStripRow();
    if (!strip) return;
    if (subMode === 'none') {
      strip.classList.add('hidden');
      strip.innerHTML = '';
      updateBrushUi();
      return;
    }
    strip.classList.remove('hidden');
    if (subMode === 'icons') {
      strip.innerHTML = NOTE_ICONS.map((ic) =>
        `<button type="button" class="qn-strip-ic" data-ic="${ic.id}" title="${ic.label}">${noteIconHtml(ic)}</button>`
      ).join('');
    } else if (subMode === 'themes') {
      strip.innerHTML = NOTE_THEMES.map((t) =>
        `<button type="button" class="qn-strip-th${t.id === activeTheme ? ' on' : ''}" data-th="${t.id}" title="${t.label}"><span class="th-dot" style="background:${t.kind === 'art' ? `${t.darkBg} center/cover` : t.dot}"></span><em>${t.label}</em></button>`
      ).join('');
    }
    updateBrushUi();
  };

  const emitNow = (): void => {
    const html = sanitizeNoteHtml(editorEl.innerHTML);
    const text = extractPlainTextFromEl(editorEl);
    onChange(text, html);
  };

  const saveSelection = (): void => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && editorEl.contains(sel.anchorNode)) {
      lastRange = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = (): Selection | null => {
    const sel = window.getSelection();
    if (!sel) return null;
    if (lastRange && editorEl.contains(lastRange.commonAncestorContainer)) {
      sel.removeAllRanges();
      sel.addRange(lastRange);
    }
    return sel;
  };

  const currentLineBlock = (sel: Selection): HTMLElement => {
    if (!sel.rangeCount) return (editorEl.firstElementChild as HTMLElement) || editorEl;
    let node: Node | null = sel.anchorNode;
    while (node && node !== editorEl && node.parentNode !== editorEl) {
      node = node.parentNode;
    }
    return node && node.parentNode === editorEl && node instanceof HTMLElement ? node : editorEl;
  };

  const moveCaretOutOfStyledSpan = (sel: Selection): void => {
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    let cur: Node | null = range.startContainer;
    let styledAncestor: HTMLElement | null = null;
    while (cur && cur !== editorEl) {
      if (cur instanceof HTMLElement && (cur.hasAttribute('data-fg') || cur.hasAttribute('data-hl'))) {
        styledAncestor = cur;
      }
      cur = cur.parentNode;
    }
    if (styledAncestor && range.collapsed) {
      const afterRange = document.createRange();
      afterRange.setStart(range.startContainer, range.startOffset);
      afterRange.setEndAfter(styledAncestor);
      const tail = afterRange.extractContents();
      const zws = document.createTextNode('\u200B');
      styledAncestor.after(zws);
      if ((tail.textContent || '').length > 0) zws.after(tail);
      const nr = document.createRange();
      nr.setStart(zws, 1);
      nr.collapse(true);
      sel.removeAllRanges();
      sel.addRange(nr);
      lastRange = nr.cloneRange();
    }
  };

  const applySpanToSelection = (sel: Selection, attr: 'data-fg' | 'data-hl', val: string): void => {
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const frag = range.extractContents();
    frag.querySelectorAll(`[${attr}]`).forEach((sp) => sp.removeAttribute(attr));
    const span = document.createElement('span');
    span.setAttribute(attr, val);
    span.appendChild(frag);
    range.insertNode(span);
    const nr = document.createRange();
    nr.setStartAfter(span);
    nr.collapse(true);
    sel.removeAllRanges();
    sel.addRange(nr);
    lastRange = nr.cloneRange();
  };

  const stripSpanAttrInSelection = (sel: Selection, attr: string): void => {
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    const frag = range.extractContents();
    frag.querySelectorAll(`[${attr}]`).forEach((sp) => sp.removeAttribute(attr));
    range.insertNode(frag);
  };

  const insertStyledTextAtCursor = (sel: Selection, text: string): void => {
    if (!sel.rangeCount) return;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    let node: Node;
    if (brushFg || brushHl) {
      const sp = document.createElement('span');
      if (brushFg) sp.setAttribute('data-fg', brushFg);
      if (brushHl) sp.setAttribute('data-hl', brushHl);
      sp.textContent = text;
      node = sp;
    } else {
      node = document.createTextNode(text);
    }
    range.insertNode(node);
    const after = document.createRange();
    after.setStartAfter(node);
    after.collapse(true);
    sel.removeAllRanges();
    sel.addRange(after);
    lastRange = after.cloneRange();
  };

  const toggleLineChecklist = (sel: Selection): void => {
    const line = currentLineBlock(sel);
    if (line === editorEl) {
      const div = document.createElement('div');
      div.className = 'chk-row';
      div.innerHTML = '<span class="chk-box" contenteditable="false"></span><span class="chk-txt"><br></span>';
      editorEl.appendChild(div);
      return;
    }
    if (line.classList.contains('chk-row')) {
      const div = document.createElement('div');
      div.innerHTML = line.querySelector('.chk-txt')?.innerHTML || line.textContent || '<br>';
      line.replaceWith(div);
    } else {
      const html = line.innerHTML || line.textContent || '<br>';
      line.className = 'chk-row';
      line.innerHTML = `<span class="chk-box" contenteditable="false"></span><span class="chk-txt">${html}</span>`;
    }
  };

  if (barEl) {
    barEl.innerHTML = `
      <div class="qn-fmt-main">
        <button type="button" class="fmt-btn norm active" data-fmt="normal" title="Reset to normal text color">Normal</button>
        <button type="button" class="fmt-btn" data-fmt="check" title="Checklist">☑</button>
        <span class="fmt-sep"></span>
        <button type="button" class="swatch" data-fg="coral" title="Red" style="background:#ff7a70"></button>
        <button type="button" class="swatch" data-fg="amber" title="Amber" style="background:#ffd447"></button>
        <button type="button" class="swatch" data-fg="mint" title="Green" style="background:#5ce07d"></button>
        <button type="button" class="swatch" data-fg="sky" title="Blue" style="background:#64b5ff"></button>
        <button type="button" class="swatch" data-fg="plum" title="Purple" style="background:#d685ff"></button>
        <span class="fmt-sep"></span>
        <button type="button" class="hl-swatch" data-hl="yellow" title="Yellow highlight" style="background:rgba(255,212,59,0.62)"></button>
        <button type="button" class="hl-swatch" data-hl="green" title="Green highlight" style="background:rgba(64,210,110,0.62)"></button>
        <button type="button" class="hl-swatch" data-hl="blue" title="Blue highlight" style="background:rgba(56,165,255,0.62)"></button>
        <button type="button" class="hl-swatch" data-hl="pink" title="Pink highlight" style="background:rgba(255,92,148,0.62)"></button>
        ${allowThemePicker ? `<span class="fmt-sep"></span><button type="button" class="fmt-btn" data-fmt="icons" title="Insert Note Icon">✦</button><button type="button" class="fmt-btn" data-fmt="themes" title="Wallpaper Theme">🎨</button>` : ''}
      </div>
      <div class="qn-inline-strip hidden"></div>
    `;

    barEl.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });

    barEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const icBtn = target.closest<HTMLElement>('[data-ic]');
      if (icBtn?.dataset.ic) {
        const def = NOTE_ICONS.find((x) => x.id === icBtn.dataset.ic);
        if (!def || !editable) return;
        editorEl.focus();
        const sel = restoreSelection();
        if (sel) {
          const range = sel.rangeCount
            ? sel.getRangeAt(0)
            : (() => {
              const r = document.createRange();
              r.selectNodeContents(editorEl);
              r.collapse(false);
              return r;
            })();
          range.deleteContents();
          const wrap = document.createElement('span');
          wrap.innerHTML = `${noteIconHtml(def)} `;
          const frag = document.createDocumentFragment();
          while (wrap.firstChild) frag.appendChild(wrap.firstChild);
          range.insertNode(frag);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
          lastRange = range.cloneRange();
          emitNow();
        }
        return;
      }

      const thBtn = target.closest<HTMLElement>('[data-th]');
      if (thBtn?.dataset.th) {
        activeTheme = thBtn.dataset.th;
        onThemeChange?.(activeTheme);
        renderStrip();
        return;
      }

      const btn = target.closest<HTMLElement>('button');
      if (!btn) return;
      const fmt = btn.dataset.fmt;

      if (fmt === 'icons' || fmt === 'themes') {
        subMode = subMode === fmt ? 'none' : fmt;
        renderStrip();
        return;
      }

      if (!editable) return;
      editorEl.focus();
      const sel = restoreSelection();
      if (!sel) return;

      if (fmt === 'normal') {
        brushFg = '';
        brushHl = '';
        if (sel.rangeCount && !sel.isCollapsed) {
          stripSpanAttrInSelection(sel, 'data-fg');
          stripSpanAttrInSelection(sel, 'data-hl');
        } else {
          moveCaretOutOfStyledSpan(sel);
        }
        updateBrushUi();
        emitNow();
        return;
      }

      if (fmt === 'check') {
        toggleLineChecklist(sel);
        emitNow();
        return;
      }

      if (btn.dataset.fg) {
        if (sel.rangeCount && !sel.isCollapsed) {
          applySpanToSelection(sel, 'data-fg', btn.dataset.fg);
          emitNow();
        } else {
          brushFg = brushFg === btn.dataset.fg ? '' : btn.dataset.fg;
          if (!brushFg && !brushHl) moveCaretOutOfStyledSpan(sel);
          updateBrushUi();
        }
        return;
      }

      if (btn.dataset.hl) {
        if (sel.rangeCount && !sel.isCollapsed) {
          applySpanToSelection(sel, 'data-hl', btn.dataset.hl);
          emitNow();
        } else {
          brushHl = brushHl === btn.dataset.hl ? '' : btn.dataset.hl;
          if (!brushFg && !brushHl) moveCaretOutOfStyledSpan(sel);
          updateBrushUi();
        }
      }
    });
  }

  const isCaretAtStartOfChkTxt = (sel: Selection, chkTxt: HTMLElement): boolean => {
    if (!sel.rangeCount || !sel.isCollapsed) return false;
    const range = sel.getRangeAt(0);
    if (!chkTxt.contains(range.startContainer)) return false;
    const probe = document.createRange();
    probe.selectNodeContents(chkTxt);
    probe.setEnd(range.startContainer, range.startOffset);
    return probe.toString().replace(/\u200B/g, '').length === 0;
  };

  editorEl.addEventListener('beforeinput', (e) => {
    if (!editable) return;
    if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
      brushFg = '';
      brushHl = '';
      updateBrushUi();
      return;
    }
    if (e.inputType === 'insertText' && e.data && (brushFg || brushHl)) {
      const sel = window.getSelection();
      if (sel) {
        e.preventDefault();
        insertStyledTextAtCursor(sel, e.data);
        emitNow();
      }
    }
  });

  editorEl.addEventListener('keydown', (e) => {
    if (!editable) return;
    const sel = window.getSelection();
    if (e.key === 'Backspace' && sel && sel.rangeCount && sel.isCollapsed) {
      const line = currentLineBlock(sel);
      const chkTxt = line.classList.contains('chk-row')
        ? (line.querySelector('.chk-txt') as HTMLElement | null)
        : null;
      if (chkTxt && (isCaretAtStartOfChkTxt(sel, chkTxt) || sel.anchorNode === line)) {
        e.preventDefault();
        const plain = document.createElement('div');
        const inner = chkTxt.innerHTML.trim();
        plain.innerHTML = inner && inner !== '<br>' ? inner : '<br>';
        line.replaceWith(plain);
        const nr = document.createRange();
        nr.selectNodeContents(plain);
        nr.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nr);
        lastRange = nr.cloneRange();
        emitNow();
        return;
      }
    }
    if (e.key === 'Enter') {
      if (sel && sel.rangeCount && sel.isCollapsed) {
        const line = currentLineBlock(sel);
        const chkTxt = line.classList.contains('chk-row')
          ? (line.querySelector('.chk-txt') as HTMLElement | null)
          : null;
        if (chkTxt && (chkTxt.textContent || '').replace(/\u200B/g, '').trim() === '') {
          e.preventDefault();
          const plain = document.createElement('div');
          plain.innerHTML = '<br>';
          line.replaceWith(plain);
          const nr = document.createRange();
          nr.setStart(plain, 0);
          nr.collapse(true);
          sel.removeAllRanges();
          sel.addRange(nr);
          lastRange = nr.cloneRange();
          brushFg = '';
          brushHl = '';
          updateBrushUi();
          emitNow();
          return;
        }
      }
      brushFg = '';
      brushHl = '';
      updateBrushUi();
      setTimeout(() => {
        const curSel = window.getSelection();
        if (curSel && curSel.rangeCount) {
          const line = currentLineBlock(curSel);
          line.querySelectorAll('span[data-fg],span[data-hl]').forEach((sp) => {
            if (!sp.textContent) sp.remove();
          });
          lastRange = curSel.getRangeAt(0).cloneRange();
        }
        emitNow();
      }, 0);
    }
  });

  editorEl.addEventListener('input', () => {
    if (!editable) return;
    saveSelection();
    emitNow();
  });

  editorEl.addEventListener('keyup', saveSelection);
  editorEl.addEventListener('mouseup', saveSelection);

  editorEl.addEventListener('click', (e) => {
    const link = (e.target as HTMLElement | null)?.closest('a.qn-link') as HTMLAnchorElement | null;
    if (link && (!editable || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      const safe = safeHttpUrl(link.getAttribute('href') || link.textContent || '');
      if (safe) onLinkClick?.(safe);
      return;
    }
    const box = (e.target as HTMLElement | null)?.closest('.chk-box') as HTMLElement | null;
    if (!box) return;
    const row = box.closest('.chk-row');
    if (!row) return;
    row.classList.toggle('done');
    box.textContent = row.classList.contains('done') ? '\u2713' : '';
    emitNow();
  });

  editorEl.addEventListener('paste', (e) => {
    if (!editable) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        onImagePaste?.(file);
        return;
      }
    }
    const plain = e.clipboardData?.getData('text/plain') || '';
    if (!plain) {
      e.preventDefault();
      onImagePasteFallback?.();
      return;
    }
    e.preventDefault();
    document.execCommand('insertText', false, plain);
  });

  const mainRow = getMainRow();
  if (mainRow) mainRow.classList.toggle('hidden', !editable);

  return {
    setContent(text: string, html?: string): void {
      const next = html && html.trim() ? sanitizeNoteHtml(html) : plainToRichHtml(text);
      if (editorEl.innerHTML !== next) {
        editorEl.innerHTML = next;
      }
    },
    setEditable(on: boolean): void {
      editable = on;
      editorEl.contentEditable = on ? 'true' : 'false';
      editorEl.classList.toggle('is-ro', !on);
      if (barEl) {
        barEl.classList.toggle('hidden', !on && subMode === 'none');
        getMainRow()?.classList.toggle('hidden', !on);
      }
      if (!on) {
        brushFg = '';
        brushHl = '';
        subMode = 'none';
        renderStrip();
      } else {
        updateBrushUi();
      }
    },
    setTheme(themeId: string): void {
      activeTheme = themeId || 'default';
      if (subMode === 'themes') renderStrip();
    },
    toggleSubPanel(which: 'icons' | 'themes'): void {
      if (!barEl) return;
      subMode = subMode === which ? 'none' : which;
      barEl.classList.remove('hidden');
      renderStrip();
    },
    hideSubPanel(): void {
      if (subMode === 'none') return;
      subMode = 'none';
      renderStrip();
    },
    readValue(): { text: string; html: string } {
      return {
        text: extractPlainTextFromEl(editorEl),
        html: sanitizeNoteHtml(editorEl.innerHTML)
      };
    }
  };
}
