import type { NextRequest } from 'next/server';

import { getSearchAccess } from '@/lib/config';
import { searchFromApi } from '@/lib/downstream';

import { GET } from '@/app/api/search/suggestions/route';

jest.mock('next/server', () => ({
  NextResponse: { json: (data: object) => ({ json: async () => data }) },
}));
jest.mock('@/lib/auth', () => ({
  getAuthInfoFromCookie: () => ({ username: 'viewer' }),
}));
jest.mock('@/lib/config', () => ({
  getSearchAccess: jest.fn(),
}));
jest.mock('@/lib/downstream', () => ({ searchFromApi: jest.fn() }));
jest.mock('@/lib/douban-search', () => ({
  searchCanonicalTitlesFromDouban: async () => ['星河 2'],
}));
jest.mock('@/lib/tmdb-search', () => ({
  searchCanonicalTitlesFromTmdb: async () => [],
}));

const site = { name: '电影天堂', key: 'dytt', api: 'https://example.invalid' };
const results = ['星河 2：远航', '星河 2：远航', '星河 2', '星河 2026'].map(
  (title, index) => ({
    title,
    id: String(index),
    source: 'dytt',
    source_name: '电影天堂',
    year: '2026',
    poster: '',
    episodes: [],
    episodes_titles: [],
  })
);
const signal = new AbortController().signal;
const request = {
  url: 'https://example.invalid/api/search/suggestions?q=星河%202',
  signal,
} as NextRequest;

describe('search suggestions', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    jest
      .mocked(getSearchAccess)
      .mockResolvedValue({ apiSites: [site], safeSearchEnabled: false });
    jest.mocked(searchFromApi).mockResolvedValue(results);
  });

  it('keeps season numbers, spaces, and punctuation and sorts exact titles first', async () => {
    const data = await (await GET(request)).json();
    expect(data.suggestions.map((item: { text: string }) => item.text)).toEqual(
      ['星河 2', '星河 2：远航', '星河 2026']
    );
    expect(searchFromApi).toHaveBeenCalledWith(site, '星河 2', {
      firstPageOnly: true,
      signal,
    });
  });

  it('only suggests titles cleared for the current user', async () => {
    jest
      .mocked(getSearchAccess)
      .mockResolvedValue({ apiSites: [site], safeSearchEnabled: true });
    const data = await (await GET(request)).json();
    expect(data.suggestions).toEqual([
      { text: '星河 2', type: 'exact', score: 2 },
    ]);
  });
});
