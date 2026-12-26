import { cookies } from 'next/headers';
import { Suspense } from 'react';

import { getBroadcastAccess } from '@/lib/bangumi-access';

import DoubanPageClient from './DoubanPageClient';

export default async function DoubanPage({
  searchParams,
}: {
  searchParams: { type?: string | string[]; tab?: string | string[] };
}) {
  const { type: category, tab } = searchParams;
  const type = (Array.isArray(category) ? category[0] : category) || 'movie';
  const series = (Array.isArray(tab) ? tab[0] : tab) === 'series';
  const dailyEnabled =
    type === 'anime' &&
    (await getBroadcastAccess({ cookies: cookies() })).status === 200;

  return (
    <Suspense>
      <DoubanPageClient
        key={`${type}:${series}:${dailyEnabled}`}
        type={type}
        series={series}
        dailyEnabled={dailyEnabled}
      />
    </Suspense>
  );
}
