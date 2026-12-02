// Spotlight: Smart local search (apps, folders, files, math) + browser URL resolver & launcher.
import { hasTauri, invokeTauri } from '../../core/tauri.js';

export const SEARCH_URL = 'https://www.google.com/search?q=';

export type SmartItemKind = 'app' | 'folder' | 'file' | 'math' | 'web';

export interface SmartResultItem {
  id: string;
  name: string;
  path: string;
  kind: SmartItemKind;
  icon: string;
  score: number;
}

export function isExplicitWebQuery(raw: string): boolean {
  const q = String(raw || '').trim();
  return /^https?:\/\/\S+$/i.test(q) || /^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(q);
}

export function resolveTarget(raw: string): string {
  const q = String(raw || '').trim();
  if (!q) return '';
  if (/^https?:\/\/\S+$/i.test(q)) return q;
  if (/^[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(q)) return `https://${q}`;
  return SEARCH_URL + encodeURIComponent(q);
}

export async function openInBrowser(browserId: string, raw: string): Promise<boolean> {
  const url = resolveTarget(raw);
  if (!url) return false;
  if (hasTauri && browserId) {
    try {
      await invokeTauri('spotlight_open', { browser: browserId, url });
      return true;
    } catch (err) {
      console.warn('[spotlight] open failed, using fallback:', err);
    }
  }
  window.open(url, '_blank', 'noopener');
  return true;
}

export function buildWebFallbackItem(query: string, browserName: string): SmartResultItem {
  const q = query.trim();
  const isUrl = isExplicitWebQuery(q);
  return {
    id: `web:${q}`,
    name: isUrl ? `Open ${q}` : `Search "${q}"`,
    path: `in ${browserName || 'Browser'}`,
    kind: 'web',
    icon: '',
    score: isUrl ? 1500 : 10,
  };
}

export function shouldUseSingleDetailView(localHits: ReadonlyArray<SmartResultItem>, rawQuery: string): boolean {
  if (isExplicitWebQuery(rawQuery)) return false;
  return localHits.length === 1;
}

export type SpotlightSubmitAction = 'web' | 'item' | 'noop';

export function resolveSubmitAction(
  browserMode: boolean,
  rawQuery: string,
  hasActiveItem: boolean,
): SpotlightSubmitAction {
  if (!String(rawQuery || '').trim()) return 'noop';
  if (browserMode) return 'web';
  return hasActiveItem ? 'item' : 'web';
}

export async function searchSmart(
  rawQuery: string,
  browserName: string,
): Promise<{ localHits: SmartResultItem[]; items: SmartResultItem[] }> {
  const q = rawQuery.trim();
  if (!q) return { localHits: [], items: [] };

  let localHits: SmartResultItem[] = [];
  if (hasTauri) {
    try {
      const res = await invokeTauri<SmartResultItem[]>('spotlight_search', { query: q });
      if (Array.isArray(res)) localHits = res;
    } catch {
      localHits = [];
    }
  }

  const webItem = buildWebFallbackItem(q, browserName);
  if (shouldUseSingleDetailView(localHits, q)) {
    return { localHits, items: localHits };
  }
  const items = isExplicitWebQuery(q)
    ? [webItem, ...localHits]
    : [...localHits, webItem];
  return { localHits, items };
}

export async function launchSmartItem(
  item: SmartResultItem,
  browserId: string,
  reveal = false,
): Promise<boolean> {
  if (item.kind === 'math') {
    const clean = item.name.replace(/^=\s*/, '').trim();
    if (clean) {
      try {
        await navigator.clipboard.writeText(clean);
      } catch {
        // clipboard fallback ignored in headless mock
      }
    }
    return true;
  }
  if (item.kind === 'web') {
    return openInBrowser(browserId, item.id.slice(4));
  }
  if (hasTauri) {
    try {
      await invokeTauri('spotlight_launch', {
        path: item.path,
        kind: item.kind,
        reveal,
      });
      return true;
    } catch (err) {
      console.warn('[spotlight] launch failed:', err);
      return false;
    }
  }
  return true;
}
