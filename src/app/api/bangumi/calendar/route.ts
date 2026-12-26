import { NextRequest, NextResponse } from 'next/server';

import { getBroadcastAccess } from '@/lib/bangumi-access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  const access = await getBroadcastAccess(request);
  if (access.status !== 200) {
    return NextResponse.json(
      { error: access.error },
      { status: access.status, headers }
    );
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch('https://api.bgm.tv/calendar', {
      signal: controller.signal,
      // 只缓存上游公共排期，每次站内请求均重新鉴权。
      next: { revalidate: access.cacheTime },
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    if (!Array.isArray(data)) throw new Error('Invalid calendar');
    return NextResponse.json(data, { headers });
  } catch {
    return NextResponse.json(
      { error: '获取番剧日历失败', dailyBroadcastEnabled: true },
      { status: 502, headers }
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

// 前端使用 POST，避免 PWA 的 GET 离线缓存跨账号复用旧日历。
export const POST = GET;
