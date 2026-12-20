/** @jest-environment node */
import type { NextRequest } from 'next/server';
import { ReadableStream } from 'stream/web';
import { TextDecoder, TextEncoder } from 'util';

import { getAvailableApiSites, isSafeSearchEnabledForUser } from '@/lib/config';
import { searchCanonicalTitlesFromDouban } from '@/lib/douban-search';
import { searchFromApi } from '@/lib/downstream';

import { GET } from '@/app/api/search/ws/route';

// Jest 27's node environment does not expose the runtime's Fetch globals.
jest.mock('next/server', () => ({ NextResponse: {} }));
Object.assign(global, {
  ReadableStream,
  TextEncoder,
  Response: class {
    constructor(public body: ReadableStream) {}
  },
});

jest.mock('@/lib/auth', () => ({
  getAuthInfoFromCookie: () => ({ username: 'viewer' }),
}));
jest.mock('@/lib/config', () => ({
  getAvailableApiSites: jest.fn(),
  isSafeSearchEnabledForUser: jest.fn(),
}));
jest.mock('@/lib/downstream', () => ({ searchFromApi: jest.fn() }));
jest.mock('@/lib/douban-search', () => ({
  searchCanonicalTitlesFromDouban: jest.fn(),
}));
jest.mock('@/lib/tmdb-search', () => ({
  searchCanonicalTitlesFromTmdb: async () => [],
}));

const dytt = { key: 'dytt', name: '电影天堂', api: 'https://example.invalid' };
const backup = { ...dytt, key: 'backup', name: '备用' };
const item = {
  title: '星河',
  year: '2026',
  id: '1',
  source: 'dytt',
  source_name: '电影天堂',
  poster: '',
  episodes: ['https://example.invalid/test.m3u8'],
  episodes_titles: ['正片'],
  douban_id: 101,
};
const request = () =>
  ({
    url: 'http://localhost/api/search/ws?q=test&progressive=1',
    signal: new AbortController().signal,
  } as NextRequest);
async function openReader() {
  const response = await GET(request());
  if (!response.body) throw new Error('missing search response');
  return response.body.getReader();
}

const readEvent = async (reader: ReadableStreamDefaultReader<Uint8Array>) =>
  JSON.parse(new TextDecoder().decode((await reader.read()).value).slice(6));

describe('streaming search', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(getAvailableApiSites).mockResolvedValue([backup, dytt]);
    jest.mocked(isSafeSearchEnabledForUser).mockResolvedValue(false);
  });

  it('starts the preferred source first without stalling a faster backup', async () => {
    let release!: () => void;
    jest.mocked(searchFromApi).mockImplementation(async (site) => {
      if (site.key === 'dytt')
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      return [{ ...item, source: site.key }];
    });
    const reader = await openReader();
    expect((await readEvent(reader)).preferredSources).toBe(1);
    expect(jest.mocked(searchFromApi).mock.calls.map(([s]) => s.key)).toEqual([
      'dytt',
      'backup',
    ]);
    expect((await readEvent(reader)).source).toBe('backup');
    release();
    expect((await readEvent(reader)).source).toBe('dytt');
    expect(await readEvent(reader)).toMatchObject({
      type: 'complete',
      completedSources: 2,
      totalResults: 2,
    });
  });

  it('only streams already trusted first-page results and counts each source once', async () => {
    jest.mocked(getAvailableApiSites).mockResolvedValue([dytt]);
    jest.mocked(isSafeSearchEnabledForUser).mockResolvedValue(true);
    jest.mocked(searchCanonicalTitlesFromDouban).mockResolvedValue([]);
    const unsafe = { ...item, id: '2', douban_id: 0 };
    jest
      .mocked(searchFromApi)
      .mockImplementation(async (_site, _query, options) => {
        options?.onFirstPage?.([item, unsafe], true);
        return [item, unsafe, { ...item, id: '3' }];
      });
    const reader = await openReader();
    await readEvent(reader);
    expect(await readEvent(reader)).toMatchObject({
      type: 'source_partial',
      results: [item],
    });
    expect(await readEvent(reader)).toMatchObject({
      type: 'source_result',
      results: [{ ...item, id: '3' }],
    });
    expect(await readEvent(reader)).toMatchObject({
      type: 'complete',
      completedSources: 1,
      totalResults: 2,
    });
  });

  it('sends an exact title only after validation, ahead of unrelated slow checks', async () => {
    jest.mocked(getAvailableApiSites).mockResolvedValue([dytt]);
    jest.mocked(isSafeSearchEnabledForUser).mockResolvedValue(true);
    const exact = { ...item, title: 'test', douban_id: 0 };
    const other = { ...item, id: '2', douban_id: 0 };
    let finish!: () => void;
    jest
      .mocked(searchCanonicalTitlesFromDouban)
      .mockImplementation(async (title) => {
        if (title !== 'test')
          await new Promise<void>((resolve) => {
            finish = resolve;
          });
        return [title];
      });
    jest
      .mocked(searchFromApi)
      .mockImplementation(async (_site, _query, options) => {
        options?.onFirstPage?.([other, exact], false);
        return [other, exact];
      });
    const reader = await openReader();
    await readEvent(reader);
    expect(await readEvent(reader)).toMatchObject({
      type: 'source_partial',
      results: [exact],
    });
    finish();
    expect(await readEvent(reader)).toMatchObject({
      type: 'source_result',
      results: [other],
    });
    expect(searchCanonicalTitlesFromDouban).toHaveBeenCalledTimes(2);
  });

  it('stops scheduling additional sites when the client disconnects', async () => {
    jest.mocked(getAvailableApiSites).mockResolvedValue(
      Array.from({ length: 24 }, (_, index) => ({
        ...backup,
        key: String(index),
      }))
    );
    jest.mocked(searchFromApi).mockImplementation(
      (_site, _q, options) =>
        new Promise((resolve) => {
          options?.signal?.addEventListener('abort', () => resolve([]));
        })
    );
    const reader = await openReader();
    await readEvent(reader);
    await reader.cancel();
    expect(searchFromApi).toHaveBeenCalledTimes(16);
    expect(jest.mocked(searchFromApi).mock.calls[0][2]?.signal?.aborted).toBe(
      true
    );
  });
});
