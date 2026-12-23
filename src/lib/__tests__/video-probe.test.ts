import Hls from 'hls.js';

import { getVideoResolutionFromM3u8 } from '@/lib/utils';

jest.mock('hls.js', () => {
  class Probe {
    static Events = {
      FRAG_LOADING: 'start',
      FRAG_LOADED: 'end',
      ERROR: 'error',
    };
    static current: Probe;
    destroy = jest.fn();
    handlers: Record<string, (...args: unknown[]) => void> = {};
    on(event: string, callback: () => void) {
      this.handlers[event] = callback;
    }
    loadSource() {
      Probe.current = this;
    }
    attachMedia(video: HTMLVideoElement) {
      Promise.resolve().then(() =>
        video.dispatchEvent(new Event('loadedmetadata'))
      );
    }
  }
  return Probe;
});

const probe = () =>
  (
    Hls as unknown as {
      current: {
        handlers: Record<string, (...args: unknown[]) => void>;
        destroy: jest.Mock;
      };
    }
  ).current;

it.each([0, 1920])('releases the HLS probe at width %i', async (width) => {
  const original = global.fetch;
  global.fetch = jest.fn().mockResolvedValue({});
  const size = jest
    .spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get')
    .mockReturnValue(width);
  const clock = jest
    .spyOn(performance, 'now')
    .mockReturnValueOnce(1)
    .mockReturnValueOnce(2)
    .mockReturnValue(12);
  try {
    const result = getVideoResolutionFromM3u8(
      'https://example.invalid/test.m3u8'
    );
    const { handlers, destroy } = probe();
    handlers.start();
    handlers.end(null, { payload: { byteLength: 4096 } });
    await expect(result).resolves.toMatchObject({
      quality: width ? '1080p' : '未知',
    });
    expect(destroy).toHaveBeenCalledTimes(1);
  } finally {
    size.mockRestore();
    clock.mockRestore();
    global.fetch = original;
  }
});
