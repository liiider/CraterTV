import { act, render, screen } from '@testing-library/react';

import BangumiCatalog from '@/components/BangumiCatalog';

jest.mock('../VideoCard', () => () => null);
jest.mock('../DoubanCardSkeleton', () => () => null);
jest.mock('../VirtualGrid', () => ({
  __esModule: true,
  default: ({ items }: { items: { title: string }[] }) =>
    items.map((item) => item.title).join(','),
}));

const originalFetch = global.fetch;
const originalObserver = global.IntersectionObserver;
const fetchPage = jest.fn();
let reachBottom: () => void;

beforeEach(() => {
  jest.useFakeTimers();
  global.fetch = fetchPage.mockReset();
  global.IntersectionObserver = jest.fn((notify) => ({
    observe: () => {
      reachBottom = () => notify([{ isIntersecting: true }]);
    },
    disconnect: jest.fn(),
  })) as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  global.fetch = originalFetch;
  global.IntersectionObserver = originalObserver;
  jest.useRealTimers();
});

const page = (id: string, nextOffset: number | null) => ({
  ok: true,
  json: async () => ({ items: [{ id, title: id }], nextOffset }),
});

async function advance() {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
}

it('recovers the same page automatically without clearing previous results', async () => {
  fetchPage
    .mockResolvedValueOnce(page('first', 40))
    .mockResolvedValueOnce({ status: 502 })
    .mockRejectedValueOnce(new TypeError('network'))
    .mockResolvedValueOnce(page('second', null));
  render(<BangumiCatalog list='season' onDenied={jest.fn()} />);
  await screen.findByText('first');
  await act(async () => reachBottom());
  expect(screen.queryByText('重试')).toBeNull();
  await advance();
  expect(screen.getByText('first')).toBeTruthy();
  await advance();
  expect(screen.getByText('first,second')).toBeTruthy();
  expect(fetchPage.mock.calls.map(([url]) => url.split('offset=')[1])).toEqual([
    '0',
    '40',
    '40',
    '40',
  ]);
});

it('limits automatic retries before offering a manual retry', async () => {
  fetchPage.mockResolvedValue({ status: 504 });
  render(<BangumiCatalog list='heat' onDenied={jest.fn()} />);
  for (let i = 0; i < 5; i++) await advance();
  expect(fetchPage).toHaveBeenCalledTimes(3);
  expect(screen.getByText('重试')).toBeTruthy();
});

it.each([401, 403, 400, 429])('does not retry HTTP %i', async (status) => {
  const onDenied = jest.fn();
  fetchPage.mockResolvedValue({ status });
  render(<BangumiCatalog list='rank' onDenied={onDenied} />);
  await advance();
  await advance();
  expect(fetchPage).toHaveBeenCalledTimes(1);
  expect(onDenied).toHaveBeenCalledTimes([401, 403].includes(status) ? 1 : 0);
});

it('cancels pending retries when leaving the list', async () => {
  fetchPage.mockResolvedValue({ status: 502 });
  const view = render(<BangumiCatalog list='score' onDenied={jest.fn()} />);
  await advance();
  view.unmount();
  await advance();
  expect(fetchPage).toHaveBeenCalledTimes(1);
});
