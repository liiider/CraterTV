'use client';

import { useEffect, useState } from 'react';

import { catalogFor } from '@/lib/bangumi-catalog';
import type { DoubanItem } from '@/lib/types';

export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface BangumiCalendarData {
  weekday: {
    en: string;
  };
  items: {
    id: number;
    name: string;
    name_cn: string;
    rating: {
      score: number;
    };
    air_date: string;
    images: {
      large: string;
      common: string;
      medium: string;
      small: string;
      grid: string;
    };
  }[];
}

export function dailyItems(
  calendar: BangumiCalendarData[],
  day = weekdays[new Date().getDay()]
): DoubanItem[] {
  const items = calendar.find((entry) => entry?.weekday?.en === day)?.items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const title = item?.name_cn || item?.name;
    const images = item?.images;
    const poster =
      images?.large ||
      images?.common ||
      images?.medium ||
      images?.small ||
      images?.grid;
    if (
      typeof title !== 'string' ||
      !title.trim() ||
      typeof poster !== 'string' ||
      !/^https?:\/\//i.test(poster) ||
      !Number.isSafeInteger(item.id)
    )
      return [];
    return [
      {
        id: String(item.id),
        title,
        poster,
        rate:
          typeof item.rating?.score === 'number'
            ? item.rating.score.toFixed(1)
            : '',
        year:
          typeof item.air_date === 'string'
            ? item.air_date.match(/^\d{4}/)?.[0] || ''
            : '',
      },
    ];
  });
}

type CalendarState = BangumiCalendarData[] | 'loading' | 'unavailable' | null;

// null 表示不可见。加载中就选中放送页，不等排期返回再切换分类。
export function animeSelection(
  calendar: CalendarState,
  series: boolean,
  choice: string
): string {
  if (choice === '剧场版' || choice === '番剧') return choice;
  if (calendar === null) return '番剧';
  if (choice === '每日放送' || catalogFor(choice)) return choice;
  return series || calendar === 'unavailable' ? '番剧' : '每日放送';
}

export function useBangumiCalendar(active: boolean) {
  const [calendar, setCalendar] = useState<CalendarState>('loading');

  useEffect(() => {
    if (!active) {
      setCalendar('loading');
      return;
    }
    const controller = new AbortController();
    async function load(): Promise<typeof calendar> {
      const response = await fetch('/api/bangumi/calendar', {
        method: 'POST',
        cache: 'no-store',
        signal: controller.signal,
      });
      if ([401, 403, 503].includes(response.status)) return null;
      if (
        response.status === 502 &&
        (await response.json()).dailyBroadcastEnabled === true
      ) {
        return 'unavailable';
      }
      if (!response.ok)
        throw new Error(`番剧日历请求失败 (${response.status})`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('番剧日历格式错误');
      return data;
    }
    load()
      .then((data) => {
        if (!controller.signal.aborted) setCalendar(data);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        // 日历不可用时保留原有豆瓣推荐。
        setCalendar('unavailable');
        // eslint-disable-next-line no-console
        console.warn('无法加载每日放送', error);
      });
    return () => controller.abort();
  }, [active]);

  return active ? calendar : null;
}
