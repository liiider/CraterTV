// Validate against a fixed origin so the check also works during server rendering.
export function safeLoginPath(target: string | null): string {
  if (
    !target?.startsWith('/') ||
    target.startsWith('//') ||
    target.includes('\\') ||
    /[\r\n\t]/.test(target)
  )
    return '/';
  const origin = 'https://local.invalid';
  try {
    const url = new URL(target, origin);
    if (url.origin !== origin || url.pathname.startsWith('//')) return '/';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/';
  }
}

export function serializeRuntimeConfig(config: object): string {
  return JSON.stringify(config)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function passwordChangeError(
  oldPassword: unknown,
  newPassword: unknown
): string | null {
  if (typeof oldPassword !== 'string' || !oldPassword) return '请输入当前密码';
  if (typeof newPassword !== 'string' || newPassword.trim().length < 6) {
    return '新密码至少需要 6 个字符';
  }
  if (oldPassword === newPassword) return '新密码不能与当前密码相同';
  return null;
}
