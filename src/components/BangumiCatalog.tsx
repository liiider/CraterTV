'use client';

import { useEffect, useState } from 'react';

import type { CatalogList, CatalogPage } from '@/lib/bangumi-catalog';

import DoubanCardSkeleton from './DoubanCardSkeleton';
import VideoCard from './VideoCard';
import VirtualGrid from './VirtualGrid';

export default function BangumiCatalog({
  list,
  onDenied,
}: {
  list: CatalogList;
  onDenied: () => void;
}) {
  const [page, setPage] = useState<CatalogPage>({ items: [], nextOffset: 0 });
  const [request, setRequest] = useState({ offset: 0 });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading'
  );
  const seasonal = list === 'season' || list === 'preview';

  useEffect(() => {
    const controller = new AbortController();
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
      if (!response.ok) throw new Error('无法加载动漫列表');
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
    load().catch(() => {
      if (!controller.signal.aborted) setStatus('error');
    });
    return () => controller.abort();
  }, [list, request, onDenied]);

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
            {seasonal ? (
              item.date && (
                <p className='mt-1 text-center text-xs text-gray-600 dark:text-gray-400'>
                  {item.date} {list === 'preview' ? '预计首播' : '首播'}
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
      <div
        className='py-6 text-center text-sm text-gray-600 dark:text-gray-400'
        role='status'
      >
        {status === 'ready' && !page.items.length && <p>暂无相关内容</p>}
        {status === 'error' && (
          <p className='mb-3'>暂时无法获取 Bangumi 动漫列表</p>
        )}
        {page.nextOffset !== null && (
          <button
            type='button'
            disabled={status === 'loading'}
            className='rounded-full border border-gray-300 px-6 py-2.5 hover:text-theme-primary disabled:opacity-60 dark:border-gray-600'
            onClick={() => {
              if (page.nextOffset === null) return;
              setStatus('loading');
              setRequest({ offset: page.nextOffset });
            }}
          >
            {status === 'loading'
              ? '加载中…'
              : status === 'error'
              ? '重试'
              : '加载更多'}
          </button>
        )}
      </div>
    </>
  );
}
