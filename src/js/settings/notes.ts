// Settings > Quick Notes tab: clean General/Folder box + scrolling notes list + full-panel Rich Note Detail view
import { S, commit } from './state.js';
import { sw } from './ui.js';
import {
  type NoteSummary,
  type NoteDetail,
  type NotesConfig,
  NOTE_COLORS,
  noteColorHex,
  applyNoteThemeToCard,
  sortNotes,
  formatNoteTime,
  escHtmlText,
  formatShortcutFromEvent
} from '../features/notes/helpers.js';
import { attachRichController, type RichEditorController } from '../features/notes/rich.js';

interface SettingsNotesState {
  summaries: NoteSummary[];
  current: NoteDetail | null;
  curId: string;
  detailOpen: boolean;
  editing: boolean;
  capturingKey: boolean;
  config: NotesConfig;
}

const st: SettingsNotesState = {
  summaries: [],
  current: null,
  curId: '',
  detailOpen: false,
  editing: false,
  capturingKey: false,
  config: {
    dir: '',
    default_dir: '',
    shortcut: 'Ctrl+Alt+N'
  }
};

const shotCache = new Map<string, string>();
let sdRich: RichEditorController | null = null;
let suppressSelfChangedUntil = 0;

const I = (path: string, s = 13, w = 1.9): string =>
  `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;

const SVG = {
  snip: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/>',
  pin: '<path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3M7 21v-7h10v7"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  back: '<polyline points="15 18 9 12 15 6"/>',
  chev: '<polyline points="9 18 15 12 9 6"/>'
};

function invokeCmd<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  const fn = window.__TAURI__?.core?.invoke;
  if (!fn) return Promise.resolve(null);
  return fn<T>(cmd, args).catch(() => null);
}

function rootEl(): HTMLElement | null {
  return document.getElementById('p-notes');
}

function isSettingsLight(): boolean {
  return document.getElementById('win')?.getAttribute('data-t') === 'light';
}

async function ensureShotUrl(id: string, shot: string): Promise<string> {
  const key = `${id}/${shot}`;
  const cached = shotCache.get(key);
  if (cached) return cached;
  const res = await invokeCmd<string>('notes_get_shot', { id, shot });
  if (res) {
    shotCache.set(key, res);
    return res;
  }
  return '';
}

function ensureOverlayNodes(): void {
  const win = document.getElementById('win');
  if (!win) return;
  if (!document.getElementById('qn-s-cf')) {
    const cf = document.createElement('div');
    cf.id = 'qn-s-cf';
    cf.className = 'qn-s-cf';
    cf.innerHTML = `<div class="qn-s-cfb"><b>Delete this note?</b><span>Its screenshots are deleted too. This cannot be undone.</span><div><button class="btn" id="qn-s-cf-no" type="button">Cancel</button><button class="btn dg" id="qn-s-cf-yes" type="button" style="background:#ff453a;color:#fff">Delete</button></div></div>`;
    win.appendChild(cf);
  }
  if (!document.getElementById('qn-s-lbx')) {
    const lbx = document.createElement('div');
    lbx.id = 'qn-s-lbx';
    lbx.className = 'qn-s-lbx';
    lbx.innerHTML = '<div id="qn-s-lbx-img"></div>';
    win.appendChild(lbx);
  }
}

export async function renderNotesTab(): Promise<void> {
  const pg = rootEl();
  if (!pg) return;
  ensureOverlayNodes();

  if (st.detailOpen && st.current) {
    const c = st.current;
    sdRich = null;
    pg.innerHTML = `
      <div class="qn-s-detail">
        <div class="qn-sd-top">
          <div class="qn-sd-left">
            <button class="btn" id="sd-back" type="button">${I(SVG.back, 13, 2.2)} Back</button>
            <div class="qn-sd-title-wrap">
              <span class="qn-s-dot" id="sd-dot" title="Change tag colour" style="background:${noteColorHex(c.color)}"></span>
              <input id="sd-title" value="${escHtmlText(c.title)}" placeholder="Untitled" ${st.editing ? '' : 'readonly'} spellcheck="false" autocomplete="off" />
              <span class="qn-sd-time">${escHtmlText(formatNoteTime(c.updated_at_ms))}</span>
            </div>
          </div>
          <div class="qn-sd-actions">
            <button class="btn" id="sd-snip" type="button" title="Attach Screenshot">${I(SVG.snip, 13, 1.9)} Snip</button>
            <button class="btn ${c.pin ? 'pri' : ''}" id="sd-pin" type="button" title="Pin note">${I(SVG.pin, 13, 1.9)} ${c.pin ? 'Pinned' : 'Pin'}</button>
            <button class="btn" id="sd-copy" type="button">${I(SVG.copy, 13, 1.9)} Copy</button>
            <button class="btn pri" id="sd-edit-btn" type="button">${st.editing ? `${I(SVG.save, 13, 2)} Save` : `${I(SVG.pen, 13, 1.9)} Edit`}</button>
            <button class="btn dg" id="sd-del" type="button" title="Delete">${I(SVG.trash, 13, 1.9)}</button>
          </div>
        </div>
        <div id="sd-fmt-bar" class="${st.editing ? '' : 'hidden'}"></div>
        <div class="qn-sd-body" id="sd-body">
          <div class="qn-sd-text ${st.editing ? '' : 'is-ro'}" id="sd-text" contenteditable="${st.editing ? 'true' : 'false'}" data-ph="Write note… Ctrl+V attaches a screenshot automatically" spellcheck="false"></div>
          <div class="qn-sd-shots-head"><span>Screenshots in this note · ${c.shots.length}</span><span style="font-weight:400">Stored with this note on disk · Ctrl+V to paste</span></div>
          ${c.shots.length ? `<div class="qn-sd-shots-grid">${c.shots.map((s, i) => `
            <div class="qn-sd-shot-card" data-si="${i}" data-shot="${escHtmlText(s)}">
              <img id="sd-shot-img-${i}" alt="Screenshot ${i + 1}" />
              <div class="qn-sd-shot-cap">
                <span>Screenshot ${i + 1}</span>
                ${st.editing ? `<button class="qn-sd-shot-rm" data-srm="${escHtmlText(s)}" type="button" title="Remove">×</button>` : ''}
              </div>
            </div>`).join('')}</div>` : '<div class="qn-s-empty-shots">No screenshots attached to this note yet. Click Snip or paste with Ctrl+V.</div>'}
        </div>
      </div>`;

    const edEl = document.getElementById('sd-text');
    const barEl = document.getElementById('sd-fmt-bar');
    const bodyEl = document.getElementById('sd-body');
    if (edEl && barEl) {
      sdRich = attachRichController({
        editorEl: edEl,
        barEl,
        allowThemePicker: true,
        onLinkClick: (url) => {
          void invokeCmd('open_url', { url });
        },
        onChange: (text, html) => {
          if (!st.current) return;
          st.current.text = text;
          st.current.html = html;
          st.current.updated_at_ms = Date.now();
        },
        onThemeChange: (themeId) => {
          if (!st.current) return;
          st.current.theme = themeId;
          applyNoteThemeToCard(bodyEl, themeId, isSettingsLight());
          void saveCurrentDetail(false);
        },
        onImagePaste: (file) => {
          if (!st.current) return;
          const targetId = st.current.id;
          const reader = new FileReader();
          reader.onload = async () => {
            const dataUrl = typeof reader.result === 'string' ? reader.result : '';
            if (!dataUrl) return;
            const updated = await invokeCmd<NoteDetail>('notes_attach_image', { id: targetId, dataUrl });
            if (updated) {
              st.current = updated;
              await loadNotesTabData(true);
            }
          };
          reader.readAsDataURL(file);
        }
      });
      sdRich.setContent(c.text, c.html);
      sdRich.setTheme(c.theme || 'default');
      sdRich.setEditable(st.editing);
    }
    applyNoteThemeToCard(bodyEl, c.theme, isSettingsLight());

    const ti = document.getElementById('sd-title') as HTMLInputElement | null;
    if (ti) {
      ti.addEventListener('input', () => {
        if (st.current) st.current.title = ti.value;
      });
    }

    const noteId = c.id;
    c.shots.forEach((shotName, i) => {
      void ensureShotUrl(noteId, shotName).then((url) => {
        if (!url || !st.detailOpen || st.curId !== noteId) return;
        const img = document.getElementById(`sd-shot-img-${i}`) as HTMLImageElement | null;
        if (img) img.src = url;
      });
    });
    return;
  }

  const shortcutShown = S.notes?.shortcut || st.config.shortcut || 'Ctrl+Alt+N';
  const dirShown = st.config.dir || st.config.default_dir || '%LOCALAPPDATA%\\com.issei.island\\notes';
  const items = st.summaries;

  pg.innerHTML = `
    <div class="qn-s-fixed">
      <div class="lb">General</div>
      <div class="gp">
        <div class="rw">
          <div class="t">Enable Quick Notes<small>Shows Quick Notes in Control Deck &amp; Classic menu · Ctrl+V paste &amp; drag-drop image supported</small></div>
          <span class="qn-kbd" id="qn-s-sc">${st.capturingKey ? 'Press keys…' : escHtmlText(shortcutShown)}</span>
          <button class="btn sm" id="qn-s-sc-btn" type="button">${st.capturingKey ? 'Cancel' : 'Change'}</button>
          ${sw('notes.enabled', true)}
        </div>
        <div class="qn-s-meta-strip">
          <div class="qn-s-folder-grp">
            ${I(SVG.folder, 15, 1.9)}
            <span class="val" title="${escHtmlText(dirShown)}">${escHtmlText(dirShown)}</span>
            <button class="btn sm" id="qn-s-choose-dir" type="button">Choose</button>
            <button class="btn sm" id="qn-s-open-dir" type="button">Open</button>
          </div>
        </div>
      </div>
      <div class="lb qn-s-list-head"><span>Saved notes · ${items.length}</span><button class="btn sm pri" id="qn-s-new" type="button">+ New Note</button></div>
    </div>
    <div class="qn-s-list-wrap">
      ${items.map((x) => `
        <div class="rw qn-srow" data-note-open="${escHtmlText(x.id)}">
          <span class="qn-s-dot" style="background:${noteColorHex(x.color)}"></span>
          <div class="t">${escHtmlText(x.title || 'Untitled')}${x.pin ? ' 📌' : ''}<small>${escHtmlText(x.preview || 'Empty note')} · ${escHtmlText(formatNoteTime(x.updated_at_ms))}</small></div>
          <div class="qn-s-badges">
            ${x.shot_count ? `<span class="qn-s-shot-pill">${I(SVG.img, 12, 1.9)} ${x.shot_count}</span>` : ''}
            <button class="btn sm dg" data-note-del="${escHtmlText(x.id)}" type="button" title="Delete">${I(SVG.trash, 12, 1.9)}</button>
            <span style="color:var(--faint)">${I(SVG.chev, 14, 2)}</span>
          </div>
        </div>`).join('') || '<div class="qn-s-empty">No notes yet. Click + New Note to start.</div>'}
    </div>`;
}

export async function loadNotesTabData(preserveDetail = true): Promise<void> {
  const [cfg, list] = await Promise.all([
    invokeCmd<NotesConfig>('notes_get_config'),
    invokeCmd<NoteSummary[]>('notes_list')
  ]);
  if (cfg) st.config = cfg;
  if (Array.isArray(list)) st.summaries = sortNotes(list);
  if (preserveDetail && st.detailOpen && st.curId) {
    const d = await invokeCmd<NoteDetail>('notes_get', { id: st.curId });
    if (d) st.current = d;
    else {
      st.detailOpen = false;
      st.editing = false;
      st.current = null;
    }
  }
  await renderNotesTab();
}

export function closeNotesDetail(): void {
  st.detailOpen = false;
  st.editing = false;
  st.capturingKey = false;
  sdRich = null;
  shotCache.clear();
}

async function saveCurrentDetail(reloadUi = true): Promise<void> {
  if (!st.current) return;
  if (!reloadUi) suppressSelfChangedUntil = Date.now() + 900;
  const val = sdRich ? sdRich.readValue() : { text: st.current.text, html: st.current.html || '' };
  st.current.text = val.text;
  st.current.html = val.html;
  const saved = await invokeCmd<NoteDetail>('notes_save', {
    id: st.current.id || null,
    title: st.current.title,
    text: st.current.text,
    pin: st.current.pin,
    color: st.current.color,
    theme: st.current.theme || 'default',
    html: st.current.html || ''
  });
  if (saved) {
    st.current = saved;
    st.curId = saved.id;
  }
  if (reloadUi) await loadNotesTabData(true);
}

export function initNotesSettingsPage(): void {
  ensureOverlayNodes();

  const win = document.getElementById('win');
  if (!win) return;

  win.addEventListener('click', async (e) => {
    const t = e.target as HTMLElement | null;
    if (!t) return;

    if (t.closest('#qn-s-lbx')) {
      document.getElementById('qn-s-lbx')?.classList.remove('on');
      return;
    }
    if (t.closest('#qn-s-cf-no')) {
      document.getElementById('qn-s-cf')?.classList.remove('on');
      return;
    }
    if (t.closest('#qn-s-cf-yes')) {
      document.getElementById('qn-s-cf')?.classList.remove('on');
      if (st.curId) {
        shotCache.clear();
        await invokeCmd('notes_delete', { id: st.curId });
        st.detailOpen = false;
        st.editing = false;
        st.current = null;
        await loadNotesTabData(false);
      }
      return;
    }

    const pg = t.closest('#p-notes');
    if (!pg) return;

    if (t.closest('#qn-s-sc-btn')) {
      st.capturingKey = !st.capturingKey;
      await renderNotesTab();
      return;
    }
    if (t.closest('#qn-s-choose-dir')) {
      const picked = await invokeCmd<string | null>('notes_choose_dir');
      if (picked) {
        shotCache.clear();
        await loadNotesTabData(false);
      }
      return;
    }
    if (t.closest('#qn-s-open-dir')) {
      await invokeCmd('notes_open_dir');
      return;
    }
    if (t.closest('#qn-s-new')) {
      const created = await invokeCmd<NoteDetail>('notes_save', {
        id: null,
        title: '',
        text: '',
        pin: false,
        color: 0,
        theme: 'default',
        html: ''
      });
      if (created) {
        st.current = created;
        st.curId = created.id;
        st.detailOpen = true;
        st.editing = true;
        await loadNotesTabData(true);
        document.getElementById('sd-text')?.focus();
      }
      return;
    }
    if (t.closest('#sd-back')) {
      if (st.editing && st.current) {
        await saveCurrentDetail();
      }
      closeNotesDetail();
      await renderNotesTab();
      return;
    }
    if (t.closest('#sd-dot') && st.current) {
      st.current.color = (st.current.color + 1) % NOTE_COLORS.length;
      await saveCurrentDetail();
      return;
    }
    if (t.closest('#sd-pin') && st.current) {
      st.current.pin = !st.current.pin;
      await saveCurrentDetail();
      return;
    }
    if (t.closest('#sd-snip') && st.current) {
      if (st.editing) await saveCurrentDetail();
      await invokeCmd('notes_start_snip', { id: st.current.id });
      return;
    }
    if (t.closest('#sd-copy') && st.current) {
      try { await navigator.clipboard.writeText(st.current.text); } catch { /* ignore */ }
      return;
    }
    if (t.closest('#sd-edit-btn') && st.current) {
      if (st.editing) {
        st.editing = false;
        await saveCurrentDetail();
      } else {
        st.editing = true;
        await renderNotesTab();
        document.getElementById('sd-text')?.focus();
      }
      return;
    }
    if (t.closest('#sd-del') && st.current) {
      const cf = document.getElementById('qn-s-cf');
      const b = cf?.querySelector('b');
      if (b) b.textContent = `Delete "${st.current.title || 'Untitled'}"?`;
      cf?.classList.add('on');
      return;
    }

    const srm = t.closest('[data-srm]') as HTMLElement | null;
    if (srm?.dataset.srm && st.current) {
      e.stopPropagation();
      const shotName = srm.dataset.srm;
      const updated = await invokeCmd<NoteDetail>('notes_remove_shot', {
        id: st.current.id,
        shot: shotName
      });
      shotCache.delete(`${st.current.id}/${shotName}`);
      if (updated) st.current = updated;
      await loadNotesTabData(true);
      return;
    }

    const scard = t.closest('.qn-sd-shot-card') as HTMLElement | null;
    if (scard && st.current) {
      const shotName = scard.dataset.shot || st.current.shots[Number(scard.dataset.si || 0)];
      if (!shotName) return;
      const url = await ensureShotUrl(st.current.id, shotName);
      if (url) {
        const lbxImg = document.getElementById('qn-s-lbx-img');
        if (lbxImg) lbxImg.style.backgroundImage = `url(${url})`;
        document.getElementById('qn-s-lbx')?.classList.add('on');
      }
      return;
    }

    const delRow = t.closest('[data-note-del]') as HTMLElement | null;
    if (delRow?.dataset.noteDel) {
      e.stopPropagation();
      const targetId = delRow.dataset.noteDel;
      st.curId = targetId;
      const summary = st.summaries.find((x) => x.id === targetId);
      const cf = document.getElementById('qn-s-cf');
      const b = cf?.querySelector('b');
      if (b) b.textContent = `Delete "${summary?.title || 'Untitled'}"?`;
      cf?.classList.add('on');
      return;
    }

    const openRow = t.closest('[data-note-open]') as HTMLElement | null;
    if (openRow?.dataset.noteOpen) {
      const id = openRow.dataset.noteOpen;
      const d = await invokeCmd<NoteDetail>('notes_get', { id });
      if (d) {
        st.current = d;
        st.curId = d.id;
        st.detailOpen = true;
        st.editing = false;
        await renderNotesTab();
      }
    }
  });

  document.addEventListener('keydown', async (e) => {
    if (!st.capturingKey) return;
    if (e.key === 'Escape') {
      st.capturingKey = false;
      await renderNotesTab();
      return;
    }
    const spec = formatShortcutFromEvent(e);
    if (!spec) return;
    e.preventDefault();
    e.stopPropagation();
    st.capturingKey = false;
    const ok = await invokeCmd<boolean>('notes_set_shortcut', { shortcut: spec });
    if (ok !== false) {
      st.config.shortcut = spec;
      commit('notes.shortcut', spec);
    }
    await renderNotesTab();
  });

  try {
    window.__TAURI__?.event?.listen('notes:changed', () => {
      if (Date.now() < suppressSelfChangedUntil) return;
      const pg = rootEl();
      if (pg?.classList.contains('on')) {
        shotCache.clear();
        void loadNotesTabData(true);
      }
    });
  } catch {
    // ignore outside Tauri
  }
}
