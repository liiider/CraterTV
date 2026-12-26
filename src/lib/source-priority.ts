import type { SearchResult } from '@/lib/types';

export interface VideoSourceIdentity {
  source?: string;
  source_name?: string;
  key?: string;
  name?: string;
}

const DYTT_NAME = '电影天堂';
const DYTT_SOURCE_KEY = 'dytt';

export function shouldPreferDytt(headers: Pick<Headers, 'get'>) {
  return headers.get('x-vercel-ip-country')?.trim().toUpperCase() === 'CN';
}

export function isDyttVideoSource(source: VideoSourceIdentity) {
  const sourceName = (source.source_name || source.name || '').replaceAll(
    ' ',
    ''
  );
  const sourceKey = (source.source || source.key || '').trim().toLowerCase();

  return sourceName.includes(DYTT_NAME) || sourceKey.includes(DYTT_SOURCE_KEY);
}

// 把本次搜索的优先级随结果交给播放页，避免浏览器再次按源名判断。
export function markPreferredResults(results: SearchResult[]) {
  return results.map((result) => ({ ...result, preferred: true }));
}

export function prioritizeVideoSources(sources: readonly SearchResult[]) {
  return sources
    .slice()
    .sort((a, b) => Number(b.preferred === true) - Number(a.preferred === true));
}

export function findPreferredVideoSource(sources: readonly SearchResult[]) {
  return sources.find((source) => source.preferred === true);
}

export function partitionVideoSourcesByPreference<
  T extends VideoSourceIdentity
>(sources: readonly T[], preferDytt: boolean) {
  const preferred: T[] = [];
  const others: T[] = [];

  sources.forEach((source) => {
    (preferDytt && isDyttVideoSource(source) ? preferred : others).push(source);
  });

  return { preferred, others };
}
