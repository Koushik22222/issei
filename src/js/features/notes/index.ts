// Quick Notes: disk-backed rich notes + per-note screenshots for Control Deck and Classic Menu
import { appState } from '../../core/state.js';
import { bus } from '../../core/bus.js';
import { loadSettings } from '../../core/settings.js';
import { invokeTauri, listenTauri } from '../../core/tauri.js';
import { closeDeckSub, isDeckLayout } from '../controls/index.js';
import { closeDeckTrayPane } from '../tray/index.js';
import {
  type NoteSummary,
  type NoteDetail,
  NOTE_COLORS,
  noteColorHex,
  applyNoteThemeToCard,
  sortNotes,
  formatNoteTime,
  escHtmlText
} from './helpers.js';
import { attachRichController, safeHttpUrl, type RichEditorController } from './rich.js';

const ICON = (path: string, size = 13, sw = 2): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

const SVG_PATHS = {
  snip: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>',
  pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>',
  hold: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>'
};

interface NotesUiState {
  summaries: NoteSummary[];
  current: NoteDetail | null;
  curId: string;
  edit: boolean;
  dirty: boolean;
  classicList: boolean;
  deckOpen: boolean;
  migrated: boolean;
}

const state: NotesUiState = {
  summaries: [],
  current: null,
  curId: '',
  edit: false,
  dirty: false,
  classicList: false,
  deckOpen: false,
  migrated: false
};

const shotCache = new Map<string, string>();
let toastTimer: ReturnType<typeof setTimeout> | 0 = 0;
let pendingDeleteId = '';
let previewShotName = '';
let snipStartedAt = 0;
let snipSafetyTimer: ReturnType<typeof setTimeout> | 0 = 0;
let deckRich: RichEditorController | null = null;
let classicRich: RichEditorController | null = null;

function $(id: string): HTMLElement | null {
  return document.getElementById(id);
}

export function isNotesEnabled(): boolean {
  const s = loadSettings();
  return s.notes?.enabled !== false;
}

