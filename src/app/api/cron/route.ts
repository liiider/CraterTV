/* eslint-disable no-console,@typescript-eslint/no-explicit-any */

import { randomUUID, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

import { getConfig, refineConfig, setCachedConfig } from '@/lib/config';
import { CRON_TTL_SECONDS } from '@/lib/cron-lock';
import { db } from '@/lib/db';
import { fetchVideoDetail } from '@/lib/fetchVideoDetail';
import { refreshLiveChannels } from '@/lib/live';
import { SearchResult } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Job = { failures: number; signal: AbortSignal };

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const storage = process.env.NEXT_PUBLIC_STORAGE_TYPE;
  if (!secret || !storage || storage === 'localstorage') {
    return NextResponse.json({ error: 'Scheduled refresh disabled' }, { status: 503 });
  }
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from('Bearer ' + secret);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const token = randomUUID();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const scheduleRenewal = () => {
    timer = setTimeout(async () => {
      try {
        if (!(await db.renewCronLock(token))) controller.abort();
        if (!controller.signal.aborted) scheduleRenewal();
      } catch {
        controller.abort();
      }
    }, (CRON_TTL_SECONDS * 1000) / 3);
  };
  try {
    if (!(await db.acquireCronLock(token))) {
      return NextResponse.json({ success: true, skipped: true });
    }
    scheduleRenewal();
    const job = { failures: 0, signal: controller.signal };
    await refreshConfig(job);
    await refreshAllLiveChannels(job);
    await refreshRecordAndFavorites(job);
    job.signal.throwIfAborted();
    return NextResponse.json(
      { success: !job.failures, failures: job.failures },
      { status: job.failures ? 500 : 200 }
    );
  } catch {
    console.error('定时刷新失败或任务锁已失效');
    return NextResponse.json({ success: false }, { status: 500 });
  } finally {
    controller.abort();
    clearTimeout(timer);
  }
}

async function refreshAllLiveChannels(job: Job) {
  job.signal.throwIfAborted();
  const config = await getConfig({ requireFresh: true });
  const counts = new Map<string, number>();

  // 并发刷新所有启用的直播源
  const refreshPromises = (config.LiveConfig || [])
    .filter(liveInfo => !liveInfo.disabled)
    .map(async (liveInfo) => {
      try {
        const nums = await refreshLiveChannels(liveInfo);
        if (liveInfo.channelNumber !== nums) counts.set(liveInfo.key, nums);
      } catch {
        job.failures++;
        console.error('刷新直播源失败');
      }
    });

  // 等待所有刷新任务完成
  await Promise.all(refreshPromises);

  if (!counts.size) return;
  // Reload after network I/O so a concurrent admin edit isn't overwritten.
  const latest = await getConfig({ requireFresh: true });
  const updated = {
    ...latest,
    LiveConfig: latest.LiveConfig?.map(live => {
      const count = counts.get(live.key);
      const sameSource = config.LiveConfig?.some(s => s.key === live.key && s.url === live.url);
      return count !== undefined && sameSource && !live.disabled
        ? { ...live, channelNumber: count } : live;
    }),
  };
  job.signal.throwIfAborted();
  await db.saveAdminConfig(updated);
  await setCachedConfig(updated);
}

async function refreshConfig(job: Job) {
  const config = await getConfig({ requireFresh: true });
  if (config && config.ConfigSubscribtion && config.ConfigSubscribtion.URL && config.ConfigSubscribtion.AutoUpdate) {
    try {
      const response = await fetch(config.ConfigSubscribtion.URL, {
        signal: job.signal,
        cache: 'no-store',
      });

      if (!response.ok) {
        throw new Error(`请求失败: ${response.status} ${response.statusText}`);
      }

      const configContent = await response.text();

      // 对 configContent 进行 base58 解码
      let decodedContent;
      try {
        const bs58 = (await import('bs58')).default;
        const decodedBytes = bs58.decode(configContent);
        decodedContent = new TextDecoder().decode(decodedBytes);
      } catch (decodeError) {
        console.warn('Base58 解码失败:', decodeError);
        throw decodeError;
      }

      try {
        JSON.parse(decodedContent);
      } catch (e) {
        throw new Error('配置文件格式错误，请检查 JSON 语法');
      }
      const latest = await getConfig({ requireFresh: true });
      if (!latest.ConfigSubscribtion.AutoUpdate ||
          latest.ConfigSubscribtion.URL !== config.ConfigSubscribtion.URL) return;
      const updated = structuredClone(latest);
      updated.ConfigFile = decodedContent;
      updated.ConfigSubscribtion.LastCheck = new Date().toISOString();
      job.signal.throwIfAborted();
      await db.saveAdminConfig(refineConfig(updated));
      await setCachedConfig(updated);
    } catch {
      job.failures++;
      console.error('刷新配置失败');
    }
  } else {
    console.log('跳过刷新：未配置订阅地址或自动更新');
  }
}

