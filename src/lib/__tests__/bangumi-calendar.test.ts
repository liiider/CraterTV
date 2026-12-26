import type { NextRequest } from 'next/server';

import type { AdminConfig } from '@/lib/admin.types';
import {
  animeSelection,
  BangumiCalendarData,
  dailyItems,
} from '@/lib/bangumi.client';
import { getBroadcastAccess } from '@/lib/bangumi-access';
import { seasonDates } from '@/lib/bangumi-catalog';
import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';

import { POST as saveGroup } from '@/app/api/admin/user/route';
import { GET, POST } from '@/app/api/bangumi/calendar/route';
import { POST as catalog } from '@/app/api/bangumi/catalog/route';

jest.mock('next/server', () => ({
  NextResponse: {
    json: (data: unknown, options: ResponseInit = {}) => ({
      status: 200,
      ...options,
      json: async () => data,
    }),
  },
}));
jest.mock('@/lib/db', () => ({ db: { saveAdminConfig: jest.fn() } }));
jest.mock('@/lib/config', () => ({ getConfig: jest.fn() }));

const request = (username?: string, body?: object) =>
  ({
    cookies: {
      get: () => username && { value: JSON.stringify({ username }) },
    },
    json: async () => body,
  } as unknown as NextRequest);

const upstream = jest.fn();
const oldFetch = global.fetch;
const oldEnv = process.env;
let config: AdminConfig;

beforeEach(() => {
  jest.resetAllMocks();
  process.env = {
    ...oldEnv,
    NEXT_PUBLIC_STORAGE_TYPE: 'redis',
    USERNAME: 'owner',
  };
  config = {
    SiteConfig: { SiteInterfaceCacheTime: 300 },
    SourceConfig: [{ key: 'a' }],
    UserConfig: {
      Users: [{ username: 'viewer', role: 'user', tags: ['legacy'] }],
      Tags: [
        { name: 'legacy', enabledApis: ['a'] },
        { name: 'off', enabledApis: [], dailyBroadcastEnabled: false },
        { name: 'on', enabledApis: [], dailyBroadcastEnabled: true },
      ],
    },
  } as AdminConfig;
  jest.mocked(getConfig).mockResolvedValue(config);
  global.fetch = upstream.mockResolvedValue({ ok: true, json: async () => [] });
});

afterEach(() => {
  global.fetch = oldFetch;
  process.env = oldEnv;
});

it.each([
  { tags: undefined, expected: 200 },
  { tags: [], expected: 200 },
  { tags: ['legacy'], expected: 403 },
  { tags: ['off'], expected: 403 },
  { tags: ['missing'], expected: 403 },
  { tags: ['on'], expected: 200 },
  { tags: ['on', 'off'], expected: 200 },
])('enforces group permissions for $tags', async ({ tags, expected }) => {
  config.UserConfig.Users[0].tags = tags;
  // 首屏选项只取决于站内权限，不需要等上游排期。
  expect((await getBroadcastAccess(request('viewer'))).status).toBe(expected);
  expect(upstream).not.toHaveBeenCalled();
  for (const handler of [GET, POST]) {
    const result = await handler(request('viewer'));
    expect(result.status).toBe(expected);
    expect(result.headers).toMatchObject({
      'Cache-Control': 'private, no-store',
    });
  }
  expect(getConfig).toHaveBeenCalledWith({ requireFresh: true });
  expect(upstream).toHaveBeenCalledTimes(expected === 200 ? 2 : 0);
});

it('fails closed for unauthenticated, missing and banned users or config errors', async () => {
  config.UserConfig.Users[0].banned = true;
  expect((await GET(request())).status).toBe(401);
  expect((await GET(request('missing'))).status).toBe(403);
  expect((await GET(request('viewer'))).status).toBe(403);
  jest.mocked(getConfig).mockRejectedValueOnce(new Error('offline'));
  expect((await GET(request('viewer'))).status).toBe(503);
  expect(upstream).not.toHaveBeenCalled();
});

