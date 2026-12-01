"use client";

const databaseName = "social-inbox-cache";
const storeName = "entries";
const cacheLifetime = 24 * 60 * 60 * 1000;

type CacheEntry<T> = {
  key: string;
  userId: string;
  namespace: string;
  data: T;
  savedAt: number;
  expiresAt: number;
};

function openCache() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const request = window.indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(storeName, { keyPath: "key" });
    };
    request.onsuccess = () => {
      const database = request.result;
      const lastCleanup = Number(window.localStorage.getItem("social-inbox-cache-cleaned-at") ?? 0);
      if (Date.now() - lastCleanup < cacheLifetime) {
        resolve(database);
        return;
      }
      const transaction = database.transaction(storeName, "readwrite");
      const cursorRequest = transaction.objectStore(storeName).openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) return;
        const entry = cursor.value as CacheEntry<unknown>;
        if (entry.expiresAt <= Date.now()) cursor.delete();
        cursor.continue();
      };
      transaction.oncomplete = () => {
        window.localStorage.setItem("social-inbox-cache-cleaned-at", String(Date.now()));
        resolve(database);
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error ?? new Error("Could not clean expired local cache."));
      };
    };
    request.onerror = () => reject(request.error ?? new Error("Could not open local cache."));
  });
}

export async function readClientCache<T>(userId: string, namespace: string) {
  const database = await openCache();
  return new Promise<{ data: T; savedAt: number } | null>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const key = `${userId}:${namespace}`;
    const request = store.get(key);
    request.onsuccess = () => {
      const entry = request.result as CacheEntry<T> | undefined;
      if (!entry || entry.expiresAt <= Date.now()) {
        if (entry) store.delete(key);
        resolve(null);
      } else {
        resolve({ data: entry.data, savedAt: entry.savedAt });
      }
    };
    request.onerror = () => reject(request.error ?? new Error("Could not read local cache."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not read local cache."));
  });
}

export async function writeClientCache<T>(userId: string, namespace: string, data: T) {
  const database = await openCache();
  return new Promise<void>((resolve, reject) => {
    const now = Date.now();
    const transaction = database.transaction(storeName, "readwrite");
    const request = transaction.objectStore(storeName).put({
      key: `${userId}:${namespace}`,
      userId,
      namespace,
      data,
      savedAt: now,
      expiresAt: now + cacheLifetime,
    } satisfies CacheEntry<T>);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error("Could not save local cache."));
    transaction.oncomplete = () => database.close();
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not save local cache."));
  });
}

export async function clearClientCache(userId: string) {
  const database = await openCache();
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, "readwrite");
    const store = transaction.objectStore(storeName);
    const request = store.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const entry = cursor.value as CacheEntry<unknown>;
      if (entry.userId === userId) cursor.delete();
      cursor.continue();
    };
    transaction.oncomplete = () => {
      database.close();
      resolve();
    };
    transaction.onerror = () => reject(transaction.error ?? new Error("Could not clear local cache."));
  });
}
