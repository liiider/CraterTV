import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: NextRequest) {
  const auth = getAuthInfoFromCookie(request);
  const local =
    (process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage') === 'localstorage';
  if (
    local
      ? !process.env.PASSWORD || auth?.password !== process.env.PASSWORD
      : !auth?.username
  ) {
    return NextResponse.json({ error: '请先登录' }, { status: 401, headers });
  }

  let cacheTime = 7200;
  if (!local) {
    const config = await getConfig({ requireFresh: true }).catch(() => null);
    if (!config) {
      return NextResponse.json(
        { error: '暂时无法读取用户组配置' },
        { status: 503, headers }
      );
    }
    const { Users, Tags } = config.UserConfig;
    const user = Users.find((entry) => entry.username === auth?.username);
    const allowed =
      user &&
      !user.banned &&
      (!user.tags?.length ||
        user.tags.some((name) =>
          Tags?.some(
            (group) =>
              group.name === name && group.dailyBroadcastEnabled === true
          )
        ));
    if (!allowed) {
      return NextResponse.json(
        { error: '未开放每日放送' },
        { status: 403, headers }
      );
    }
    cacheTime = config.SiteConfig.SiteInterfaceCacheTime || cacheTime;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch('https://api.bgm.tv/calendar', {
      signal: controller.signal,
      // 只缓存上游公共排期，每次站内请求均重新鉴权。
      next: { revalidate: cacheTime },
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
