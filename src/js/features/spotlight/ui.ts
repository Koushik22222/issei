// Spotlight Smart Search: compact search bar + right browser switcher + smart local results with real icons.
import { bus } from '../../core/bus.js';
import { invokeTauri } from '../../core/tauri.js';
import { goCompact } from '../../core/views.js';
import {
  detectInstalled,
  browserById,
  logoHtml,
  loadChoice,
  saveChoice,
  shouldEnableSpotlightScroll,
  type BrowserInfo,
} from './browsers.js';
import {
  launchSmartItem,
  openInBrowser,
  resolveSubmitAction,
  searchSmart,
  shouldUseSingleDetailView,
  type SmartResultItem,
} from './search.js';

const SEARCH_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>';
const CHECK_SVG = '<svg class="sp-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const KIND_SVGS = {
  app: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  file: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  math: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="13" x2="12" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>',
};

let root: HTMLDivElement | null = null;
let input: HTMLInputElement | null = null;
let list: HTMLElement | null = null;
let browserBtn: HTMLButtonElement | null = null;

let installed: BrowserInfo[] = [];
let selectedBrowser = '';
let browserPickerOpen = false;
let results: SmartResultItem[] = [];
let localHits: SmartResultItem[] = [];
let activeIdx = 0;
let searchSeq = 0;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;

function pickSelectedBrowser(): void {
  const ids = installed.map((b) => b.id);
  if (ids.includes(selectedBrowser)) return;
  const saved = loadChoice();
  selectedBrowser = ids.includes(saved) ? saved : (ids[0] || 'chrome');
}

function updateBrowserButton(): void {
  const info = browserById(selectedBrowser) || { id: 'chrome', name: 'Browser', color: '#4285F4' };
  if (browserBtn) {
    browserBtn.innerHTML = logoHtml(info.id);
    browserBtn.title = browserPickerOpen
      ? `Web search in ${info.name} (click for smart search)`
      : `Browser: ${info.name} (click to search in browser)`;
    browserBtn.classList.toggle('open', browserPickerOpen);
    browserBtn.setAttribute('aria-expanded', String(browserPickerOpen));
  }
  if (input) {
    input.placeholder = browserPickerOpen ? `Search ${info.name}…` : 'Search';
  }
}

function itemIconHtml(item: SmartResultItem): string {
  if (item.icon) {
    return `<img class="sp-real-ico" src="${item.icon}" alt="" />`;
  }
  if (item.kind === 'web') {
    const info = browserById(selectedBrowser);
    return logoHtml(info?.id || 'chrome');
  }
  return KIND_SVGS[item.kind] || KIND_SVGS.file;
}

function renderBrowsers(): void {
  if (!list) return;
  list.innerHTML = '';
  list.classList.toggle('can-scroll', shouldEnableSpotlightScroll(installed.length));
  if (!installed.length) {
    const empty = document.createElement('div');
    empty.className = 'sp-empty';
    empty.textContent = 'No browsers found';
    list.appendChild(empty);
    return;
  }
  installed.forEach((b) => {
    const row = document.createElement('div');
    row.className = 'sp-row' + (b.id === selectedBrowser ? ' sel' : '');
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(b.id === selectedBrowser));
    row.dataset.id = b.id;
    row.style.setProperty('--sp-c', b.color);
    row.innerHTML = `${logoHtml(b.id)}<span class="sp-name"></span>${b.id === selectedBrowser ? CHECK_SVG : ''}`;
    const nameEl = row.querySelector<HTMLElement>('.sp-name');
    if (nameEl) nameEl.textContent = b.name;
    row.addEventListener('click', () => chooseBrowser(b.id));
    list!.appendChild(row);
  });
}

function renderResults(): void {
  if (!list) return;
  if (browserPickerOpen) {
    renderBrowsers();
    return;
  }

  list.innerHTML = '';
  const q = input?.value.trim() || '';
  if (!q) {
    list.classList.remove('can-scroll');
    const idle = document.createElement('div');
    idle.className = 'sp-idle';
    idle.textContent = 'Apps, folders, files or web…';
    list.appendChild(idle);
    return;
  }

  if (shouldUseSingleDetailView(localHits, q) && results[0]) {
    list.classList.remove('can-scroll');
    const it = results[0];
    const card = document.createElement('div');
    card.className = 'sp-detail';
    card.title = it.path;
    card.innerHTML = `
      <div class="sp-detail-ico">${itemIconHtml(it)}</div>
      <div class="sp-detail-meta">
        <div class="sp-detail-top">
          <span class="sp-detail-name"></span>
          <span class="sp-detail-kind"></span>
        </div>
        <div class="sp-detail-path"></div>
      </div>`;
    const nEl = card.querySelector<HTMLElement>('.sp-detail-name');
    const kEl = card.querySelector<HTMLElement>('.sp-detail-kind');
    const pEl = card.querySelector<HTMLElement>('.sp-detail-path');
    if (nEl) nEl.textContent = it.name;
    if (kEl) kEl.textContent = it.kind;
    if (pEl) pEl.textContent = it.path;
    card.addEventListener('click', (e) => {
      void activateItem(it, e.ctrlKey || e.metaKey);
    });
    list.appendChild(card);
    return;
  }

  list.classList.toggle('can-scroll', results.length > 2);
  results.forEach((it, idx) => {
    const row = document.createElement('div');
    row.className = 'sp-item' + (idx === activeIdx ? ' sel' : '');
    row.title = it.path;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(idx === activeIdx));
    row.innerHTML = `
      <div class="sp-item-ico">${itemIconHtml(it)}</div>
      <div class="sp-item-txt">
        <div class="sp-item-name"></div>
        <div class="sp-item-path"></div>
      </div>`;
    const nEl = row.querySelector<HTMLElement>('.sp-item-name');
    const pEl = row.querySelector<HTMLElement>('.sp-item-path');
    if (nEl) nEl.textContent = it.name;
    if (pEl) pEl.textContent = it.path;
    row.addEventListener('click', (e) => {
      void activateItem(it, e.ctrlKey || e.metaKey);
    });
    list!.appendChild(row);
  });
}

