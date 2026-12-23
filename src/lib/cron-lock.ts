// The lease doubles as the minimum interval between runs. After a crash it
// expires on its own. Only the current holder may extend it.
export const CRON_KEY = 'cratertv:cron:lease';
export const CRON_TTL_SECONDS = 300;
export const RENEW_CRON = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('EXPIRE', KEYS[1], ARGV[2])
  end
  return 0
`;