function showDeckToast(msg: string): void {
  const el = $('qn-d-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('on');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 1400);
}

function focusInput(el: HTMLElement | null): void {
  if (!el) return;
  appState.keepOpen = true;
  void invokeTauri('focus_island').catch(() => {});
  setTimeout(() => {
    el.focus();
    appState.keepOpen = false;
  }, 60);
}

async function migrateLegacyNoteIfNeeded(): Promise<void> {
  if (state.migrated) return;
  state.migrated = true;
  try {
    const legacy = (localStorage.getItem('inex.island.notes') || '').trim();
    if (!legacy) return;
    const list = await invokeTauri<NoteSummary[]>('notes_list');
    if (Array.isArray(list) && list.length === 0) {
      await invokeTauri('notes_save', {
        id: null,
        title: 'Quick Note',
        text: legacy,
        pin: false,
        color: 0,
        theme: 'default',
        html: ''
      });
    }
    localStorage.removeItem('inex.island.notes');
  } catch {
    // ignore
  }
}

async function refreshNotesList(selectId?: string): Promise<void> {
  await migrateLegacyNoteIfNeeded();
  let list = await invokeTauri<NoteSummary[]>('notes_list').catch(() => [] as NoteSummary[]);
  if (!Array.isArray(list)) list = [];

  state.summaries = sortNotes(list);
  const desiredId = selectId || state.curId;
  const hit = state.summaries.find((x) => x.id === desiredId) || state.summaries[0];
  if (hit) {
    state.curId = hit.id;
    await loadCurrentDetail(hit.id);
  } else {
    state.current = null;
    state.curId = '';
    state.edit = false;
    state.dirty = false;
  }
  renderAllNotes();
}

async function loadCurrentDetail(id: string): Promise<void> {
  if (!id) return;
  const detail = await invokeTauri<NoteDetail>('notes_get', { id }).catch(() => null);
  if (detail) {
    state.current = detail;
    state.curId = detail.id;
  }
}

async function ensureShotUrl(id: string, shotName: string): Promise<string> {
  const key = `${id}/${shotName}`;
  const cached = shotCache.get(key);
  if (cached) return cached;
  const url = await invokeTauri<string>('notes_get_shot', { id, shot: shotName }).catch(() => '');
  if (url) shotCache.set(key, url);
  return url || '';
}

function populateThumbStrip(
  container: HTMLElement | null,
  note: NoteDetail,
  onOpenPreview: (url: string, idx: number, shotName: string) => void,
  onRemoveShot: (shotName: string) => void
): void {
  if (!container) return;
  if (!note.shots || note.shots.length === 0) {
    container.innerHTML = '';
    return;
  }
  const activeId = note.id;
  container.innerHTML = note.shots
    .map((s, i) => `<div class="qn-th" data-i="${i}" data-shot="${escHtmlText(s)}"><button class="qn-th-rm" data-shot-rm="${escHtmlText(s)}" title="Remove image">×</button></div>`)
    .join('');

  container.onclick = async (e) => {
    const rm = (e.target as Element | null)?.closest('.qn-th-rm') as HTMLElement | null;
    if (rm?.dataset.shotRm) {
      e.stopPropagation();
      onRemoveShot(rm.dataset.shotRm);
      return;
    }
    const th = (e.target as Element | null)?.closest('.qn-th') as HTMLElement | null;
    if (!th) return;
    const idx = Number(th.dataset.i || 0);
    const shotName = note.shots[idx];
    if (!shotName) return;
    const url = await ensureShotUrl(activeId, shotName);
    if (url) onOpenPreview(url, idx + 1, shotName);
  };

  note.shots.forEach((shotName, idx) => {
    void ensureShotUrl(activeId, shotName).then((url) => {
      if (!url || state.curId !== activeId) return;
      const tile = container.querySelector(`.qn-th[data-i="${idx}"]`) as HTMLElement | null;
      if (tile) tile.style.backgroundImage = `url(${url})`;
    });
  });
}

function renderLists(): void {
  const items = state.summaries;
  const countEl = $('qn-d-count');
  if (countEl) countEl.textContent = `· ${items.length}`;

  const dList = $('qn-d-list');
  if (dList) {
    dList.innerHTML = items.length ? items.map((x) => `
      <div class="qn-item${x.id === state.curId ? ' on' : ''}" data-id="${escHtmlText(x.id)}">
        <span class="d" style="background:${noteColorHex(x.color)}"></span>
        <span class="t">${escHtmlText(x.title || 'Untitled')}</span>
        <span class="p">${escHtmlText(x.preview || 'Empty note')}</span>
        <span class="m"><span>${escHtmlText(formatNoteTime(x.updated_at_ms))}</span><i>${x.pin ? ICON(SVG_PATHS.pin, 9) : ''}${x.shot_count ? ICON(SVG_PATHS.img, 9) : ''}</i></span>
        <button class="qn-row-del" data-del-id="${escHtmlText(x.id)}" title="Delete note">${ICON(SVG_PATHS.trash, 11, 2)}</button>
      </div>`).join('') : '<div class="qn-empty">No notes yet.<br/>Click <b>+ New</b> to start.</div>';
  }

  const cCount = $('c-notes-count');
  if (cCount) cCount.textContent = `${items.length} saved note${items.length === 1 ? '' : 's'}`;
  const cList = $('c-notes-list');
  if (cList) {
    cList.innerHTML = items.length ? items.map((x) => `
      <div class="qn-crow${x.id === state.curId ? ' on' : ''}" data-id="${escHtmlText(x.id)}">
        <span class="d" style="background:${noteColorHex(x.color)}"></span>
        <span class="t">${escHtmlText(x.title || 'Untitled')}</span>
        <span class="p">${escHtmlText(x.preview || 'Empty note')}</span>
        <span class="m">${x.pin ? ICON(SVG_PATHS.pin, 10) : ''}${x.shot_count ? ICON(SVG_PATHS.img, 10) : ''}${escHtmlText(formatNoteTime(x.updated_at_ms))}</span>
        <button class="qn-row-del" data-del-id="${escHtmlText(x.id)}" title="Delete note">${ICON(SVG_PATHS.trash, 11, 2)}</button>
      </div>`).join('') : '<div class="qn-empty">No notes yet. Click <b>+ New</b> to create one.</div>';
  }
}

function updateClassicMetaText(): void {
  const c = state.current;
  const meta = $('c-meta');
  if (!meta) return;
  if (!c) {
    meta.textContent = 'No notes yet';
    return;
  }
  const shotsSuffix = c.shots.length ? ` · ${c.shots.length} img` : '';
  const dirtySuffix = state.dirty ? ' · Unsaved' : '';
  meta.textContent = `${c.text.length} chars${shotsSuffix}${dirtySuffix}`;
}

function syncModeUi(): void {
  const hasNote = !!state.current;
  const e = hasNote && state.edit;
  (['qn-d-title', 'c-title'] as const).forEach((id) => {
    const el = $(id) as HTMLInputElement | null;
    if (!el) return;
    el.readOnly = !e;
    if (!e && document.activeElement === el) el.blur();
  });
  deckRich?.setEditable(e);
  classicRich?.setEditable(e);

  $('c-note-box')?.classList.toggle('editing', e);
  $('qn-d-editor-card')?.classList.toggle('is-empty', !hasNote);
  $('view-notepad')?.classList.toggle('is-empty', !hasNote);

  const dHold = $('qn-d-hold');
  const dEdit = $('qn-d-edit');
  const dSave = $('qn-d-save');
  if (dHold) dHold.style.display = e ? '' : 'none';
  if (!e && appState.notesPinnedOpen) {
    appState.notesPinnedOpen = false;
    syncHoldOpenUi();
  }
  if (dEdit) dEdit.style.display = e ? 'none' : '';
  if (dSave) dSave.style.display = e ? '' : 'none';

  const cEdit = $('c-edit-btn');
  const cSave = $('c-save-btn');
  if (cEdit) cEdit.style.display = e ? 'none' : '';
  if (cSave) cSave.style.display = e ? '' : 'none';

  updateClassicMetaText();
}

function syncHoldOpenUi(): void {
  const held = !!appState.notesPinnedOpen;
  const btn = $('qn-d-hold');
  btn?.classList.toggle('on', held);
  btn?.setAttribute('aria-pressed', held ? 'true' : 'false');
}

function toggleHoldNotesOpen(): void {
  appState.notesPinnedOpen = !appState.notesPinnedOpen;
  syncHoldOpenUi();
  if (appState.notesPinnedOpen) {
    showDeckToast('Keep Notes On · drop images or links');
  }
}

async function removeShotFromCurrent(shotName: string): Promise<void> {
  const c = state.current;
  if (!c || !shotName) return;
  shotCache.delete(`${c.id}/${shotName}`);
  const updated = await invokeTauri<NoteDetail>('notes_remove_shot', {
    id: c.id,
    shot: shotName
  }).catch(() => null);
  $('qn-d-pv')?.classList.remove('on');
  $('c-pv')?.classList.remove('on');
  previewShotName = '';
  if (updated) {
    state.current = updated;
    await refreshNotesList(updated.id);
    showDeckToast('Screenshot removed');
  }
}

function renderDeckEditor(): void {
  const c = state.current;
  const titleEl = $('qn-d-title') as HTMLInputElement | null;
  const cardEl = $('qn-d-editor-card');
  if (!c) {
    if (titleEl) { titleEl.value = ''; titleEl.placeholder = 'No note selected'; }
    deckRich?.setContent('', '');
    deckRich?.setTheme('default');
    applyNoteThemeToCard(cardEl, 'default', false);
    const thumbs = $('qn-d-thumbs');
    if (thumbs) thumbs.innerHTML = '';
    $('qn-d-pin')?.classList.remove('on');
    return;
  }
  if (titleEl) {
    titleEl.placeholder = 'Untitled';
    if (document.activeElement !== titleEl) titleEl.value = c.title;
  }
  const deckEd = $('qn-d-text');
  if (deckEd && document.activeElement !== deckEd) {
    deckRich?.setContent(c.text, c.html);
  }
  deckRich?.setTheme(c.theme || 'default');
  applyNoteThemeToCard(cardEl, c.theme, false);

  const dot = $('qn-d-dot');
  if (dot) dot.style.background = noteColorHex(c.color);
  $('qn-d-pin')?.classList.toggle('on', c.pin);

  populateThumbStrip(
    $('qn-d-thumbs'),
    c,
    (url, idx, shotName) => {
      previewShotName = shotName;
      const img = $('qn-d-pv-img');
      const ttl = $('qn-d-pv-t');
      if (img) img.style.backgroundImage = `url(${url})`;
      if (ttl) ttl.textContent = `Screenshot ${idx}`;
      $('qn-d-pv')?.classList.add('on');
    },
    (shotName) => void removeShotFromCurrent(shotName)
  );
}

function renderClassicEditor(): void {
  const c = state.current;
  const editWrap = $('c-notes-edit');
  const listWrap = $('c-notes-list-v');
  const modeBtn = $('btn-c-mode');
  const boxEl = $('c-note-box');
  if (editWrap) editWrap.style.display = state.classicList ? 'none' : 'flex';
  if (listWrap) listWrap.style.display = state.classicList ? 'flex' : 'none';
  if (modeBtn) modeBtn.textContent = state.classicList ? 'Editor' : 'List';

  const titleEl = $('c-title') as HTMLInputElement | null;
  if (!c) {
    if (titleEl) { titleEl.value = ''; titleEl.placeholder = 'No note selected'; }
    classicRich?.setContent('', '');
    applyNoteThemeToCard(boxEl, 'default', false);
    const thumbs = $('c-thumbs');
    if (thumbs) thumbs.innerHTML = '';
    $('c-pin')?.classList.remove('on');
    updateClassicMetaText();
    return;
  }

  if (titleEl) {
    titleEl.placeholder = 'Untitled';
    if (document.activeElement !== titleEl) titleEl.value = c.title;
  }
  const cEd = $('c-text');
  if (cEd && document.activeElement !== cEd) {
    classicRich?.setContent(c.text, c.html);
  }
  applyNoteThemeToCard(boxEl, c.theme, false);

  const dot = $('c-dot');
  if (dot) dot.style.background = noteColorHex(c.color);
  $('c-pin')?.classList.toggle('on', c.pin);

  populateThumbStrip(
    $('c-thumbs'),
    c,
    (url, idx, shotName) => {
      previewShotName = shotName;
      const img = $('c-pv-img');
      const ttl = $('c-pv-t');
      if (img) img.style.backgroundImage = `url(${url})`;
      if (ttl) ttl.textContent = `${c.title || 'Untitled'} · Screenshot ${idx}`;
      $('c-pv')?.classList.add('on');
    },
    (shotName) => void removeShotFromCurrent(shotName)
  );

  updateClassicMetaText();
}

function renderAllNotes(): void {
  renderLists();
  renderDeckEditor();
  renderClassicEditor();
  syncModeUi();
}

async function persistCurrent(showSavedToast = false): Promise<NoteDetail | null> {
  const c = state.current;
  if (!c) return null;
  const saved = await invokeTauri<NoteDetail>('notes_save', {
    id: c.id || null,
    title: c.title,
    text: c.text,
    pin: c.pin,
    color: c.color,
    theme: c.theme || 'default',
    html: c.html || ''
  }).catch(() => null);
  if (saved) {
    state.current = saved;
    state.curId = saved.id;
    state.dirty = false;
    await refreshNotesList(saved.id);
    if (showSavedToast) {
      showDeckToast('Saved');
      const meta = $('c-meta');
      if (meta) {
        meta.textContent = 'Saved ✓';
        setTimeout(() => updateClassicMetaText(), 1000);
      }
    }
  }
  return saved;
}

async function flushDirtyIfNeeded(): Promise<void> {
  if (state.dirty && state.current) {
    await persistCurrent(false);
  }
}

async function createNewNote(focusTarget: 'deck' | 'classic'): Promise<void> {
  await flushDirtyIfNeeded();
  const created = await invokeTauri<NoteDetail>('notes_save', {
    id: null,
    title: '',
    text: '',
    pin: false,
    color: 0,
    theme: 'default',
    html: ''
  }).catch(() => null);
  if (!created) return;
  state.current = created;
  state.curId = created.id;
  state.classicList = false;
  state.edit = true;
  state.dirty = false;
  await refreshNotesList(created.id);
  const target = $(focusTarget === 'classic' ? 'c-text' : 'qn-d-text');
  focusInput(target);
}

async function togglePin(): Promise<void> {
  if (!state.current) return;
  state.current.pin = !state.current.pin;
  await persistCurrent(false);
}

async function cycleColor(): Promise<void> {
  if (!state.current) return;
  state.current.color = (state.current.color + 1) % NOTE_COLORS.length;
  await persistCurrent(false);
}

async function triggerSnip(): Promise<void> {
  await flushDirtyIfNeeded();
  const c = state.current;
  if (!c) return;
  snipStartedAt = Date.now();
  appState.snipCapturing = true;
  if (snipSafetyTimer) clearTimeout(snipSafetyTimer);
  snipSafetyTimer = setTimeout(() => {
    appState.snipCapturing = false;
    snipSafetyTimer = 0;
  }, 30_000);
  await invokeTauri('notes_start_snip', { id: c.id }).catch(() => {
    appState.snipCapturing = false;
  });
  showDeckToast('Snip to attach…');
}

async function copyNoteText(where: 'deck' | 'classic'): Promise<void> {
  const txt = state.current?.text || '';
  if (!txt) {
    if (where === 'deck') showDeckToast('Note is empty');
    else {
      const m = $('c-meta');
      if (m) {
        m.textContent = 'Note is empty';
        setTimeout(() => updateClassicMetaText(), 900);
      }
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(txt);
    if (where === 'deck') showDeckToast('Copied');
    else {
      const m = $('c-meta');
      if (m) {
        m.textContent = 'Copied ✓';
        setTimeout(() => updateClassicMetaText(), 900);
      }
    }
  } catch {
    await invokeTauri('set_clipboard_text', { text: txt }).catch(() => {});
  }
}

async function confirmDeleteCurrent(): Promise<void> {
  const id = pendingDeleteId || state.curId;
  pendingDeleteId = '';
  if (!id) return;
  if (id === state.curId) {
    state.edit = false;
    state.dirty = false;
  }
  for (const key of Array.from(shotCache.keys())) {
    if (key.startsWith(`${id}/`)) shotCache.delete(key);
  }
  await invokeTauri('notes_delete', { id }).catch(() => {});
  await refreshNotesList(id === state.curId ? undefined : state.curId);
}

function askDelete(overlay: HTMLElement | null, targetId?: string): void {
  const id = targetId || state.curId;
  const noteMeta = id === state.current?.id
    ? state.current
    : state.summaries.find((x) => x.id === id);
  if (!overlay || !noteMeta) return;
  pendingDeleteId = noteMeta.id;
  const b = overlay.querySelector('b');
  if (b) b.textContent = `Delete "${noteMeta.title || 'Untitled'}"?`;
  overlay.classList.add('on');
}

async function attachPastedFile(file: File): Promise<void> {
  if (!state.current) return;
  const targetId = state.current.id;
  const reader = new FileReader();
  reader.onload = async () => {
    const dataUrl = typeof reader.result === 'string' ? reader.result : '';
    if (!dataUrl) return;
    const updated = await invokeTauri<NoteDetail>('notes_attach_image', {
      id: targetId,
      dataUrl
    }).catch(() => null);
    if (updated) {
      state.current = updated;
      await refreshNotesList(updated.id);
      showDeckToast('Pasted image saved');
    }
  };
  reader.readAsDataURL(file);
}

async function attachClipboardFallback(): Promise<void> {
  if (!state.current) return;
  const updated = await invokeTauri<NoteDetail | null>('notes_attach_clipboard', { id: state.current.id }).catch(() => null);
  if (updated) {
    state.current = updated;
    await refreshNotesList(updated.id);
    showDeckToast('Pasted image saved');
  }
}

function showNotesFeedback(msg: string): void {
  showDeckToast(msg);
  const meta = $('c-meta');
  if (meta) {
    meta.textContent = msg;
    setTimeout(() => updateClassicMetaText(), 1400);
  }
}

async function appendDroppedLinkToCurrentNote(url: string): Promise<void> {
  const safe = safeHttpUrl(url);
  if (!safe) {
    showNotesFeedback('Not supported');
    return;
  }
  if (!state.current) {
    const created = await invokeTauri<NoteDetail>('notes_save', {
      id: null,
      title: 'Saved Links',
      text: safe,
      pin: false,
      color: 0,
      theme: 'default',
      html: `<div><a class="qn-link" href="${escHtmlText(safe)}">${escHtmlText(safe)}</a></div>`
    }).catch(() => null);
    if (created) {
      state.current = created;
      state.curId = created.id;
      await refreshNotesList(created.id);
      showNotesFeedback('Link saved');
    }
    return;
  }
  const cur = state.current;
  const linkDiv = `<div><a class="qn-link" href="${escHtmlText(safe)}">${escHtmlText(safe)}</a></div>`;
  const nextText = cur.text ? `${cur.text}\n${safe}` : safe;
  const nextHtml = cur.html ? `${cur.html}${linkDiv}` : `${cur.text ? `<div>${escHtmlText(cur.text)}</div>` : ''}${linkDiv}`;
  cur.text = nextText;
  cur.html = nextHtml;
  await persistCurrent(false);
  showNotesFeedback('Link saved');
}

async function attachDroppedFilesToCurrentNote(paths: string[]): Promise<void> {
  const imgPaths: string[] = [];
  const urlPaths: string[] = [];
  let unsupportedCount = 0;

  for (const raw of paths) {
    const p = String(raw || '').trim();
    if (!p) continue;
    if (/\.(png|jpe?g|webp|gif)$/i.test(p)) {
      imgPaths.push(p);
    } else if (/\.url$/i.test(p)) {
      urlPaths.push(p);
    } else {
      unsupportedCount++;
    }
  }

  for (const up of urlPaths) {
    const resolved = await invokeTauri<string | null>('notes_read_url_file', { path: up }).catch(() => null);
    if (resolved) {
      await appendDroppedLinkToCurrentNote(resolved);
    } else {
      unsupportedCount++;
    }
  }

  if (imgPaths.length) {
    let target = state.current;
    if (!target) {
      const created = await invokeTauri<NoteDetail>('notes_save', {
        id: null,
        title: 'Dropped Screenshots',
        text: '',
        pin: false,
        color: 0,
        theme: 'default',
        html: ''
      }).catch(() => null);
      if (!created) return;
      target = created;
      state.current = created;
      state.curId = created.id;
    }
    const targetId = target.id;
    let attached = 0;
    for (const p of imgPaths) {
      const updated = await invokeTauri<NoteDetail>('notes_attach_path', {
        id: targetId,
        path: p
      }).catch(() => null);
      if (updated) {
        state.current = updated;
        attached++;
      } else {
        unsupportedCount++;
      }
    }
    if (attached > 0) {
      await refreshNotesList(targetId);
      showNotesFeedback(attached === 1 ? 'Screenshot attached' : `${attached} images attached`);
      return;
    }
  }

  if (unsupportedCount > 0 && !urlPaths.length) {
    showNotesFeedback('Not supported');
  }
}

async function attachDroppedTextToCurrentNote(rawText: string): Promise<void> {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  const firstUrl = lines.map((l) => safeHttpUrl(l)).find((u): u is string => !!u);
  if (firstUrl) {
    await appendDroppedLinkToCurrentNote(firstUrl);
    return;
  }
  const clean = String(rawText || '').trim();
  if (!clean) {
    showNotesFeedback('Not supported');
    return;
  }
  if (!state.current) {
    const created = await invokeTauri<NoteDetail>('notes_save', {
      id: null,
      title: 'Quick Note',
      text: clean,
      pin: false,
      color: 0,
      theme: 'default',
      html: `<div>${escHtmlText(clean)}</div>`
    }).catch(() => null);
    if (created) {
      state.current = created;
      state.curId = created.id;
      await refreshNotesList(created.id);
      showNotesFeedback('Text added');
    }
    return;
  }
  const cur = state.current;
  cur.text = cur.text ? `${cur.text}\n${clean}` : clean;
  cur.html = cur.html ? `${cur.html}<div>${escHtmlText(clean)}</div>` : `<div>${escHtmlText(cur.text)}</div>`;
  await persistCurrent(false);
  showNotesFeedback('Text added');
}

export function clearNotesShotCache(): void {
  shotCache.clear();
  state.dirty = false;
  appState.notesPinnedOpen = false;
  syncHoldOpenUi();
}

export function closeDeckNotes(): void {
  const deck = $('view-control-deck');
  if (!state.deckOpen && !deck?.classList.contains('notes-open')) return;
  void flushDirtyIfNeeded();
  state.deckOpen = false;
  deck?.classList.remove('notes-open');
  $('deck-notes-btn')?.classList.remove('on');
  $('qn-d-pv')?.classList.remove('on');
  $('qn-d-cf')?.classList.remove('on');
  clearNotesShotCache();
}

export function openDeckNotes(): void {
  if (!isNotesEnabled()) return;
  const deck = $('view-control-deck');
  if (!deck) return;
  bus.emit('prayer:close');
  bus.emit('weather:close-deck');
  bus.emit('widgets:close-deck');
  closeDeckTrayPane();
  closeDeckSub();
  state.deckOpen = true;
  deck.classList.add('notes-open');
  $('deck-notes-btn')?.classList.add('on');
  void refreshNotesList();
}

export function toggleDeckNotes(): void {
  if (!isNotesEnabled()) return;
  if (state.deckOpen) closeDeckNotes();
  else openDeckNotes();
}

export function openClassicNotes(): void {
  if (!isNotesEnabled()) return;
  state.classicList = false;
  $('c-pv')?.classList.remove('on');
  $('c-cf')?.classList.remove('on');
  void refreshNotesList();
}

export function syncNotesVisibilityFromSettings(): void {
  const enabled = isNotesEnabled();
  const btn = $('deck-notes-btn');
  if (btn) btn.style.display = enabled ? '' : 'none';
  if (!enabled && state.deckOpen) {
    closeDeckNotes();
  }
}

export function initNotes(): void {
  const setIc = (id: string, p: string, sz = 14): void => {
    const el = $(id);
    if (el) el.innerHTML = ICON(p, sz, 1.8);
  };
  setIc('qn-d-hold', SVG_PATHS.hold, 13);
  setIc('qn-d-snip', SVG_PATHS.snip);
  setIc('qn-d-pin', SVG_PATHS.pin);
  setIc('qn-d-copy', SVG_PATHS.copy);
  setIc('qn-d-edit', SVG_PATHS.pen);
  const dSave = $('qn-d-save');
  if (dSave) dSave.innerHTML = ICON(SVG_PATHS.save, 13, 1.9);

  setIc('c-pin', SVG_PATHS.pin, 12);
  setIc('c-snip', SVG_PATHS.snip, 13);
  setIc('c-copy', SVG_PATHS.copy, 13);
  const cEdit = $('c-edit-btn');
  if (cEdit) cEdit.innerHTML = ICON(SVG_PATHS.pen, 13, 1.9);
  const cSave = $('c-save-btn');
  if (cSave) cSave.innerHTML = ICON(SVG_PATHS.save, 13, 1.9);

  const openNoteLink = (url: string): void => {
    void invokeTauri('open_url', { url }).catch(() => {});
  };

  const dEd = $('qn-d-text');
  if (dEd) {
    deckRich = attachRichController({
      editorEl: dEd,
      allowThemePicker: false,
      onLinkClick: openNoteLink,
      onChange: (text, html) => {
        if (!state.current) return;
        state.current.text = text;
        state.current.html = html;
        state.current.updated_at_ms = Date.now();
        state.dirty = true;
        classicRich?.setContent(text, html);
        renderLists();
        updateClassicMetaText();
      },
      onImagePaste: (f) => void attachPastedFile(f),
      onImagePasteFallback: () => void attachClipboardFallback()
    });
  }

  const cEd = $('c-text');
  if (cEd) {
    classicRich = attachRichController({
      editorEl: cEd,
      allowThemePicker: false,
      onLinkClick: openNoteLink,
      onChange: (text, html) => {
        if (!state.current) return;
        state.current.text = text;
        state.current.html = html;
        state.current.updated_at_ms = Date.now();
        state.dirty = true;
        deckRich?.setContent(text, html);
        renderLists();
        updateClassicMetaText();
      },
      onImagePaste: (f) => void attachPastedFile(f),
      onImagePasteFallback: () => void attachClipboardFallback()
    });
  }

  syncNotesVisibilityFromSettings();
  void migrateLegacyNoteIfNeeded();

  $('deck-notes-btn')?.addEventListener('click', () => {
    toggleDeckNotes();
  });

  bus.on('notes:close-deck', () => closeDeckNotes());
  bus.on('notes:open-classic', () => openClassicNotes());
  bus.on('notes:clear-cache', () => clearNotesShotCache());
  bus.on<string[]>('notes:drop-files', (paths) => void attachDroppedFilesToCurrentNote(paths));
  bus.on<string>('notes:drop-text', (text) => void attachDroppedTextToCurrentNote(text));
  bus.on<string>('deck:close-other-panels', (who) => {
    if (who !== 'notes') closeDeckNotes();
  });
  bus.on('settings:updated', () => syncNotesVisibilityFromSettings());

  // Deck events
  $('qn-d-hold')?.addEventListener('click', () => toggleHoldNotesOpen());
  $('qn-d-new')?.addEventListener('click', () => void createNewNote('deck'));
  $('qn-d-dot')?.addEventListener('click', () => void cycleColor());
  $('qn-d-pin')?.addEventListener('click', () => void togglePin());
  $('qn-d-snip')?.addEventListener('click', () => void triggerSnip());
  $('qn-d-copy')?.addEventListener('click', () => void copyNoteText('deck'));
  $('qn-d-edit')?.addEventListener('click', () => {
    state.edit = true;
    syncModeUi();
    focusInput($('qn-d-text'));
  });
  $('qn-d-save')?.addEventListener('click', async () => {
    state.edit = false;
    await persistCurrent(true);
    syncModeUi();
  });
  $('qn-d-pv-del')?.addEventListener('click', () => {
    if (previewShotName) void removeShotFromCurrent(previewShotName);
  });
  $('qn-d-pv-x')?.addEventListener('click', () => {
    previewShotName = '';
    $('qn-d-pv')?.classList.remove('on');
  });

  $('qn-d-list')?.addEventListener('click', async (e) => {
    const delBtn = (e.target as Element | null)?.closest('.qn-row-del') as HTMLElement | null;
    if (delBtn?.dataset.delId) {
      e.stopPropagation();
      askDelete($('qn-d-cf'), delBtn.dataset.delId);
      return;
    }
    const row = (e.target as Element | null)?.closest('.qn-item') as HTMLElement | null;
    if (!row?.dataset.id) return;
    await flushDirtyIfNeeded();
    state.curId = row.dataset.id;
    state.edit = false;
    state.dirty = false;
    await loadCurrentDetail(row.dataset.id);
    renderAllNotes();
  });

  $('qn-d-title')?.addEventListener('input', (e) => {
    if (!state.current) return;
    state.current.title = (e.target as HTMLInputElement).value;
    state.dirty = true;
    const ct = $('c-title') as HTMLInputElement | null;
    if (ct) ct.value = state.current.title;
    renderLists();
  });

  // Classic events
  $('btn-c-new')?.addEventListener('click', () => void createNewNote('classic'));
  $('btn-c-mode')?.addEventListener('click', () => {
    state.classicList = !state.classicList;
    renderClassicEditor();
  });
  $('btn-c-list-back')?.addEventListener('click', () => {
    state.classicList = false;
    renderClassicEditor();
  });
  $('c-dot')?.addEventListener('click', () => void cycleColor());
  $('c-pin')?.addEventListener('click', () => void togglePin());
  $('c-snip')?.addEventListener('click', () => void triggerSnip());
  $('c-copy')?.addEventListener('click', () => void copyNoteText('classic'));
  $('c-edit-btn')?.addEventListener('click', () => {
    state.edit = true;
    syncModeUi();
    focusInput($('c-text'));
  });
  $('c-save-btn')?.addEventListener('click', async () => {
    state.edit = false;
    await persistCurrent(true);
    syncModeUi();
  });
  $('c-pv-del')?.addEventListener('click', () => {
    if (previewShotName) void removeShotFromCurrent(previewShotName);
  });
  $('c-pv-x')?.addEventListener('click', () => {
    previewShotName = '';
    $('c-pv')?.classList.remove('on');
  });

  $('c-notes-list')?.addEventListener('click', async (e) => {
    const delBtn = (e.target as Element | null)?.closest('.qn-row-del') as HTMLElement | null;
    if (delBtn?.dataset.delId) {
      e.stopPropagation();
      askDelete($('c-cf'), delBtn.dataset.delId);
      return;
    }
    const row = (e.target as Element | null)?.closest('.qn-crow') as HTMLElement | null;
    if (!row?.dataset.id) return;
    await flushDirtyIfNeeded();
    state.curId = row.dataset.id;
    state.classicList = false;
    state.edit = false;
    state.dirty = false;
    await loadCurrentDetail(row.dataset.id);
    renderAllNotes();
  });

  $('c-title')?.addEventListener('input', (e) => {
    if (!state.current) return;
    state.current.title = (e.target as HTMLInputElement).value;
    state.dirty = true;
    const dt = $('qn-d-title') as HTMLInputElement | null;
    if (dt) dt.value = state.current.title;
    updateClassicMetaText();
    renderLists();
  });

  document.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest('#mx-notes-body [data-c], #view-notepad [data-c]') as HTMLElement | null;
    if (!btn) return;
    btn.closest('.qn-cf')?.classList.remove('on');
    if (btn.dataset.c === 'yes') void confirmDeleteCurrent();
  });

  document.addEventListener('paste', (e) => {
    const active = document.activeElement;
    if (!active || !active.matches('#qn-d-title, #c-title')) return;
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((i) => i.type.startsWith('image/'));
    if (imgItem) {
      const f = imgItem.getAsFile();
      if (f && state.current) {
        e.preventDefault();
        void attachPastedFile(f);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if ($('qn-d-pv')?.classList.contains('on')) {
      $('qn-d-pv')?.classList.remove('on');
      return;
    }
    if ($('c-pv')?.classList.contains('on')) {
      $('c-pv')?.classList.remove('on');
      return;
    }
    if (appState.notesPinnedOpen) {
      appState.notesPinnedOpen = false;
      syncHoldOpenUi();
    }
    if (state.deckOpen) {
      closeDeckNotes();
    }
  });

  listenTauri<{ action?: string; id?: string }>('notes:changed', () => {
    if (state.deckOpen || appState.currentView === 'view-notepad') {
      shotCache.clear();
      void refreshNotesList();
    }
  });

  listenTauri<{ id?: string }>('notes:snip-attached', () => {
    appState.snipCapturing = false;
    if (snipSafetyTimer) {
      clearTimeout(snipSafetyTimer);
      snipSafetyTimer = 0;
    }
    void invokeTauri('focus_island').catch(() => {});
    showDeckToast('Snip attached · PNG saved');
    if (state.deckOpen || appState.currentView === 'view-notepad') {
      void refreshNotesList();
    }
  });

  document.getElementById('island')?.addEventListener('mouseenter', () => {
    if (appState.snipCapturing && Date.now() - snipStartedAt > 1200) {
      appState.snipCapturing = false;
      if (snipSafetyTimer) {
        clearTimeout(snipSafetyTimer);
        snipSafetyTimer = 0;
      }
    }
  });

  listenTauri('notes-shortcut', () => {
    if (!isNotesEnabled()) return;
    if (isDeckLayout()) {
      if (appState.currentView !== 'view-control-deck') {
        if (typeof window.openControlMenu === 'function') window.openControlMenu();
        if (!state.deckOpen) openDeckNotes();
      } else {
        toggleDeckNotes();
      }
    } else if (typeof window.switchView === 'function') {
      window.switchView('view-notepad', 'state-sub', 316, 292);
      openClassicNotes();
    }
  });
}