function chooseBrowser(id: string): void {
  if (!browserById(id)) return;
  selectedBrowser = id;
  saveChoice(id);
  updateBrowserButton();
  renderBrowsers();
  input?.focus();
}

function stepSelection(dir: number): void {
  if (browserPickerOpen) {
    if (installed.length < 2) return;
    const i = installed.findIndex((b) => b.id === selectedBrowser);
    const next = installed[(i + dir + installed.length) % installed.length];
    selectedBrowser = next.id;
    saveChoice(next.id);
    updateBrowserButton();
    renderBrowsers();
    list?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (results.length < 2) return;
  activeIdx = (activeIdx + dir + results.length) % results.length;
  renderResults();
  list?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
}

export function resetSpotlight(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  searchSeq++;
  browserPickerOpen = false;
  results = [];
  localHits = [];
  activeIdx = 0;
  if (input) input.value = '';
  updateBrowserButton();
  renderResults();
}

async function activateItem(item: SmartResultItem, reveal = false): Promise<void> {
  const ok = await launchSmartItem(item, selectedBrowser, reveal);
  if (ok) {
    resetSpotlight();
    goCompact();
  }
}

async function runQueryNow(): Promise<void> {
  const q = input?.value.trim() || '';
  if (!q) {
    searchSeq++;
    results = [];
    localHits = [];
    activeIdx = 0;
    renderResults();
    return;
  }
  const seq = ++searchSeq;
  const brName = browserById(selectedBrowser)?.name || 'Browser';
  const res = await searchSmart(q, brName);
  if (seq !== searchSeq) return;
  localHits = res.localHits;
  results = res.items;
  activeIdx = 0;
  renderResults();
}

function scheduleQuery(): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  const q = input?.value.trim() || '';
  if (!q) {
    void runQueryNow();
    return;
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void runQueryNow();
  }, 55);
}

async function submitCurrent(reveal = false): Promise<void> {
  const q = input?.value.trim() || '';
  const action = resolveSubmitAction(browserPickerOpen, q, Boolean(results[activeIdx]));
  if (action === 'noop') {
    input?.focus();
    return;
  }
  if (action === 'item' && results[activeIdx]) {
    await activateItem(results[activeIdx], reveal);
    return;
  }
  const ok = await openInBrowser(selectedBrowser, q);
  if (ok) {
    resetSpotlight();
    goCompact();
  }
}

async function loadBrowsers(): Promise<void> {
  installed = await detectInstalled();
  pickSelectedBrowser();
  updateBrowserButton();
  renderResults();
}

export function mountSpotlight(): boolean {
  const host = document.querySelector('#view-control-deck .mx-left');
  if (!host || document.getElementById('deck-spotlight')) return false;

  root = document.createElement('div');
  root.id = 'deck-spotlight';
  root.className = 'mx-card mx-spotlight';
  root.setAttribute('data-deck', 'spotlight');
  root.innerHTML = `
    <div class="sp-bar">
      <div class="sp-go" role="button" tabindex="0" title="Search" aria-label="Search">${SEARCH_SVG}</div>
      <input class="sp-input" type="text" placeholder="Search" spellcheck="false" autocomplete="off" aria-label="Search apps, files or web" />
      <button type="button" class="sp-browser-btn" title="Choose browser" aria-label="Choose browser"></button>
    </div>
    <div class="sp-list" role="listbox" aria-label="Search results"></div>`;
  host.prepend(root);

  input = root.querySelector('.sp-input');
  list = root.querySelector('.sp-list');
  browserBtn = root.querySelector('.sp-browser-btn');
  const go = root.querySelector('.sp-go');

  updateBrowserButton();
  renderResults();

  go?.addEventListener('click', () => {
    void submitCurrent();
  });
  go?.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent;
    if (ke.key === 'Enter' || ke.key === ' ') {
      ke.preventDefault();
      void submitCurrent();
    }
  });

  browserBtn?.addEventListener('click', () => {
    browserPickerOpen = !browserPickerOpen;
    updateBrowserButton();
    if (!browserPickerOpen && input?.value.trim()) {
      void runQueryNow();
    } else {
      renderResults();
    }
    input?.focus();
  });

  input?.addEventListener('input', () => {
    if (browserPickerOpen) return;
    scheduleQuery();
  });

  input?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submitCurrent(e.ctrlKey || e.metaKey);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      resetSpotlight();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepSelection(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepSelection(-1);
    }
  });

  bus.on('view:go-compact', () => resetSpotlight());
  bus.on('spotlight:reset', () => resetSpotlight());
  void invokeTauri('spotlight_warmup').catch(() => {});
  void loadBrowsers();
  return true;
}
