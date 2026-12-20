import { getConfig } from '@/lib/config';
import { searchFromApi } from '@/lib/downstream';

jest.mock('@/lib/config', () => ({
  API_CONFIG: {
    search: {
      path: '?ac=videolist&wd=',
      pagePath: '?ac=videolist&wd={query}&pg={page}',
      headers: {},
    },
    detail: {
      path: '?ac=videolist&ids=',
      headers: {},
    },
  },
  getConfig: jest.fn(),
}));

const site = {
  key: 'dyttzyapi.com',
  name: '电影天堂',
  api: 'https://example.com/api.php/provide/vod/',
};

const successfulPayload = {
  list: [
    {
      vod_id: 8047,
      vod_name: '进击的巨人第一季',
      vod_pic: '',
      vod_year: '2013',
      vod_douban_id: 23748525,
      vod_play_url: '第01集$https://example.com/episode-1.m3u8',
    },
  ],
  pagecount: 1,
};

describe('searchFromApi without result caching', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getConfig).mockResolvedValue({
      SiteConfig: { SearchDownstreamMaxPage: 1 },
    } as Awaited<ReturnType<typeof getConfig>>);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('requests the source again after a successful result', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => successfulPayload,
    });
    global.fetch = fetchMock;

    await expect(searchFromApi(site, '进击的巨人第一季')).resolves.toHaveLength(
      1
    );
    await expect(searchFromApi(site, '进击的巨人第一季')).resolves.toHaveLength(
      1
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports page one before waiting for later pages and cancels outstanding work', async () => {
    jest.mocked(getConfig).mockResolvedValue({
      SiteConfig: { SearchDownstreamMaxPage: 2 },
    } as Awaited<ReturnType<typeof getConfig>>);
    const controller = new AbortController();
    const first = jest.fn();
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ...successfulPayload, pagecount: 2 }),
      })
      .mockImplementationOnce(
        (_url, init) =>
          new Promise((_, reject) => {
            init.signal.addEventListener('abort', () =>
              reject(new Error('cancelled'))
            );
          })
      );
    global.fetch = fetchMock;
    const result = searchFromApi(site, '进击', {
      signal: controller.signal,
      onFirstPage: first,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(first).toHaveBeenCalledWith(
      [expect.objectContaining({ id: '8047' })],
      true
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    controller.abort();
    expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(true);
    await expect(result).resolves.toHaveLength(1);
  });

  it('limits suggestions to one page and does not lose records with numeric years', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        list: [null, { ...successfulPayload.list[0], vod_year: 2013 }],
        pagecount: 5,
      }),
    });
    global.fetch = fetchMock;
    const results = await searchFromApi(site, '进击', { firstPageOnly: true });
    expect(results).toEqual([
      expect.objectContaining({ year: '2013', douban_id: 23748525 }),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getConfig).not.toHaveBeenCalled();
  });

  it('requests the source again after an empty result', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ list: [], pagecount: 1 }),
    });
    global.fetch = fetchMock;

    await expect(searchFromApi(site, '不存在的影片')).resolves.toEqual([]);
    await expect(searchFromApi(site, '不存在的影片')).resolves.toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('distinguishes a refused first page from an empty result in streaming mode', async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 403 });
    await expect(
      searchFromApi(site, 'test', { reportFailure: true })
    ).rejects.toThrow('来源请求失败');
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, json: async () => ({ list: null }) });
    await expect(
      searchFromApi(site, 'test', { reportFailure: true })
    ).resolves.toEqual([]);
  });

  it('requests the source again after a 403 response', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
    });
    global.fetch = fetchMock;

    await expect(searchFromApi(site, '受限影片')).resolves.toEqual([]);
    await expect(searchFromApi(site, '受限影片')).resolves.toEqual([]);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the eight-second timeout and retries on the next search', async () => {
    jest.useFakeTimers();
    const fetchMock = jest.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'));
          });
        })
    );
    global.fetch = fetchMock as typeof fetch;

    const firstSearch = searchFromApi(site, '超时影片');
    jest.advanceTimersByTime(7_999);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    await expect(firstSearch).resolves.toEqual([]);

    const secondSearch = searchFromApi(site, '超时影片');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(8_000);
    await expect(secondSearch).resolves.toEqual([]);
  });
});
