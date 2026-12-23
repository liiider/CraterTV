import { NextResponse } from 'next/server';

import { isPosterUrl, isRasterImage } from '@/lib/proxy-guard';

export const runtime = 'nodejs';

// OrionTV 兼容接口
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const imageUrl = searchParams.get('url');

  if (!imageUrl) {
    return NextResponse.json({ error: 'Missing image URL' }, { status: 400 });
  }

  if (!isPosterUrl(imageUrl)) {
    return NextResponse.json(
      { error: 'Unsupported poster URL' },
      { status: 400 }
    );
  }
  try {
    const imageResponse = await fetch(imageUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        Referer: 'https://movie.douban.com/',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36',
      },
    });

    if (!imageResponse.ok) {
      await imageResponse.body?.cancel();
      return NextResponse.json(
        { error: 'Poster unavailable' },
        { status: 502 }
      );
    }

    const contentType = imageResponse.headers.get('content-type');
    if (!isRasterImage(contentType)) {
      await imageResponse.body?.cancel();
      return NextResponse.json({ error: 'Unsupported image' }, { status: 415 });
    }

    if (!imageResponse.body) {
      return NextResponse.json(
        { error: 'Image response has no body' },
        { status: 500 }
      );
    }

    // 创建响应头
    const headers = new Headers();
    headers.set('X-Content-Type-Options', 'nosniff');
    if (contentType) {
      headers.set('Content-Type', contentType);
    }

    // 设置缓存头（可选）
    headers.set('Cache-Control', 'public, max-age=15720000, s-maxage=15720000'); // 缓存半年
    headers.set('CDN-Cache-Control', 'public, s-maxage=15720000');
    headers.set('Vercel-CDN-Cache-Control', 'public, s-maxage=15720000');
    headers.set('Netlify-Vary', 'query');

    // 直接返回图片流
    return new Response(imageResponse.body, {
      status: 200,
      headers,
    });
  } catch (error) {
    return NextResponse.json(
      { error: 'Error fetching image' },
      { status: 500 }
    );
  }
}
