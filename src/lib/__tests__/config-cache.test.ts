jest.mock('@/lib/db', () => ({
  db: {
    getAdminConfig: jest.fn(),
    getAllUsers: jest.fn(),
    saveAdminConfig: jest.fn(),
  },
}));

import type { AdminConfig } from '@/lib/admin.types';
import {
  getConfig,
  getConfigForUser,
  getSearchAccess,
  isSafeSearchEnabledForUser,
  resetConfig,
  setCachedConfig,
} from '@/lib/config';
import { db } from '@/lib/db';

const mockedDb = db as jest.Mocked<typeof db>;
let consoleErrorSpy: jest.SpyInstance;

function createConfig(siteName: string): AdminConfig {
  return {
    ConfigFile: '{}',
    ConfigSubscribtion: {
      URL: '',
      AutoUpdate: false,
      LastCheck: '',
    },
    SiteConfig: {
      SiteName: siteName,
      Announcement: '',
      SearchDownstreamMaxPage: 5,
      SiteInterfaceCacheTime: 7200,
      DoubanProxyType: 'direct',
      DoubanProxy: '',
      DoubanImageProxyType: 'direct',
      DoubanImageProxy: '',
      FluidSearch: true,
      EnableWebLive: false,
    },
    UserConfig: { Users: [], Tags: [] },
    SourceConfig: [],
    CustomCategories: [],
    LiveConfig: [],
  };
}

