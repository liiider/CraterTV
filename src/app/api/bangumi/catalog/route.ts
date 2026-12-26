import { NextRequest, NextResponse } from 'next/server';

import { getBroadcastAccess } from '@/lib/bangumi-access';
import {
  CatalogList,
  CatalogPage,
  isCatalogList,
  seasonDates,
} from '@/lib/bangumi-catalog';
import { CURRENT_VERSION } from '@/lib/version';

export const runtime = 'nodejs';
export const maxDuration = 45;
// 部分当季新番分页首次查询需要约 30 秒，另留时间给鉴权和响应。
const catalogTimeoutMs = 35_000;
const headers = { 'Cache-Control': 'private, no-store' };

function searchBody(list: CatalogList) {
  const seasonal = list === 'season';
  return {
    keyword: '',
    sort: seasonal ? 'heat' : list,
    filter: {
      type: [2],
      ...(seasonal ? { air_date: seasonDates() } : {}),
      // 排除未进入正式排名的作品，避免少数打分占据榜首。
      ...(list === 'score' || list === 'rank' ? { rank: ['>0'] } : {}),
    },
  };
}

interface Subject {
  id: number;
  type: number;
  nsfw?: boolean;
  name?: string;
  name_cn?: string;
  date?: string;
  images?: Record<string, string>;
  rating?: { score?: number };
}

function toCard(item: Subject, position: number): CatalogPage['items'] {
  if (
    item?.type !== 2 ||
    item.nsfw ||
    !Number.isSafeInteger(item.id) ||
    item.id <= 0
  )
    return [];
  const title = item.name_cn || item.name;
  const images = item.images;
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
    !/^https?:\/\//i.test(poster)
  )
    return [];
  const date =
    typeof item.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.date)
      ? item.date
      : '';
  const score = item.rating?.score;
  return [
    {
      id: String(item.id),
      title,
      poster,
      date,
      position,
      rate: typeof score === 'number' && score > 0 ? score.toFixed(1) : '',
      year: date.slice(0, 4),
    },
  ];
}

export async function POST(request: NextRequest) {
  const access = await getBroadcastAccess(request);
  if (access.status !== 200) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status, headers }
    );
  }
  const params = new URL(request.url).searchParams;
  const list = params.get('list');
  const rawOffset = params.get('offset') ?? '0';
  if (!isCatalogList(list) || !/^\d{1,6}$/.test(rawOffset)) {
    return NextResponse.json(
      { error: '无效的动漫栏目或分页参数' },
      { status: 400, headers }
    );
  }
  const offset = Number(rawOffset);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), catalogTimeoutMs);
  try {
    const response = await fetch(
      `https://api.bgm.tv/v0/search/subjects?limit=20&offset=${offset}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': `liiider/CraterTV/${CURRENT_VERSION} (https://github.com/liiider/CraterTV)`,
        },
        body: JSON.stringify(searchBody(list)),
        next: { revalidate: access.cacheTime },
      }
    );
    if (response.status === 429) {
      return NextResponse.json(
        { error: '请求过于频繁，请稍后再试' },
        { status: 429, headers }
      );
    }
    if (!response.ok) throw new Error('Bangumi search failed');
    const { data, total } = await response.json();
    if (!Array.isArray(data) || !Number.isSafeInteger(total) || total < 0) {
      throw new Error('Invalid Bangumi results');
    }
    const next = offset + data.length;
    const page: CatalogPage = {
      items: data.flatMap((item, index) => toCard(item, offset + index + 1)),
      nextOffset: data.length && next < total ? next : null,
    };
    return NextResponse.json(page, { headers });
  } catch {
    return NextResponse.json(
      { error: '暂时无法获取动漫列表' },
      { status: 502, headers }
    );
  } finally {
    clearTimeout(timer);
  }
}