it('allows authenticated local mode without group storage', async () => {
  process.env.NEXT_PUBLIC_STORAGE_TYPE = 'localstorage';
  process.env.PASSWORD = 'test-only';
  const local = {
    cookies: {
      get: () => ({
        value: JSON.stringify({ password: process.env.PASSWORD }),
      }),
    },
  } as unknown as NextRequest;
  expect((await POST(request())).status).toBe(401);
  expect((await POST(local)).status).toBe(200);
  expect(getConfig).not.toHaveBeenCalled();
});

it('keeps upstream errors separate from permission failures', async () => {
  config.UserConfig.Users[0].tags = [];
  upstream.mockRejectedValueOnce(new Error('private upstream details'));
  const result = await POST(request('viewer'));
  expect(result.status).toBe(502);
  expect(await result.json()).toEqual({
    error: '获取番剧日历失败',
    dailyBroadcastEnabled: true,
  });
});

it('opens the permitted tab before data arrives and preserves manual choices', () => {
  for (const tab of ['当季新番', '动漫排行']) {
    expect(animeSelection('loading', false, tab)).toBe(tab);
    expect(animeSelection('unavailable', false, tab)).toBe(tab);
    expect(animeSelection(null, false, tab)).toBe('番剧');
  }
  expect(animeSelection('loading', false, '')).toBe('每日放送');
  expect(animeSelection([], false, '')).toBe('每日放送');
  expect(animeSelection('loading', true, '')).toBe('番剧');
  expect(animeSelection([], true, '')).toBe('番剧');
  expect(animeSelection([], false, '番剧')).toBe('番剧');
  expect(animeSelection([], false, '剧场版')).toBe('剧场版');
  expect(animeSelection(null, false, '')).toBe('番剧');
  expect(animeSelection(null, false, '每日放送')).toBe('番剧');
  expect(animeSelection(null, false, '剧场版')).toBe('剧场版');
  expect(animeSelection('unavailable', false, '')).toBe('番剧');
  expect(animeSelection('unavailable', false, '每日放送')).toBe('每日放送');
});

const catalogRequest = (query: string) =>
  Object.assign(request('viewer'), {
    url: 'https://example.invalid/api/bangumi/catalog?' + query,
  });

it('falls back from the retired preview tab and rejects its API requests', async () => {
  expect(animeSelection([], false, '新番预告')).toBe('每日放送');
  config.UserConfig.Users[0].tags = [];
  expect((await catalog(catalogRequest('list=preview'))).status).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});

it('switches the current season at the year boundary in China', () => {
  const before = new Date('2026-12-31T15:59:59Z');
  expect(seasonDates(before)).toEqual(['>=2026-10-01', '<2027-01-01']);
  expect(seasonDates(new Date('2026-12-31T16:00:00Z'))).toEqual([
    '>=2027-01-01',
    '<2027-04-01',
  ]);
});

