/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { getConfig } from '@/lib/config';
import { CURRENT_VERSION } from '@/lib/version';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  console.log('server-config called: ', request.url);

  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';
  const siteName =
    storageType === 'localstorage'
      ? process.env.NEXT_PUBLIC_SITE_NAME || 'CraterTV'
      : (await getConfig()).SiteConfig.SiteName;
  const result = {
    SiteName: siteName,
    StorageType: storageType,
    Version: CURRENT_VERSION,
  };
  return NextResponse.json(result);
}
