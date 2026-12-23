/** @jest-environment node */
import type { NextRequest } from 'next/server';

import { getAuthInfoFromCookie, shouldSecureCookie } from '@/lib/auth';
import { db } from '@/lib/db';
import { safeLoginPath, serializeRuntimeConfig } from '@/lib/request-guards';

import { POST } from '@/app/api/change-password/route';
import { GET } from '@/app/api/image-proxy/route';

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status: number }) => ({
      status: init?.status ?? 200,
      body,
    }),
  },
}));
jest.mock('@/lib/auth', () => ({
  ...jest.requireActual('@/lib/auth'),
  getAuthInfoFromCookie: jest.fn(),
}));
jest.mock('@/lib/db', () => ({
  db: { verifyUser: jest.fn(), changePassword: jest.fn() },
}));
jest.mock('@/lib/config', () => ({
  getConfig: async () => ({
    UserConfig: { Users: [{ username: 'viewer', banned: false }] },
  }),
}));

it.each([
  'https://example.invalid',
  '//example.invalid',
  '/\\outside',
  '/\t/other',
  'javascript:void(0)',
  '/a/..//other',
])('rejects non-local return paths %s', (value) => {
  expect(safeLoginPath(value)).toBe('/');
});
it('preserves the original internal play query', () => {
  const target = '/play?title=%E6%98%9F&prefer=true#episode';
  expect(safeLoginPath(target)).toBe(target);
});
it('escapes inline script content without changing config values', () => {
  const config = { name: '</script>\u2028\u2029' };
  const serialized = serializeRuntimeConfig(config);
  expect(serialized).not.toMatch(/[<\u2028\u2029]/);
  expect(JSON.parse(serialized)).toEqual(config);
});
it.each([
  ['http:', '', false],
  ['https:', 'http', true],
  ['http:', 'https, http', true],
] as const)('sets secure for %s and %s', (protocol, proto, expected) => {
  expect(
    shouldSecureCookie({
      nextUrl: { protocol },
      headers: { get: () => proto },
    } as unknown as NextRequest)
  ).toBe(expected);
});

describe('password change', () => {
  const original = process.env;
  beforeEach(() => {
    process.env = {
      ...original,
      NEXT_PUBLIC_STORAGE_TYPE: 'redis',
      USERNAME: 'owner',
    };
    jest.resetAllMocks();
    jest.mocked(getAuthInfoFromCookie).mockReturnValue({ username: 'viewer' });
  });
  afterEach(() => {
    process.env = original;
  });
  const change = (body: unknown) =>
    POST({ json: async () => body } as NextRequest);
  it.each([
    null,
    {},
    { newPassword: 'updated' },
    { oldPassword: 'old', newPassword: 'short' },
    { oldPassword: 'repeat', newPassword: 'repeat' },
  ])('rejects invalid input %#', async (body) => {
    expect((await change(body)).status).toBe(400);
    expect(db.changePassword).not.toHaveBeenCalled();
  });
  it('requires current credentials before writing', async () => {
    const input = { oldPassword: 'current', newPassword: 'updated' };
    jest
      .mocked(db.verifyUser)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    expect((await change(input)).status).toBe(401);
    expect(db.changePassword).not.toHaveBeenCalled();
    expect((await change(input)).status).toBe(200);
    expect(db.verifyUser).toHaveBeenCalledWith('viewer', 'current');
    expect(db.changePassword).toHaveBeenCalledWith('viewer', 'updated');
  });
  it('keeps owner credentials outside this API', async () => {
    jest.mocked(getAuthInfoFromCookie).mockReturnValue({ username: 'owner' });
    expect(
      (await change({ oldPassword: 'current', newPassword: 'updated' })).status
    ).toBe(403);
    expect(db.verifyUser).not.toHaveBeenCalled();
  });
});

describe('poster proxy', () => {
  const original = global.fetch;
  const request = (target: string) =>
    GET({
      url:
        'https://app.invalid/api/image-proxy?url=' + encodeURIComponent(target),
    } as Request);
  beforeEach(() => {
    global.fetch = jest.fn();
  });
  afterEach(() => {
    global.fetch = original;
  });
  it.each([
    'http://localhost',
    'https://img1.doubanio.com.other.invalid/a',
    'https://user@img2.doubanio.com:444/a',
    'file:///image',
  ])('rejects %s before fetching', async (target) => {
    expect((await request(target)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(['text/html', 'image/svg+xml', null])(
    'blocks unexpected content %s',
    async (type) => {
      const cancel = jest.fn();
      jest
        .mocked(fetch)
        .mockResolvedValue({
          ok: true,
          headers: { get: () => type },
          body: { cancel },
        } as unknown as Response);
      expect((await request('https://img3.doubanio.com/a')).status).toBe(415);
      expect(fetch).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ redirect: 'error' })
      );
      expect(cancel).toHaveBeenCalled();
    }
  );
});
