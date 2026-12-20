import {
  findPreferredVideoSource,
  isDyttVideoSource,
  prioritizeVideoSources,
} from '@/lib/source-priority';
import type { SearchResult } from '@/lib/types';
import {
  type PlaybackTarget,
  matchesPlaybackTarget,
} from '@/lib/video-identity';

type Status = 'loading' | 'complete' | 'error';
interface Snapshot {
  results: SearchResult[];
  total: number;
  completed: number;
  failed: number;
  pendingPreferred: number;
  status: Status;
}

export function fluidSearchEnabled() {
  if (typeof EventSource === 'undefined') return false;
  const config = (
    window as Window & { RUNTIME_CONFIG?: { FLUID_SEARCH?: boolean } }
  ).RUNTIME_CONFIG;
  try {
    const saved = localStorage.getItem('fluidSearch');
    if (saved === 'true' || saved === 'false') return saved === 'true';
  } catch {
    // 隐私浏览器可能禁用本地存储，此时沿用站点设置。
  }
  return config?.FLUID_SEARCH !== false;
}

export type SourceStream = ReturnType<typeof openSourceStream>;

// 只保留当前查询的快照。播放页接管同一连接，避免转场期间漏掉结果或重新请求所有源。
export function openSourceStream(
  query: string,
  connect = (url: string) => new EventSource(url)
) {
  const events = connect(
    '/api/search/ws?progressive=1&q=' + encodeURIComponent(query)
  );
  const listeners = new Set<(snapshot: Snapshot) => void>();
  const seen = new Set<string>();
  let snapshot: Snapshot = {
    results: [],
    total: 0,
    completed: 0,
    failed: 0,
    pendingPreferred: 0,
    status: 'loading',
  };
  let grace: ReturnType<typeof setTimeout> | undefined;
  let timeout = setTimeout(() => finish('error'), 10000);

  function emit() {
    listeners.forEach((listener) => listener(snapshot));
  }

  function finish(status: 'complete' | 'error') {
    if (snapshot.status !== 'loading') return;
    clearTimeout(timeout);
    clearTimeout(grace);
    events.close();
    snapshot = { ...snapshot, status };
    emit();
    listeners.clear();
  }

  events.onerror = () => finish('error');
  events.onmessage = ({ data }) => {
    if (snapshot.status !== 'loading') return;
    let payload;
    try {
      payload = JSON.parse(data);
    } catch {
      return finish('error');
    }
    if (!payload || typeof payload.type !== 'string') return finish('error');
    clearTimeout(timeout);
    timeout = setTimeout(() => finish('error'), 25000);
    if (payload.type === 'complete') return finish('complete');
    if (payload.type === 'start') {
      snapshot = {
        ...snapshot,
        total: Number(payload.totalSources) || 0,
        pendingPreferred: Number(payload.preferredSources) || 0,
      };
    } else if (
      ['source_partial', 'source_result', 'source_error'].includes(payload.type)
    ) {
      const partial = payload.type === 'source_partial';
      const incoming: SearchResult[] = Array.isArray(payload.results)
        ? payload.results
        : [];
      const fresh = incoming.filter((item) => {
        if (
          !item ||
          typeof item.title !== 'string' ||
          !Array.isArray(item.episodes) ||
          !item.episodes.length
        )
          return false;
        const key = JSON.stringify([item.source, item.id]);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      const preferred = isDyttVideoSource({
        key: payload.source,
        name: payload.sourceName,
      });
      snapshot = {
        ...snapshot,
        completed: snapshot.completed + Number(!partial),
        failed: snapshot.failed + Number(payload.type === 'source_error'),
        pendingPreferred: Math.max(
          0,
          snapshot.pendingPreferred - Number(!partial && preferred)
        ),
        results: fresh.length
          ? snapshot.results.concat(fresh)
          : snapshot.results,
      };
    }
    emit();
  };

  return {
    retainForNavigation() {
      if (snapshot.status !== 'loading') return;
      clearTimeout(grace);
      grace = setTimeout(() => {
        grace = undefined;
        if (!listeners.size) finish('error');
      }, 5000);
    },
    subscribe(listener: (value: Snapshot) => void) {
      clearTimeout(grace);
      grace = undefined;
      if (snapshot.status === 'loading') listeners.add(listener);
      listener(snapshot);
      return () => {
        listeners.delete(listener);
        if (!listeners.size && !grace) finish('error');
      };
    },
  };
}

interface PlaybackObserver {
  target: PlaybackTarget;
  selected?: { source: string; id: string };
  onFirst: (results: SearchResult[]) => void;
  onUpdate: (results: SearchResult[], status: Status | 'incomplete') => void;
  onFailure: () => void;
}

export function followPlaybackSources(
  stream: SourceStream,
  observer: PlaybackObserver
) {
  let started = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let candidates: SearchResult[] = [];

  function start() {
    clearTimeout(timer);
    started = true;
    observer.onFirst(candidates);
  }

  const unsubscribe = stream.subscribe(
    ({ results, status, pendingPreferred, failed }) => {
      const { selected, target } = observer;
      candidates = prioritizeVideoSources(
        results.filter((item) => matchesPlaybackTarget(item, target))
      );
      observer.onUpdate(
        candidates,
        status === 'complete' && failed > 0 ? 'incomplete' : status
      );
      if (started) return;
      if (status === 'error' && !candidates.length) return observer.onFailure();
      if (selected) {
        // 具体来源由用户指定，迟到的优先源不能代替它。
        const match = candidates.find(
          (item) => item.source === selected.source && item.id === selected.id
        );
        if (match) start();
        else if (status !== 'loading') observer.onFailure();
        return;
      }
      if (status !== 'loading' || findPreferredVideoSource(candidates))
        return start();
      if (!candidates.length) return;
      if (!pendingPreferred) return start();
      // 只从有可播候选开始计时，不为每个后到的来源重新计时。
      if (!timer) timer = setTimeout(start, 1200);
    }
  );
  return () => {
    clearTimeout(timer);
    unsubscribe();
  };
}
