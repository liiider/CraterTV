/* eslint-disable no-console*/

import { NextRequest, NextResponse } from 'next/server';

import { getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';
import { db } from '@/lib/db';
import { passwordChangeError } from '@/lib/request-guards';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const storageType = process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage';

  // 不支持 localstorage 模式
  if (storageType === 'localstorage') {
    return NextResponse.json(
      {
        error: '不支持本地存储模式修改密码',
      },
      { status: 400 }
    );
  }

  try {
    // 获取认证信息
    const authInfo = getAuthInfoFromCookie(request);
    if (!authInfo || !authInfo.username) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const username = authInfo.username;

    // 不允许站长修改密码（站长用户名等于 process.env.USERNAME）
    if (username === process.env.USERNAME) {
      return NextResponse.json(
        { error: '站长不能通过此接口修改密码' },
        { status: 403 }
      );
    }

    const body = await request.json().catch(() => null);
    const { oldPassword, newPassword } = body ?? {};
    const error = passwordChangeError(oldPassword, newPassword);
    if (error) return NextResponse.json({ error }, { status: 400 });

    const config = await getConfig({ requireFresh: true });
    const account = config.UserConfig.Users.find(
      (u) => u.username === username
    );
    if (!account || account.banned) {
      return NextResponse.json({ error: '账号不可用' }, { status: 403 });
    }
    if (!(await db.verifyUser(username, oldPassword))) {
      return NextResponse.json({ error: '当前密码错误' }, { status: 401 });
    }
    await db.changePassword(username, newPassword);

    return NextResponse.json({ ok: true });
  } catch {
    console.error('修改密码失败');
    return NextResponse.json(
      {
        error: '修改密码失败',
      },
      { status: 500 }
    );
  }
}
