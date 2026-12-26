import type { DoubanItem } from '@/lib/types';

export const rankingOptions = [
  { label: '热度榜', value: 'heat' },
  { label: '评分榜', value: 'score' },
  { label: '综合榜', value: 'rank' },
] as const;

export type CatalogList =
  | 'season'
  | 'preview'
  | (typeof rankingOptions)[number]['value'];

export interface CatalogPage {
  items: (DoubanItem & { date: string; position: number })[];
  nextOffset: number | null;
}

export function catalogFor(
  primary: string,
  secondary = ''
): CatalogList | null {
  if (primary === '当季新番') return 'season';
  if (primary === '新番预告') return 'preview';
  if (primary === '动漫排行') {
    return (
      rankingOptions.find((option) => option.value === secondary)?.value ??
      'heat'
    );
  }
  return null;
}

export function isCatalogList(value: string | null): value is CatalogList {
  return (
    value === 'season' ||
    value === 'preview' ||
    rankingOptions.some((option) => option.value === value)
  );
}

// 使用北京时间的自然季度，结束日期为下一季度第一天（不含）。
export function seasonDates(list: 'season' | 'preview', now = new Date()) {
  const local = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const month =
    Math.floor(local.getUTCMonth() / 3) * 3 + (list === 'preview' ? 3 : 0);
  const first = (m: number) =>
    new Date(Date.UTC(local.getUTCFullYear(), m, 1)).toISOString().slice(0, 10);
  return ['>=' + first(month), '<' + first(month + 3)];
}
