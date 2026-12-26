'use client';

import { useEffect, useRef, useState } from 'react';

import type { CatalogList, CatalogPage } from '@/lib/bangumi-catalog';

import DoubanCardSkeleton from './DoubanCardSkeleton';
import VideoCard from './VideoCard';
import VirtualGrid from './VirtualGrid';

const retryDelaysMs = [800, 2000];

export default function BangumiCatalog({
  list,
  onDenied,
}: {
  list: CatalogList;
  onDenied: () => void;
}) {
  const [page, setPage] = useState<CatalogPage>({ items: [], nextOffset: 0 });
  const [request, setRequest] = useState({ offset: 0 });
  const footerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  );

  useEffect(() => {
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let retries = 0;

    async function load() {
      const response = await fetch(
        `/api/bangumi/catalog?list=${list}&offset=${request.offset}`,
        { method: 'POST', cache: 'no-store', signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        onDenied();
        return;
      }
      if (response.status === 408 || response.status >= 500) {
        throw new Error('动漫列表请求暂时失败');
      }
      if (!response.ok) {
        setStatus('error');
        return;
      }
      const data: CatalogPage = await response.json();
      if (controller.signal.aborted) return;
      setPage((previous) => {
        const seen = new Set(previous.items.map((item) => item.id));
        return {
          items: [
            ...previous.items,
            ...data.items.filter((item) => !seen.has(item.id)),
          ],
          nextOffset: data.nextOffset,
        };
      });
      setStatus('ready');
    }
    function attempt() {
      load().catch(() => {
        if (controller.signal.aborted) return;
        if (retries >= retryDelaysMs.length) {
          setStatus('error');
          return;
        }
        retryTimer = setTimeout(attempt, retryDelaysMs[retries]);
        retries += 1;
      });
    }

    attempt();
    return () => {
      clearTimeout(retryTimer);
      controller.abort();
    };
  }, [list, request, onDenied]);

  useEffect(() => {
    const footer = footerRef.current;
    const offset = page.nextOffset;
    if (!footer || status !== 'ready' || offset === null) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        setStatus('loading');
        setRequest({ offset });
      },
      { threshold: 0.1 }
    );
    observer.observe(footer);
    return () => observer.disconnect();
  }, [status, page.nextOffset]);

  if (status === 'loading' && !page.items.length) {
    return (
      <div
        aria-busy='true'
        className='grid grid-cols-3 gap-x-2 gap-y-12 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] sm:gap-x-8 sm:gap-y-20'
      >
        {Array.from({ length: 12 }, (_, index) => (
          <DoubanCardSkeleton key={index} />
        ))}
      </div>
    );
  }

  return (
    <>
      <VirtualGrid
        items={page.items}
        className='grid-cols-3 gap-x-2 px-0 sm:px-2 sm:grid-cols-[repeat(auto-fill,minmax(160px,1fr))] sm:gap-x-8'
        rowGapClass='pb-12 sm:pb-20'
        estimateRowHeight={320}
        renderItem={(item) => (
          <div key={item.id} className='relative w-full'>
            <VideoCard
              from='douban'
              isBangumi
              title={item.title}
              poster={item.poster}
              douban_id={Number(item.id)}
              rate={item.rate}
              year={item.year}
            />
            {list === 'season' ? (
              item.date && (
                <p className='mt-1 text-center text-xs text-gray-600 dark:text-gray-400'>
                  {item.date} 首播
                </p>
              )
            ) : (
              <span className='pointer-events-none absolute bottom-9 left-2 rounded-md bg-black/75 px-2 py-1 text-xs font-bold tabular-nums text-white'>
                {item.position}
              </span>
            )}
          </div>
        )}
      />
      <div role='status'>
        {status === 'error' ? (
          <div className='py-6 text-center text-sm text-gray-600 dark:text-gray-400'>
            <p className='mb-3'>暂时无法获取 Bangumi 动漫列表</p>
            <button
              type='button'
              className='rounded-full border border-gray-300 px-6 py-2.5 hover:text-theme-primary dark:border-gray-600'
              onClick={() => {
                setStatus('loading');
                setRequest({ offset: request.offset });
              }}
            >
              重试
            </button>
          </div>
        ) : page.nextOffset === null ? (
          <div className='text-center text-gray-500 py-8'>
            {page.items.length ? '已加载全部内容' : '暂无相关内容'}
          </div>
        ) : (
          <div ref={footerRef} className='flex justify-center mt-12 py-8'>
            {status === 'loading' && (
              <div className='flex items-center gap-2'>
                <div className='animate-spin rounded-full h-6 w-6 border-b-2 border-theme-primary' />
                <span className='text-gray-600'>加载中...</span>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
