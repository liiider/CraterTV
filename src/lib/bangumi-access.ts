import { AuthCookieRequest, getAuthInfoFromCookie } from '@/lib/auth';
import { getConfig } from '@/lib/config';

type BroadcastAccess =
  | { status: 200; cacheTime: number }
  | { status: 401 | 403 | 503; error: string };

// 页面和日历接口共用同一套规则。中间件负责校验登录签名。
export async function getBroadcastAccess(
  request: AuthCookieRequest
): Promise<BroadcastAccess> {
  const auth = getAuthInfoFromCookie(request);
  const local =
    (process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage') === 'localstorage';
  if (local) {
    return process.env.PASSWORD && auth?.password === process.env.PASSWORD
      ? { status: 200, cacheTime: 7200 }
      : { status: 401, error: '请先登录' };
  }
  if (!auth?.username) return { status: 401, error: '请先登录' };

  const config = await getConfig({ requireFresh: true }).catch(() => null);
  if (!config) return { status: 503, error: '暂时无法读取用户组配置' };

  const { Users, Tags } = config.UserConfig;
  const user = Users.find((entry) => entry.username === auth.username);
  const allowed =
    user &&
    !user.banned &&
    (!user.tags?.length ||
      user.tags.some((name) =>
        Tags?.some(
          (group) => group.name === name && group.dailyBroadcastEnabled === true
        )
      ));
  if (!allowed) return { status: 403, error: '未开放每日放送' };
  return {
    status: 200,
    cacheTime: config.SiteConfig.SiteInterfaceCacheTime || 7200,
  };
}