async function refreshRecordAndFavorites(job: Job) {
  job.signal.throwIfAborted();
  try {
    const users = await db.getAllUsers();
    if (process.env.USERNAME && !users.includes(process.env.USERNAME)) {
      users.push(process.env.USERNAME);
    }
    // 函数级缓存：key 为 `${source}+${id}`，值为 Promise<VideoDetail | null>
    const detailCache = new Map<string, Promise<SearchResult | null>>();

    // 获取详情 Promise（带缓存和错误处理）
    const getDetail = async (
      source: string,
      id: string,
      fallbackTitle: string
    ): Promise<SearchResult | null> => {
      const key = `${source}+${id}`;
      let promise = detailCache.get(key);
      if (!promise) {
        promise = fetchVideoDetail({
          source,
          id,
          fallbackTitle: fallbackTitle.trim(),
        })
          .then((detail) => {
            const successPromise = Promise.resolve(detail);
            detailCache.set(key, successPromise);
            return detail;
          })
          .catch((err) => {
            console.error(`获取视频详情失败 (${source}+${id}):`, err);
            return null;
          });
        detailCache.set(key, promise);
      }
      return promise;
    };

    // 并发限制工具
    const runWithConcurrency = async <T>(
      tasks: (() => Promise<T>)[],
      concurrency: number
    ): Promise<T[]> => {
      const results: T[] = [];
      let index = 0;
      const worker = async () => {
        while (index < tasks.length && !job.signal.aborted) {
          const i = index++;
          results[i] = await tasks[i]();
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
      return results;
    };

    // 处理单个用户的播放记录和收藏
    const processUser = async (user: string) => {

      // 播放记录
      try {
        const playRecords = await db.getAllPlayRecords(user);
        const entries = Object.entries(playRecords);
        const totalRecords = entries.length;
        let processedRecords = 0;

        const tasks = entries.map(([key, record]) => async () => {
          try {
            const [source, id] = key.split('+');
            if (!source || !id) {
              console.warn(`跳过无效的播放记录键: ${key}`);
              return;
            }

            const detail = await getDetail(source, id, record.title);
            if (!detail) {
              job.failures++;
              console.warn(`跳过无法获取详情的播放记录: ${key}`);
              return;
            }

            const episodeCount = detail.episodes?.length || 0;
            if (episodeCount > 0 && episodeCount !== record.total_episodes) {
              job.signal.throwIfAborted();
              await db.savePlayRecord(user, source, id, {
                title: detail.title || record.title,
                source_name: record.source_name,
                cover: detail.poster || record.cover,
                index: record.index,
                total_episodes: episodeCount,
                play_time: record.play_time,
                year: detail.year || record.year,
                total_time: record.total_time,
                save_time: record.save_time,
                search_title: record.search_title,
              });
              console.log(
                `更新播放记录: ${record.title} (${record.total_episodes} -> ${episodeCount})`
              );
            }

            processedRecords++;
          } catch {
            job.failures++;
            console.error('处理播放记录失败');
          }
        });

        await runWithConcurrency(tasks, 5);
        console.log(`播放记录处理完成: ${processedRecords}/${totalRecords}`);
      } catch {
        job.failures++;
        console.error('获取用户播放记录失败');
      }

      // 收藏
      try {
        let favorites = await db.getAllFavorites(user);
        favorites = Object.fromEntries(
          Object.entries(favorites).filter(([_, fav]) => fav.origin !== 'live')
        );
        const favEntries = Object.entries(favorites);
        const totalFavorites = favEntries.length;
        let processedFavorites = 0;

        const tasks = favEntries.map(([key, fav]) => async () => {
          try {
            const [source, id] = key.split('+');
            if (!source || !id) {
              console.warn(`跳过无效的收藏键: ${key}`);
              return;
            }

            const favDetail = await getDetail(source, id, fav.title);
            if (!favDetail) {
              job.failures++;
              console.warn(`跳过无法获取详情的收藏: ${key}`);
              return;
            }

            const favEpisodeCount = favDetail.episodes?.length || 0;
            if (favEpisodeCount > 0 && favEpisodeCount !== fav.total_episodes) {
              job.signal.throwIfAborted();
              await db.saveFavorite(user, source, id, {
                title: favDetail.title || fav.title,
                source_name: fav.source_name,
                cover: favDetail.poster || fav.cover,
                year: favDetail.year || fav.year,
                total_episodes: favEpisodeCount,
                save_time: fav.save_time,
                search_title: fav.search_title,
              });
              console.log(
                `更新收藏: ${fav.title} (${fav.total_episodes} -> ${favEpisodeCount})`
              );
            }

            processedFavorites++;
          } catch {
            job.failures++;
            console.error('处理收藏失败');
          }
        });

        await runWithConcurrency(tasks, 5);
        console.log(`收藏处理完成: ${processedFavorites}/${totalFavorites}`);
      } catch {
        job.failures++;
        console.error('获取用户收藏失败');
      }
    };

    // 用户间并发处理（限制 3 个用户同时处理）
    const userTasks = users.map((user) => () => processUser(user));
    await runWithConcurrency(userTasks, 3);

    console.log('刷新播放记录/收藏任务完成');
  } catch {
    job.failures++;
    console.error('刷新播放记录和收藏失败');
  }
}
