import type {
  AccountRecord,
  AppSettings,
  FavoriteItem,
  LiveChannel,
  MediaType,
  RadioStation,
  SeriesItem,
  VodMovie,
  WatchHistoryItem,
} from '../types/iptv';

const DB_NAME = 'iptv_db';
const DB_VERSION = 2;

const STORES = {
  ACCOUNTS: 'accounts',
  LIVE: 'live_channels',
  MOVIES: 'vod_movies',
  SERIES: 'series',
  FAVORITES: 'favorites',
  HISTORY: 'watch_history',
  SETTINGS: 'settings',
  RADIO: 'radio_stations',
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

    store.put(account);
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

  async getLiveChannels(accountId: string): Promise<LiveChannel[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.LIVE, 'readonly');
    const index = tx.objectStore(STORES.LIVE).index('accountId');
    return reqToPromise<LiveChannel[]>(index.getAll(IDBKeyRange.only(accountId)));
  },

  async getMovies(accountId: string): Promise<VodMovie[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.MOVIES, 'readonly');
    const index = tx.objectStore(STORES.MOVIES).index('accountId');
    return reqToPromise<VodMovie[]>(index.getAll(IDBKeyRange.only(accountId)));
  },

  async updateMovieDetails(movie: VodMovie): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.MOVIES, 'readwrite');
    tx.objectStore(STORES.MOVIES).put(movie);
    await txDone(tx);
  },

  async getSeries(accountId: string): Promise<SeriesItem[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SERIES, 'readonly');
    const index = tx.objectStore(STORES.SERIES).index('accountId');
    return reqToPromise<SeriesItem[]>(index.getAll(IDBKeyRange.only(accountId)));
  },

  async updateSeriesDetails(seriesItem: SeriesItem): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.SERIES, 'readwrite');
    tx.objectStore(STORES.SERIES).put(seriesItem);
    await txDone(tx);
  },

  // Favorites
  async getFavorites(accountId: string): Promise<FavoriteItem[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.FAVORITES, 'readonly');
    const index = tx.objectStore(STORES.FAVORITES).index('accountId');
    return reqToPromise<FavoriteItem[]>(index.getAll(IDBKeyRange.only(accountId)));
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
  async getWatchHistory(accountId: string): Promise<WatchHistoryItem[]> {
    const db = await openDatabase();
    const tx = db.transaction(STORES.HISTORY, 'readonly');
    const index = tx.objectStore(STORES.HISTORY).index('accountId');
    const list = await reqToPromise<WatchHistoryItem[]>(index.getAll(IDBKeyRange.only(accountId)));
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

  // Cache & Storage Management
  async clearMediaCache(): Promise<void> {
    const db = await openDatabase();
    const tx = db.transaction([STORES.LIVE, STORES.MOVIES, STORES.SERIES, STORES.ACCOUNTS], 'readwrite');
    tx.objectStore(STORES.LIVE).clear();
    tx.objectStore(STORES.MOVIES).clear();
    tx.objectStore(STORES.SERIES).clear();

    // Reset cached counts on accounts while preserving accounts, radio stations, and favorites intact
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
  }> {
    const db = await openDatabase();
    const tx = db.transaction(
      [STORES.LIVE, STORES.MOVIES, STORES.SERIES, STORES.HISTORY, STORES.FAVORITES],
      'readonly'
    );

    const [liveCount, movieCount, seriesCount, historyCount, favoritesCount] = await Promise.all([
      reqToPromise(tx.objectStore(STORES.LIVE).count()),
      reqToPromise(tx.objectStore(STORES.MOVIES).count()),
      reqToPromise(tx.objectStore(STORES.SERIES).count()),
      reqToPromise(tx.objectStore(STORES.HISTORY).count()),
      reqToPromise(tx.objectStore(STORES.FAVORITES).count()),
    ]);

    let usageMb = 0;
    let quotaMb = 0;

    if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        usageMb = (est.usage ?? 0) / (1024 * 1024);
        quotaMb = (est.quota ?? 0) / (1024 * 1024);
      } catch {
        // Fallback estimate based on record count (~0.45KB avg per item)
        usageMb = ((liveCount + movieCount + seriesCount) * 450) / (1024 * 1024);
      }
    } else {
      usageMb = ((liveCount + movieCount + seriesCount) * 450) / (1024 * 1024);
    }

    return {
      usageMb,
      quotaMb,
      liveCount,
      movieCount,
      seriesCount,
      historyCount,
      favoritesCount,
    };
  },
};
