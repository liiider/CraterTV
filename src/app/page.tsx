import { cookies } from 'next/headers';
import { Suspense } from 'react';

import { getBroadcastAccess } from '@/lib/bangumi-access';

import HomeClient from './HomeClient';

export default async function Home() {
  const access = await getBroadcastAccess({ cookies: cookies() });
  return (
    <Suspense>
      <HomeClient dailyEnabled={access.status === 200} />
    </Suspense>
  );
}
