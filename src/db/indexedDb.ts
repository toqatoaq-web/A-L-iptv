import type {
  AccountRecord,
  AppSettings,
  EpgProgram,
  EpgReminder,
  FavoriteItem,
  LiveChannel,
  MediaType,
  RadioStation,
  SeriesItem,
  VodMovie,
  WatchHistoryItem,
} from '../types/iptv';
import type { BackupPayload } from '../utils/cryptoBackup';

const DB_NAME = 'iptv_db';
const DB_VERSION = 3;

const STORES = {
  ACCOUNTS: 'accounts',
  LIVE: 'live_channels',
  MOVIES: 'vod_movies',
  SERIES: 'series',
  FAVORITES: 'favorites',
  HISTORY: 'watch_history',
  SETTINGS: 'settings',
  RADIO: 'radio_stations',
  EPG: 'epg_programs',
  REMINDERS: 'epg_reminders',
} as const;

export const DEFAULT_RADIO_STATIONS: RadioStation[] = [
  {
    id: 'radio_quran_cairo',
    name: 'إذاعة القرآن الكريم',
    subtitle: 'مباشر - القاهرة',
    primaryUrl: 'https://stream.radiojar.com/8s5u5tpdtwzuv',
    fallbackUrl: 'https://n0e.radiojar.com/8s5u5tpdtwzuv',
    isDefault: true,
    createdAt: 1,
  },
  {
    id: 'radio_nogoum_fm',
    name: 'نجوم إف إم 100.6',
    subtitle: 'Nogoum FM',
    primaryUrl: 'https://audio.nrpstream.com/listen/nogoumfm/radio.mp3',
    fallbackUrl: 'https://nogoumfm.radioca.st/stream',
    isDefault: true,
    createdAt: 2,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'singleton',
  proxyMode: 'direct_with_vercel_proxy',
  cloudflareWorkerUrl: '',
  autoPlayNextEpisode: true,
  preferredAspectRatio: 'contain',
  bufferMode: 'fast_zapping',
  autoFailover: true,
  autoCleanNames: true,
  mergeAllAccounts: true,
  silentBackgroundSync: true,
  privacyHideCredentials: false,
  lockSettingsWithPin: false,
  categoryPreferences: {},
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.ACCOUNTS)) {
        db.createObjectStore(STORES.ACCOUNTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.LIVE)) {
        const liveStore = db.createObjectStore(STORES.LIVE, { keyPath: 'id' });
        liveStore.createIndex('accountId', 'accountId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.MOVIES)) {
        const movieStore = db.createObjectStore(STORES.MOVIES, { keyPath: 'id' });
        movieStore.createIndex('accountId', 'accountId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SERIES)) {
        const seriesStore = db.createObjectStore(STORES.SERIES, { keyPath: 'id' });
        seriesStore.createIndex('accountId', 'accountId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.FAVORITES)) {
        const favStore = db.createObjectStore(STORES.FAVORITES, { keyPath: 'id' });
        favStore.createIndex('accountId', 'accountId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.HISTORY)) {
        const histStore = db.createObjectStore(STORES.HISTORY, { keyPath: 'id' });
        histStore.createIndex('accountId', 'accountId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.RADIO)) {
        db.createObjectStore(STORES.RADIO, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.EPG)) {
        const epgStore = db.createObjectStore(STORES.EPG, { keyPath: 'id' });
        epgStore.createIndex('channelKey', 'channelKey', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.REMINDERS)) {
        db.createObjectStore(STORES.REMINDERS, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
  });
}

async function deleteByAccountIndex(storeName: string, accountId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(storeName, 'readwrite');
  const store = tx.objectStore(storeName);
  const index = store.index('accountId');
  const keys = await reqToPromise(index.getAllKeys(IDBKeyRange.only(accountId)));
  for (const key of keys) {
    store.delete(key);
  }
  await txDone(tx);
}

async function batchPut<T>(storeName: string, items: T[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDatabase();
  const CHUNK_SIZE = 2000;
  for (let i = 0; i < items.length; i += CHUNK_SIZE) {
    const slice = items.slice(i, i + CHUNK_SIZE);
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    for (const item of slice) {
      store.put(item);
    }
    await txDone(tx);
  }
}

export const iptvDb = {
  // Accounts
  async getAccounts(): Promise<AccountRecord[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.ACCOUNTS, 'readonly');
    const list = await reqToPromise<AccountRecord[]>(tx.objectStore(STORES.ACCOUNTS).getAll());
    return list.sort((a, b) => Number(b.isActive) - Number(a.isActive));
  },

  async saveAccount(account: AccountRecord): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.ACCOUNTS, 'readwrite');
    const store = tx.objectStore(STORES.ACCOUNTS);

    if (account.isActive) {
      const existing = await reqToPromise<AccountRecord[]>(store.getAll());
      for (const acc of existing) {
        if (acc.id !== account.id && acc.isActive) {
          store.put({ ...acc, isActive: false });
        }
      }
    }

    store.put({ ...account, enabledForMerge: account.enabledForMerge ?? true });
    await txDone(tx);
  },

  async setActiveAccount(accountId: string): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.ACCOUNTS, 'readwrite');
    const store = tx.objectStore(STORES.ACCOUNTS);
    const all = await reqToPromise<AccountRecord[]>(store.getAll());
    for (const acc of all) {
      store.put({ ...acc, isActive: acc.id === accountId });
    }
    await txDone(tx);
  },

  async deleteAccount(accountId: string): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.ACCOUNTS, 'readwrite');
    tx.objectStore(STORES.ACCOUNTS).delete(accountId);
    await txDone(tx);

    await Promise.all([
      deleteByAccountIndex(STORES.LIVE, accountId),
      deleteByAccountIndex(STORES.MOVIES, accountId),
      deleteByAccountIndex(STORES.SERIES, accountId),
      deleteByAccountIndex(STORES.FAVORITES, accountId),
      deleteByAccountIndex(STORES.HISTORY, accountId),
    ]);
  },

  // Media catalogs
  async replaceAccountMedia(
    accountId: string,
    live: LiveChannel[],
    movies: VodMovie[],
    series: SeriesItem[]
  ): Promise<void> {
    await Promise.all([
      deleteByAccountIndex(STORES.LIVE, accountId),
      deleteByAccountIndex(STORES.MOVIES, accountId),
      deleteByAccountIndex(STORES.SERIES, accountId),
    ]);

    await batchPut(STORES.LIVE, live);
    await batchPut(STORES.MOVIES, movies);
    await batchPut(STORES.SERIES, series);
  },

  async getLiveChannels(accountId?: string): Promise<LiveChannel[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.LIVE, 'readonly');
    const store = tx.objectStore(STORES.LIVE);
    if (!accountId) {
      return reqToPromise<LiveChannel[]>(store.getAll());
    }
    return reqToPromise<LiveChannel[]>(store.index('accountId').getAll(IDBKeyRange.only(accountId)));
  },

  async getMovies(accountId?: string): Promise<VodMovie[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.MOVIES, 'readonly');
    const store = tx.objectStore(STORES.MOVIES);
    if (!accountId) {
      return reqToPromise<VodMovie[]>(store.getAll());
    }
    return reqToPromise<VodMovie[]>(store.index('accountId').getAll(IDBKeyRange.only(accountId)));
  },

  async updateMovieDetails(movie: VodMovie): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.MOVIES, 'readwrite');
    tx.objectStore(STORES.MOVIES).put(movie);
    await txDone(tx);
  },

  async getSeries(accountId?: string): Promise<SeriesItem[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SERIES, 'readonly');
    const store = tx.objectStore(STORES.SERIES);
    if (!accountId) {
      return reqToPromise<SeriesItem[]>(store.getAll());
    }
    return reqToPromise<SeriesItem[]>(store.index('accountId').getAll(IDBKeyRange.only(accountId)));
  },

  async updateSeriesDetails(seriesItem: SeriesItem): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SERIES, 'readwrite');
    tx.objectStore(STORES.SERIES).put(seriesItem);
    await txDone(tx);
  },

  // Favorites
  async getFavorites(accountId?: string): Promise<FavoriteItem[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.FAVORITES, 'readonly');
    const store = tx.objectStore(STORES.FAVORITES);
    if (!accountId) {
      return reqToPromise<FavoriteItem[]>(store.getAll());
    }
    return reqToPromise<FavoriteItem[]>(store.index('accountId').getAll(IDBKeyRange.only(accountId)));
  },

  async toggleFavorite(accountId: string, mediaType: MediaType, itemId: string): Promise<boolean> {
    const id = `${accountId}:${mediaType}:${itemId}`;
    const db = await openDatabase();
    const tx = db.transaction(STORES.FAVORITES, 'readwrite');
    const store = tx.objectStore(STORES.FAVORITES);
    const existing = await reqToPromise<FavoriteItem | undefined>(store.get(id));
    if (existing) {
      store.delete(id);
      await txDone(tx);
      return false;
    } else {
      store.put({
        id,
        accountId,
        mediaType,
        itemId,
        addedAt: Date.now(),
      });
      await txDone(tx);
      return true;
    }
  },

  // Watch History
  async getWatchHistory(accountId?: string): Promise<WatchHistoryItem[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.HISTORY, 'readonly');
    const store = tx.objectStore(STORES.HISTORY);
    const list = accountId
      ? await reqToPromise<WatchHistoryItem[]>(store.index('accountId').getAll(IDBKeyRange.only(accountId)))
      : await reqToPromise<WatchHistoryItem[]>(store.getAll());
    return list.sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async saveWatchHistory(entry: WatchHistoryItem): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.HISTORY, 'readwrite');
    tx.objectStore(STORES.HISTORY).put(entry);
    await txDone(tx);
  },

  async clearWatchHistory(): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.HISTORY, 'readwrite');
    tx.objectStore(STORES.HISTORY).clear();
    await txDone(tx);
  },

  // Settings
  async getSettings(): Promise<AppSettings> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SETTINGS, 'readonly');
    const found = await reqToPromise<AppSettings | undefined>(
      tx.objectStore(STORES.SETTINGS).get('singleton')
    );
    return found ? { ...DEFAULT_SETTINGS, ...found } : DEFAULT_SETTINGS;
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SETTINGS, 'readwrite');
    tx.objectStore(STORES.SETTINGS).put({ ...settings, id: 'singleton' });
    await txDone(tx);
  },

  // Radio Stations
  async getRadioStations(): Promise<RadioStation[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.RADIO, 'readonly');
    const list = await reqToPromise<RadioStation[]>(tx.objectStore(STORES.RADIO).getAll());
    if (list.length === 0) {
      const writeTx = db.transaction(STORES.RADIO, 'readwrite');
      const store = writeTx.objectStore(STORES.RADIO);
      for (const station of DEFAULT_RADIO_STATIONS) {
        store.put(station);
      }
      await txDone(writeTx);
      return [...DEFAULT_RADIO_STATIONS];
    }
    return list.sort((a, b) => a.createdAt - b.createdAt);
  },

  async saveRadioStation(station: RadioStation): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.RADIO, 'readwrite');
    tx.objectStore(STORES.RADIO).put(station);
    await txDone(tx);
  },

  async deleteRadioStation(stationId: string): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.RADIO, 'readwrite');
    tx.objectStore(STORES.RADIO).delete(stationId);
    await txDone(tx);
  },

  // EPG Programs & Reminders
  async saveEpgPrograms(programs: EpgProgram[]): Promise<void> {
    const now = Date.now();
    // Retain up to 7 days past for Catch-Up and future programs
    const cutoff = now - 7 * 24 * 60 * 60 * 1000;
    const valid = programs.filter((p) => p.endMs >= cutoff);
    await batchPut(STORES.EPG, valid);
  },

  async getAllEpgPrograms(): Promise<EpgProgram[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.EPG, 'readonly');
    return reqToPromise<EpgProgram[]>(tx.objectStore(STORES.EPG).getAll());
  },

  async getEpgForChannel(channelKey: string): Promise<EpgProgram[]> {
    if (!channelKey) return [];
    const db = await openDatabase();
    const tx = db.transaction(STORES.EPG, 'readonly');
    const list = await reqToPromise<EpgProgram[]>(
      tx.objectStore(STORES.EPG).index('channelKey').getAll(IDBKeyRange.only(channelKey))
    );
    return list.sort((a, b) => a.startMs - b.startMs);
  },

  async getReminders(): Promise<EpgReminder[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.REMINDERS, 'readonly');
    const list = await reqToPromise<EpgReminder[]>(tx.objectStore(STORES.REMINDERS).getAll());
    return list.sort((a, b) => a.startMs - b.startMs);
  },

  async saveReminder(reminder: EpgReminder): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.REMINDERS, 'readwrite');
    tx.objectStore(STORES.REMINDERS).put(reminder);
    await txDone(tx);
  },

  async deleteReminder(reminderId: string): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.REMINDERS, 'readwrite');
    tx.objectStore(STORES.REMINDERS).delete(reminderId);
    await txDone(tx);
  },

  // Encrypted Backup Export & Restore
  async exportBackupPayload(): Promise<BackupPayload> {
    const [accounts, radioStations, favorites, settings] = await Promise.all([
      this.getAccounts(),
      this.getRadioStations(),
      this.getFavorites(),
      this.getSettings(),
    ]);

    return {
      version: 1,
      exportedAt: Date.now(),
      accounts,
      radioStations,
      favorites,
      settings,
    };
  },

  async restoreBackupPayload(payload: BackupPayload): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.ACCOUNTS, STORES.RADIO, STORES.FAVORITES, STORES.SETTINGS],
      'readwrite'
    );

    const accStore = tx.objectStore(STORES.ACCOUNTS);
    accStore.clear();
    for (const acc of payload.accounts || []) {
      accStore.put(acc);
    }

    if (Array.isArray(payload.radioStations) && payload.radioStations.length > 0) {
      const radioStore = tx.objectStore(STORES.RADIO);
      radioStore.clear();
      for (const st of payload.radioStations) {
        radioStore.put(st);
      }
    }

    if (Array.isArray(payload.favorites)) {
      const favStore = tx.objectStore(STORES.FAVORITES);
      favStore.clear();
      for (const fav of payload.favorites) {
        favStore.put(fav);
      }
    }

    if (payload.settings) {
      tx.objectStore(STORES.SETTINGS).put({
        ...DEFAULT_SETTINGS,
        ...payload.settings,
        id: 'singleton',
      });
    }

    await txDone(tx);
  },

  // Cache & Storage Management
  async clearMediaCache(): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.LIVE, STORES.MOVIES, STORES.SERIES, STORES.EPG, STORES.ACCOUNTS],
      'readwrite'
    );
    tx.objectStore(STORES.LIVE).clear();
    tx.objectStore(STORES.MOVIES).clear();
    tx.objectStore(STORES.SERIES).clear();
    tx.objectStore(STORES.EPG).clear();

    // Preserve accounts, radio stations, reminders, settings, and favorites intact
    const accStore = tx.objectStore(STORES.ACCOUNTS);
    const accounts = await reqToPromise<AccountRecord[]>(accStore.getAll());
    for (const acc of accounts) {
      accStore.put({
        ...acc,
        channelCount: 0,
        movieCount: 0,
        seriesCount: 0,
      });
    }
    await txDone(tx);
  },

  async fullResetDatabase(): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(
      [
        STORES.ACCOUNTS,
        STORES.LIVE,
        STORES.MOVIES,
        STORES.SERIES,
        STORES.FAVORITES,
        STORES.HISTORY,
        STORES.SETTINGS,
        STORES.RADIO,
        STORES.EPG,
        STORES.REMINDERS,
      ],
      'readwrite'
    );
    tx.objectStore(STORES.ACCOUNTS).clear();
    tx.objectStore(STORES.LIVE).clear();
    tx.objectStore(STORES.MOVIES).clear();
    tx.objectStore(STORES.SERIES).clear();
    tx.objectStore(STORES.FAVORITES).clear();
    tx.objectStore(STORES.HISTORY).clear();
    tx.objectStore(STORES.SETTINGS).clear();
    tx.objectStore(STORES.RADIO).clear();
    tx.objectStore(STORES.EPG).clear();
    tx.objectStore(STORES.REMINDERS).clear();
    await txDone(tx);
  },

  async getStorageStats(): Promise<{
    usageMb: number;
    quotaMb: number;
    liveCount: number;
    movieCount: number;
    seriesCount: number;
    historyCount: number;
    favoritesCount: number;
    epgCount: number;
  }> {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.LIVE, STORES.MOVIES, STORES.SERIES, STORES.HISTORY, STORES.FAVORITES, STORES.EPG],
      'readonly'
    );

    const [liveCount, movieCount, seriesCount, historyCount, favoritesCount, epgCount] =
      await Promise.all([
        reqToPromise(tx.objectStore(STORES.LIVE).count()),
        reqToPromise(tx.objectStore(STORES.MOVIES).count()),
        reqToPromise(tx.objectStore(STORES.SERIES).count()),
        reqToPromise(tx.objectStore(STORES.HISTORY).count()),
        reqToPromise(tx.objectStore(STORES.FAVORITES).count()),
        reqToPromise(tx.objectStore(STORES.EPG).count()),
      ]);

    let usageMb = 0;
    let quotaMb = 0;

    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        usageMb = (est.usage ?? 0) / (1024 * 1024);
        quotaMb = (est.quota ?? 0) / (1024 * 1024);
      } catch {
        usageMb = ((liveCount + movieCount + seriesCount + epgCount) * 450) / (1024 * 1024);
      }
    } else {
      usageMb = ((liveCount + movieCount + seriesCount + epgCount) * 450) / (1024 * 1024);
    }

    return {
      usageMb,
      quotaMb,
      liveCount,
      movieCount,
      seriesCount,
      historyCount,
      favoritesCount,
      epgCount,
    };
  },
};
