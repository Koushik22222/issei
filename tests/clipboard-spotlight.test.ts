import { describe, expect, it } from 'vitest';
import { clipFileName, clipHashString, clipPathKey } from '../src/js/features/clipboard/index.js';
import {
  SEARCH_URL,
  buildWebFallbackItem,
  isExplicitWebQuery,
  resolveSubmitAction,
  resolveTarget,
  shouldUseSingleDetailView,
  type SmartResultItem,
} from '../src/js/features/spotlight/search.js';
import { browserById, shouldEnableSpotlightScroll } from '../src/js/features/spotlight/browsers.js';

describe('clipboard key normalization and spotlight URL resolution', () => {
  it('normalizes Windows/POSIX paths and extracts filenames', () => {
    expect(clipPathKey('C:/Users/Test/Pictures/Screens///')).toBe('c:\\users\\test\\pictures\\screens');
    expect(clipFileName('C:\\Users\\Test\\shot_01.png')).toBe('shot_01.png');
    expect(clipFileName('/tmp/export/clip.txt')).toBe('clip.txt');
  });

  it('produces deterministic FNV-1a length-tagged hashes', () => {
    const h1 = clipHashString('hello inex');
    const h2 = clipHashString('hello inex');
    const h3 = clipHashString('hello world');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1.endsWith(':10')).toBe(true);
  });

  it('resolves explicit URLs, bare domains, and web search queries in Spotlight', () => {
    expect(resolveTarget('')).toBe('');
    expect(resolveTarget('   ')).toBe('');
    expect(resolveTarget('https://github.com/inrwxyz')).toBe('https://github.com/inrwxyz');
    expect(resolveTarget('example.com/docs?q=1')).toBe('https://example.com/docs?q=1');
    expect(resolveTarget('rust cargo test')).toBe(`${SEARCH_URL}rust%20cargo%20test`);
    expect(browserById('edge')?.name).toBe('Edge');
    expect(browserById('firefox')?.name).toBe('Firefox');
    expect(browserById('unknown-browser')).toBeNull();
  });

  it('enables Spotlight browser list scrolling only when more than 2 browsers are installed', () => {
    expect(shouldEnableSpotlightScroll(0)).toBe(false);
    expect(shouldEnableSpotlightScroll(1)).toBe(false);
    expect(shouldEnableSpotlightScroll(2)).toBe(false);
    expect(shouldEnableSpotlightScroll(3)).toBe(true);
    expect(shouldEnableSpotlightScroll(6)).toBe(true);
  });

  it('chooses single-item detail view only for a sole local hit and non-URL queries', () => {
    const sampleApp: SmartResultItem = {
      id: 'app:C:\\Apps\\Code.exe',
      name: 'Visual Studio Code',
      path: 'C:\\Apps\\Code.exe',
      kind: 'app',
      icon: 'data:image/png;base64,AA==',
      score: 1090,
    };
    const sampleFolder: SmartResultItem = {
      id: 'folder:C:\\Users\\Demo\\Downloads',
      name: 'Downloads',
      path: 'C:\\Users\\Demo\\Downloads',
      kind: 'folder',
      icon: '',
      score: 1040,
    };

    expect(isExplicitWebQuery('https://github.com')).toBe(true);
    expect(isExplicitWebQuery('youtube.com/watch')).toBe(true);
    expect(isExplicitWebQuery('downloads')).toBe(false);

    expect(shouldUseSingleDetailView([sampleApp], 'code')).toBe(true);
    expect(shouldUseSingleDetailView([sampleApp, sampleFolder], 'o')).toBe(false);
    expect(shouldUseSingleDetailView([], 'missing')).toBe(false);
    expect(shouldUseSingleDetailView([sampleApp], 'code.com')).toBe(false);

    const web = buildWebFallbackItem('downloads', 'Chrome');
    expect(web.kind).toBe('web');
    expect(web.path).toBe('in Chrome');
  });

  it('routes Spotlight submit directly to selected browser whenever browser mode is active', () => {
    expect(resolveSubmitAction(true, '', true)).toBe('noop');
    expect(resolveSubmitAction(true, '  ', false)).toBe('noop');
    expect(resolveSubmitAction(true, 'react docs', true)).toBe('web');
    expect(resolveSubmitAction(true, 'spotify', false)).toBe('web');
    expect(resolveSubmitAction(false, 'spotify', true)).toBe('item');
    expect(resolveSubmitAction(false, 'random query', false)).toBe('web');
    expect(resolveSubmitAction(false, '', false)).toBe('noop');
  });
});
