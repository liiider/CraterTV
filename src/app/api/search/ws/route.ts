import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getSearchAccess } from '@/lib/config';
import {
  createSafeSearchResultVerifier,
  filterSafeSearchResults,
  hasTrustedDoubanId,
  normalizeSearchTitle,
  SEARCH_BATCH_SIZE,
  searchFromApiSiteWithTimeout,
} from '@/lib/safe-search';
import {
  markPreferredResults,
  partitionVideoSourcesByPreference,
  shouldPreferDytt,
} from '@/lib/source-priority';
import type { SearchResult } from '@/lib/types';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const authInfo = getAuthInfoFromCookie(request);
  if (!authInfo || !authInfo.username) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const query = searchParams.get('q')?.trim();

  if (!query) {
    return new Response(JSON.stringify({ error: '搜索关键词不能为空' }), {
      status: 400,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  const access = await getSearchAccess(authInfo.username).catch(() => null);
  if (!access) {
    return NextResponse.json({ error: '暂时无法读取搜索配置' }, { status: 503 });
  }
  const { apiSites, safeSearchEnabled } = access;
  const progressive = searchParams.get('progressive') === '1';
  const { preferred, others } = partitionVideoSourcesByPreference(
    apiSites,
    shouldPreferDytt(request.headers)
  );
  const sites = [...preferred, ...others];
  const normalizedQuery = normalizeSearchTitle(query);
  const abort = new AbortController();
  const disconnect = () => abort.abort();
  if (request.signal.aborted) disconnect();
  request.signal.addEventListener('abort', disconnect, { once: true });

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();

      const sendEvent = (payload: Record<string, unknown>) => {
        if (!abort.signal.aborted) {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`)
          );
        }
      };

      sendEvent({
        type: 'start',
        query,
        totalSources: sites.length,
        preferredSources: preferred.length,
        timestamp: Date.now(),
      });

      let completedSources = 0;
      let totalResults = 0;
      const verifyResult = safeSearchEnabled
        ? createSafeSearchResultVerifier(abort.signal)
        : null;
      let nextIndex = 0;

      // 空出的并发位立即补给下一个来源，不等待最慢的同批请求。
      const worker = async () => {
        while (!abort.signal.aborted && nextIndex < sites.length) {
          const site = sites[nextIndex++];
          const isPreferred = preferred.includes(site);
          const source = { source: site.key, sourceName: site.name };
          const sent = new Set<string>();
          const started = Date.now();
          let earlyValidation: Promise<void> | undefined;
          const publish = (items: SearchResult[]) => {
            if (!items.length || abort.signal.aborted) return;
            items.forEach((item) => sent.add(item.id));
            totalResults += items.length;
            sendEvent({
              type: 'source_partial',
              ...source,
              results: isPreferred ? markPreferredResults(items) : items,
              elapsedMs: Date.now() - started,
            });
          };
          try {
            const page = await searchFromApiSiteWithTimeout(site, query, {
              signal: abort.signal,
              reportFailure: true,
              onFirstPage(items, hasMore) {
                if (!progressive || abort.signal.aborted) return;
                // 未校验的标题必须留到校验完成后发送。旧客户端仍接收整源结果。
                const ready = verifyResult
                  ? items.filter(hasTrustedDoubanId)
                  : items;
                if (hasMore || ready.length !== items.length) publish(ready);
                if (!verifyResult) return;
                // 无 ID 的精确命中优先校验，不能被同页大量无关标题挡住。
                const exact = items.filter(
                  (item) =>
                    !sent.has(item.id) &&
                    !hasTrustedDoubanId(item) &&
                    normalizeSearchTitle(item.title) === normalizedQuery
                );
                if (exact.length) {
                  earlyValidation = filterSafeSearchResults(
                    exact,
                    verifyResult
                  ).then(publish);
                }
              },
            });
            if (abort.signal.aborted) return;
            const remaining = page.filter((item) => !sent.has(item.id));
            const verified = verifyResult
              ? await filterSafeSearchResults(remaining, verifyResult)
              : remaining;
            await earlyValidation;
            const results = verified.filter((item) => !sent.has(item.id));
            totalResults += results.length;
            sendEvent({
              type: 'source_result',
              ...source,
              results: isPreferred ? markPreferredResults(results) : results,
              timestamp: Date.now(),
              elapsedMs: Date.now() - started,
            });
          } catch {
            sendEvent({
              type: 'source_error',
              ...source,
              error: '搜索失败',
              timestamp: Date.now(),
              elapsedMs: Date.now() - started,
            });
          }
          completedSources++;
        }
      };

      try {
        await Promise.all(
          Array.from(
            { length: Math.min(SEARCH_BATCH_SIZE, sites.length) },
            worker
          )
        );
        sendEvent({
          type: 'complete',
          totalResults,
          completedSources,
          timestamp: Date.now(),
        });
        if (!abort.signal.aborted) controller.close();
      } finally {
        request.signal.removeEventListener('abort', disconnect);
      }
    },
    cancel: disconnect,
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  });
}