describe('getConfig cache refresh', () => {
  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation();
    mockedDb.getAdminConfig.mockReset();
    mockedDb.getAllUsers.mockReset();
    mockedDb.saveAdminConfig.mockReset();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('does not initialize or persist when the initial database read fails', async () => {
    const readError = new Error('temporary database failure');
    mockedDb.getAdminConfig.mockRejectedValue(readError);

    await expect(getConfig({ forceRefresh: true })).rejects.toBe(readError);

    expect(mockedDb.getAllUsers).not.toHaveBeenCalled();
    expect(mockedDb.saveAdminConfig).not.toHaveBeenCalled();
  });

  it('initializes and persists when the database confirms no config exists', async () => {
    mockedDb.getAdminConfig.mockResolvedValue(null);
    mockedDb.getAllUsers.mockResolvedValue([]);

    await expect(getConfig({ forceRefresh: true })).resolves.toBeDefined();

    expect(mockedDb.getAllUsers).toHaveBeenCalledTimes(1);
    expect(mockedDb.saveAdminConfig).toHaveBeenCalledTimes(1);
  });

  it('reloads persisted configuration when forceRefresh is requested', async () => {
    mockedDb.getAdminConfig
      .mockResolvedValueOnce(createConfig('old'))
      .mockResolvedValueOnce(createConfig('new'));

    await expect(getConfig({ forceRefresh: true })).resolves.toMatchObject({
      SiteConfig: { SiteName: 'old' },
    });
    await expect(getConfig({ forceRefresh: true })).resolves.toMatchObject({
      SiteConfig: { SiteName: 'new' },
    });

    expect(mockedDb.getAdminConfig).toHaveBeenCalledTimes(2);
  });

  it('refreshes a stale cached config when a newly added user is missing', async () => {
    const staleConfig = createConfig('stale');
    const refreshedConfig = createConfig('refreshed');
    refreshedConfig.UserConfig.Users.push({
      username: 'new-viewer',
      role: 'user',
      banned: false,
    });
    mockedDb.getAdminConfig
      .mockResolvedValueOnce(staleConfig)
      .mockResolvedValueOnce(refreshedConfig);

    await getConfig({ forceRefresh: true });

    await expect(getConfigForUser('new-viewer')).resolves.toBe(refreshedConfig);
    expect(mockedDb.getAdminConfig).toHaveBeenCalledTimes(2);
  });

  it('does not write a persisted configuration back during a read', async () => {
    mockedDb.getAdminConfig.mockResolvedValue(createConfig('persisted'));

    await getConfig({ forceRefresh: true });

    expect(mockedDb.saveAdminConfig).not.toHaveBeenCalled();
  });

  it('returns the cached config without persisting when a refresh read fails', async () => {
    const persistedConfig = createConfig('cached');
    mockedDb.getAdminConfig
      .mockResolvedValueOnce(persistedConfig)
      .mockRejectedValueOnce(new Error('temporary database failure'));

    await getConfig({ forceRefresh: true });

    await expect(getConfig({ forceRefresh: true })).resolves.toBe(
      persistedConfig
    );
    expect(mockedDb.saveAdminConfig).not.toHaveBeenCalled();
  });

  it('does not keep safe search enabled after the user is removed from all groups', async () => {
    const groupedConfig = createConfig('grouped');
    groupedConfig.UserConfig.Users.push({
      username: 'viewer',
      role: 'user',
      banned: false,
      tags: ['restricted'],
    });
    groupedConfig.UserConfig.Tags = [
      {
        name: 'restricted',
        enabledApis: [],
        safeSearchEnabled: true,
      },
    ];

    const ungroupedConfig = createConfig('ungrouped');
    ungroupedConfig.UserConfig.Users.push({
      username: 'viewer',
      role: 'user',
      banned: false,
    });
    ungroupedConfig.UserConfig.Tags = groupedConfig.UserConfig.Tags;

    mockedDb.getAdminConfig
      .mockResolvedValueOnce(groupedConfig)
      .mockResolvedValueOnce(ungroupedConfig);

    await getConfig({ forceRefresh: true });

    await expect(isSafeSearchEnabledForUser('viewer')).resolves.toBe(false);
    expect(mockedDb.getAdminConfig).toHaveBeenCalledTimes(2);
  });

  it('enables safe search only for users assigned to an enabled group', async () => {
    const config = createConfig('group-policy');
    config.UserConfig.Users.push(
      {
        username: 'grouped-viewer',
        role: 'user',
        banned: false,
        tags: ['restricted'],
      },
      {
        username: 'ungrouped-viewer',
        role: 'user',
        banned: false,
      }
    );
    config.UserConfig.Tags = [
      {
        name: 'restricted',
        enabledApis: [],
        safeSearchEnabled: true,
      },
    ];
    mockedDb.getAdminConfig.mockResolvedValue(config);

    await expect(isSafeSearchEnabledForUser('grouped-viewer')).resolves.toBe(
      true
    );
    await expect(isSafeSearchEnabledForUser('ungrouped-viewer')).resolves.toBe(
      false
    );
  });

  it('coalesces expired reads and never replaces a newer local save', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(100);
    try {
      await setCachedConfig(createConfig('old'));
      clock.mockReturnValue(300101);
      const fresh = createConfig('saved');
      let resolve!: (config: AdminConfig) => void;
      mockedDb.getAdminConfig.mockReturnValueOnce(
        new Promise((r) => {
          resolve = r;
        })
      );
      const pending = Promise.all([getConfig(), getConfig()]);
      expect(mockedDb.getAdminConfig).toHaveBeenCalledTimes(1);
      await setCachedConfig(fresh);
      resolve(createConfig('stale'));
      await expect(pending).resolves.toEqual([fresh, fresh]);
      await expect(getConfig()).resolves.toBe(fresh);
    } finally {
      clock.mockRestore();
    }
  });

  it('uses the same freshly loaded group for search sources and policy', async () => {
    const fresh = createConfig('new');
    fresh.UserConfig.Users.push({
      username: 'reader',
      role: 'user',
      banned: false,
      tags: ['group'],
      enabledApis: ['a', 'b'],
    });
    fresh.UserConfig.Tags = [
      { name: 'group', enabledApis: ['b'], safeSearchEnabled: true },
    ];
    fresh.SourceConfig = ['a', 'b'].map((key) => ({
      key,
      name: key,
      api: 'https://example.invalid',
      from: 'custom',
    }));
    mockedDb.getAdminConfig.mockResolvedValueOnce(fresh);
    await expect(getSearchAccess('reader')).resolves.toMatchObject({
      apiSites: [{ key: 'b' }],
      safeSearchEnabled: true,
    });
    expect(mockedDb.getAdminConfig).toHaveBeenCalledTimes(1);
  });

  it('does not authorize searches from stale data during a failed refresh', async () => {
    await setCachedConfig(createConfig('cached'));
    mockedDb.getAdminConfig.mockRejectedValueOnce(new Error('offline'));
    await expect(getSearchAccess('reader')).rejects.toThrow('offline');
    expect(mockedDb.saveAdminConfig).not.toHaveBeenCalled();
  });

  it('does not rebuild or persist during reset when the database read fails', async () => {
    const readError = new Error('temporary database failure');
    mockedDb.getAdminConfig.mockRejectedValue(readError);

    await expect(resetConfig()).rejects.toBe(readError);

    expect(mockedDb.getAllUsers).not.toHaveBeenCalled();
    expect(mockedDb.saveAdminConfig).not.toHaveBeenCalled();
  });
});
