import { followPlaybackSources, openSourceStream } from '@/lib/source-stream';
import type { SearchResult } from '@/lib/types';

const make = (source: string, year = '2026'): SearchResult => ({
  id: '1',
  source,
  source_name: source,
  ...(source === 'dytt' ? { preferred: true } : {}),
  title: '星河',
  poster: '',
  year,
  episodes: ['https://example.com/index.m3u8'],
  episodes_titles: ['正片'],
});

class FakeEvents {
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  close = jest.fn();
  send(data: object) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

function setup(preferredSources = 1) {
  const events = new FakeEvents();
  const stream = openSourceStream(
    '星河',
    () => events as unknown as EventSource
  );
  events.send({ type: 'start', totalSources: 3, preferredSources });
  const first = jest.fn();
  const update = jest.fn();
  const fail = jest.fn();
  const watch = () =>
    followPlaybackSources(stream, {
      target: { title: '星河', year: '2026', type: 'movie' },
      onFirst: first,
      onUpdate: update,
      onFailure: fail,
    });
  return { events, stream, watch, first, update, fail };
}

describe('progressive source selection', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('starts immediately and keeps arrival order without a preferred source', () => {
    const { events, first, watch, update } = setup(0);
    const ordinary = { ...make('other'), source: 'dytt', source_name: '电影天堂' };
    const off = watch();
    events.send({ type: 'source_result', source: 'b', results: [make('b')] });
    expect(first).toHaveBeenCalledWith([make('b')]);
    events.send({ type: 'source_result', source: 'dytt', results: [ordinary] });
    expect(update).toHaveBeenLastCalledWith([make('b'), ordinary], 'loading');
    expect(first).toHaveBeenCalledTimes(1);
    off();
  });

  it('starts on matching Movie Heaven results, deduplicates and never restarts on late data', () => {
    const { events, first, watch, update } = setup();
    const off = watch();
    events.send({
      type: 'source_result',
      source: 'other',
      results: [make('other', '2020')],
    });
    events.send({
      type: 'source_partial',
      source: 'dytt',
      results: [make('dytt')],
    });
    expect(first).toHaveBeenCalledWith([make('dytt')]);
    events.send({
      type: 'source_result',
      source: 'dytt',
      results: [make('dytt')],
    });
    events.send({ type: 'source_result', source: 'b', results: [make('b')] });
    events.send({ type: 'complete' });
    expect(first).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenLastCalledWith(
      [make('dytt'), make('b')],
      'complete'
    );
    expect(events.close).toHaveBeenCalled();
    off();
  });

  it('gives the preferred source a short head start, then keeps the active backup', () => {
    const { events, first, watch, update } = setup();
    const off = watch();
    events.send({ type: 'source_result', source: 'b', results: [make('b')] });
    jest.advanceTimersByTime(1199);
    expect(first).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(first).toHaveBeenCalledWith([make('b')]);
    events.send({
      type: 'source_result',
      source: 'dytt',
      results: [make('dytt')],
    });
    expect(first).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenLastCalledWith(
      [make('dytt'), make('b')],
      'loading'
    );
    off();
    expect(events.close).toHaveBeenCalled();
  });

  it('continues the same stream across navigation, including results arriving between pages', () => {
    const { events, stream, watch, first } = setup();
    const unsubscribe = stream.subscribe(jest.fn());
    events.send({ type: 'source_result', source: 'b', results: [make('b')] });
    stream.retainForNavigation();
    unsubscribe();
    events.send({
      type: 'source_result',
      source: 'dytt',
      results: [make('dytt')],
    });
    const off = watch();
    expect(first).toHaveBeenCalledWith([make('dytt'), make('b')]);
    jest.advanceTimersByTime(6000);
    expect(events.close).not.toHaveBeenCalled();
    off();
    expect(events.close).toHaveBeenCalled();
  });

  it('keeps a manual source selection and counts failed sources separately', () => {
    const { events, stream, first, update, fail } = setup();
    const state = jest.fn();
    stream.subscribe(state);
    followPlaybackSources(stream, {
      target: { title: '星河', year: '2026', type: 'movie' },
      selected: { source: 'backup', id: '1' },
      onFirst: first,
      onUpdate: update,
      onFailure: fail,
    });
    events.send({
      type: 'source_result',
      source: 'dytt',
      results: [make('dytt')],
    });
    events.send({ type: 'source_error', source: 'other' });
    expect(first).not.toHaveBeenCalled();
    events.send({
      type: 'source_result',
      source: 'backup',
      results: [make('backup')],
    });
    expect(first).toHaveBeenCalledTimes(1);
    expect(state).toHaveBeenLastCalledWith(
      expect.objectContaining({ completed: 3, failed: 1 })
    );
    events.send({ type: 'complete' });
    expect(fail).not.toHaveBeenCalled();
  });

  it('does not leave a connection alive if navigation is abandoned', () => {
    const { stream, events } = setup();
    const unsubscribe = stream.subscribe(jest.fn());
    stream.retainForNavigation();
    unsubscribe();
    jest.advanceTimersByTime(6000);
    expect(events.close).toHaveBeenCalled();
  });

  it('distinguishes failed upstream searches from an empty catalog without repeating the query', () => {
    const { events, watch, update, first, fail } = setup();
    watch();
    for (const source of ['dytt', 'backup', 'other']) {
      events.send({ type: 'source_error', source });
    }
    events.send({ type: 'complete' });
    expect(update).toHaveBeenLastCalledWith([], 'incomplete');
    expect(first).toHaveBeenCalledWith([]);
    expect(fail).not.toHaveBeenCalled();
  });

  it('closes an idle stream once and never replays a late partial event', () => {
    const { stream, events, watch, fail, first } = setup();
    const latest = jest.fn();
    stream.subscribe(latest);
    watch();
    jest.advanceTimersByTime(25001);
    expect(fail).toHaveBeenCalledTimes(1);
    expect(events.close).toHaveBeenCalledTimes(1);
    events.send({
      type: 'source_partial',
      source: 'dytt',
      results: [make('dytt')],
    });
    expect(first).not.toHaveBeenCalled();
    expect(latest).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'error' })
    );
  });

  it('distinguishes empty results, an interrupted stream, and an explicit cancellation', () => {
    const empty = setup();
    empty.watch();
    empty.events.send({ type: 'complete' });
    expect(empty.first).toHaveBeenCalledWith([]);
    expect(empty.fail).not.toHaveBeenCalled();
    const interrupted = setup();
    interrupted.watch();
    interrupted.events.onerror?.();
    expect(interrupted.fail).toHaveBeenCalledTimes(1);
    const cancelled = setup();
    const off = cancelled.watch();
    cancelled.events.send({
      type: 'source_result',
      source: 'b',
      results: [make('b')],
    });
    off();
    jest.advanceTimersByTime(15000);
    expect(cancelled.fail).not.toHaveBeenCalled();
    expect(cancelled.first).not.toHaveBeenCalled();
  });
});
