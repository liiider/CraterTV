/** @jest-environment node */
import type { NextRequest } from 'next/server';

import { db } from '@/lib/db';

import { GET } from '@/app/api/cron/route';

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status: number }) => ({
      status: init?.status ?? 200,
      body,
    }),
  },
}));
jest.mock('@/lib/config', () => ({
  getConfig: async () => ({ LiveConfig: [] }),
}));
jest.mock('@/lib/db', () => ({
  db: {
    acquireCronLock: jest.fn(),
    renewCronLock: jest.fn(),
    getAllUsers: jest.fn(),
    saveAdminConfig: jest.fn(),
  },
}));
jest.mock('@/lib/live', () => ({}));
jest.mock('@/lib/fetchVideoDetail', () => ({}));

const original = process.env;
const run = (token = 'test') =>
  GET({ headers: { get: () => 'Bearer ' + token } } as unknown as NextRequest);
beforeEach(() => {
  process.env = {
    ...original,
    CRON_SECRET: 'test',
    NEXT_PUBLIC_STORAGE_TYPE: 'redis',
    USERNAME: '',
  };
  jest.resetAllMocks();
});
afterEach(() => {
  process.env = original;
  jest.useRealTimers();
  jest.restoreAllMocks();
});
it('stops renewal and reports a lost lease during a long refresh', async () => {
  jest.useFakeTimers();
  jest.mocked(db.acquireCronLock).mockResolvedValue(true);
  jest.mocked(db.renewCronLock).mockResolvedValue(false);
  jest.mocked(db.getAllUsers).mockImplementationOnce(async () => {
    jest.advanceTimersByTime(100000);
    return [];
  });
  expect((await run()).status).toBe(500);
  expect(db.renewCronLock).toHaveBeenCalledWith(
    jest.mocked(db.acquireCronLock).mock.calls[0][0]
  );
  expect(jest.getTimerCount()).toBe(0);
});
it('fails closed without a configured secret or on mismatch', async () => {
  expect((await run('wrong')).status).toBe(401);
  delete process.env.CRON_SECRET;
  expect((await run()).status).toBe(503);
  expect(db.acquireCronLock).not.toHaveBeenCalled();
});
it('skips a concurrent trigger without executing the job', async () => {
  jest.mocked(db.acquireCronLock).mockResolvedValue(false);
  expect(await run()).toMatchObject({ status: 200, body: { skipped: true } });
  expect(db.getAllUsers).not.toHaveBeenCalled();
});
it('waits for completion and reports failure without disclosing details', async () => {
  jest.mocked(db.acquireCronLock).mockResolvedValue(true);
  jest
    .mocked(db.getAllUsers)
    .mockRejectedValueOnce(new Error('private detail'))
    .mockResolvedValueOnce([]);
  const failure = await run();
  expect(failure.status).toBe(500);
  expect(JSON.stringify(failure)).not.toContain('private detail');
  expect(await run()).toMatchObject({ status: 200, body: { success: true } });
  expect(db.getAllUsers).toHaveBeenCalledTimes(2);
});