it.each(['season', 'heat', 'score', 'rank'])(
  'applies the existing group switch before fetching %s',
  async (list) => {
    const req = catalogRequest('list=' + list);
    expect((await catalog(req)).status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    config.UserConfig.Users[0].tags = ['off', 'on'];
    upstream.mockResolvedValue({
      ok: true,
      json: async () => ({ total: 0, data: [] }),
    });
    expect((await catalog(req)).status).toBe(200);
    const body = JSON.parse(upstream.mock.calls[0][1].body);
    expect(body.filter.type).toEqual([2]);
    expect(body.sort).toBe(list === 'season' ? 'heat' : list);
    if (list === 'rank' || list === 'score')
      expect(body.filter.rank).toEqual(['>0']);
    config.UserConfig.Users[0].tags = ['off'];
    expect((await catalog(req)).status).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(1);
  }
);

it('rejects invalid list and pagination inputs without searching', async () => {
  config.UserConfig.Users[0].tags = [];
  for (const query of [
    'list=unknown',
    'list=rank&offset=-1',
    'list=season&offset=1.5',
  ]) {
    expect((await catalog(catalogRequest(query))).status).toBe(400);
  }
  expect(upstream).not.toHaveBeenCalled();
});

it('allows slow Bangumi pages to finish and still bounds the upstream wait', async () => {
  config.UserConfig.Users[0].tags = [];
  jest.useFakeTimers();
  try {
    upstream.mockImplementation(async (_, { signal }) => {
      jest.advanceTimersByTime(30000);
      expect(signal.aborted).toBe(false);
      return { ok: true, json: async () => ({ total: 0, data: [] }) };
    });
    expect(
      (await catalog(catalogRequest('list=season&offset=40'))).status
    ).toBe(200);
    expect(jest.getTimerCount()).toBe(0);
    upstream.mockImplementationOnce(async (_, { signal }) => {
      jest.advanceTimersByTime(36000);
      return {
        ok: !signal.aborted,
        json: async () => ({ total: 0, data: [] }),
      };
    });
    expect(
      (await catalog(catalogRequest('list=season&offset=60'))).status
    ).toBe(502);
  } finally {
    jest.useRealTimers();
  }
});

it('does not turn Bangumi rate limits into retryable gateway errors', async () => {
  config.UserConfig.Users[0].tags = [];
  upstream.mockResolvedValue({ ok: false, status: 429 });
  expect((await catalog(catalogRequest('list=heat'))).status).toBe(429);
});

it('returns only usable animation cards and paginates by upstream count', async () => {
  config.UserConfig.Users[0].tags = [];
  const entry = {
    id: 3,
    type: 2,
    name: 'Original',
    name_cn: '星河',
    date: '2026-02-01',
    images: { common: 'https://example.invalid/image' },
    rating: { score: 8.3 },
  };
  upstream.mockResolvedValue({
    ok: true,
    json: async () => ({
      total: 40,
      data: [
        entry,
        { ...entry, type: 1 },
        { ...entry, nsfw: true },
        { ...entry, images: null },
      ],
    }),
  });
  const response = await catalog(catalogRequest('list=heat&offset=20'));
  expect(response.headers).toMatchObject({
    'Cache-Control': 'private, no-store',
  });
  expect(await response.json()).toMatchObject({
    items: [
      { id: '3', title: '星河', year: '2026', rate: '8.3', position: 21 },
    ],
    nextOffset: 24,
  });
  upstream.mockRejectedValueOnce(new Error('private details'));
  const bad = await catalog(catalogRequest('list=heat'));
  expect(bad.status).toBe(502);
  expect(JSON.stringify(await bad.json())).not.toContain('private details');
});

it('selects one weekday, prefers Chinese titles and skips unusable posters', () => {
  const entry = {
    id: 42,
    name_cn: '星河',
    name: 'Galaxy',
    images: { medium: 'https://example.invalid/poster' },
    air_date: '2026-01-01',
    rating: { score: 8 },
  };
  const data = [
    { weekday: { en: 'Mon' }, items: [entry, { ...entry, images: {} }] },
    { weekday: { en: 'Sun' }, items: [{ ...entry, name_cn: '' }] },
  ] as BangumiCalendarData[];
  expect(dailyItems(data, 'Mon')).toEqual([
    {
      id: '42',
      title: '星河',
      poster: entry.images.medium,
      year: '2026',
      rate: '8.0',
    },
  ]);
  expect(dailyItems(data, 'Sun')[0].title).toBe('Galaxy');
  expect(dailyItems(data, 'Wed')).toEqual([]);
});

it('saves the checkbox independently of sources and applies revocation and ungrouping', async () => {
  const save = (groupAction: string, dailyBroadcastEnabled?: unknown) =>
    saveGroup(
      request('owner', {
        action: 'userGroup',
        groupName: 'test',
        groupAction,
        enabledApis: ['a'],
        dailyBroadcastEnabled,
      })
    );
  await save('add');
  const user = config.UserConfig.Users[0];
  user.tags = ['test'];
  const status = async () => (await POST(request('viewer'))).status;
  expect(await status()).toBe(403);
  await save('edit', 'true');
  expect(await status()).toBe(403);
  await save('edit', true);
  expect(db.saveAdminConfig).toHaveBeenCalledWith(config);
  expect(await status()).toBe(200);
  await save('edit', false);
  expect(await status()).toBe(403);
  expect(
    config.UserConfig.Tags?.find((t) => t.name === 'test')?.enabledApis
  ).toEqual(['a']);
  user.tags = [];
  expect(await status()).toBe(200);
});
