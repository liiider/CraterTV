import type { NextRequest } from 'next/server';

import type { AdminConfig } from '@/lib/admin.types';
import { BangumiCalendarData, dailyItems } from '@/lib/bangumi.client';
import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';

import { POST as saveGroup } from '@/app/api/admin/user/route';
import { GET, POST } from '@/app/api/bangumi/calendar/route';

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
