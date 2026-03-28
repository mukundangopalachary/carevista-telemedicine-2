const DATABASE_NAME = "carevista-pwa";
const DATABASE_VERSION = 2;
const STORE_NAMES = {
  preferences: "preferences",
  symptoms: "symptoms",
  consents: "consents",
} as const;

export type CareVistaStoreName = keyof typeof STORE_NAMES;

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;

      Object.values(STORE_NAMES).forEach((storeName) => {
        if (!database.objectStoreNames.contains(storeName)) {
          database.createObjectStore(storeName);
        }
      });
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error || new Error("IndexedDB could not be opened."));
  });
}

export async function getPreference<T>(key: string): Promise<T | null> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return null;
  }

  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAMES.preferences, "readonly");
    const store = transaction.objectStore(STORE_NAMES.preferences);
    const request = store.get(key);

    request.onsuccess = () => resolve((request.result as T | undefined) ?? null);
    request.onerror = () =>
      reject(request.error || new Error("IndexedDB read failed."));
    transaction.oncomplete = () => database.close();
  });
}

export async function setPreference<T>(key: string, value: T): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return;
  }

  const database = await openDatabase();

  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAMES.preferences, "readwrite");
    const store = transaction.objectStore(STORE_NAMES.preferences);
    const request = store.put(value, key);

    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error || new Error("IndexedDB write failed."));
    transaction.oncomplete = () => database.close();
  });
}

export async function setStoreRecord<T>(
  storeName: CareVistaStoreName,
  key: string,
  value: T
): Promise<void> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return;
  }

  const database = await openDatabase();

  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(STORE_NAMES[storeName], "readwrite");
    const store = transaction.objectStore(STORE_NAMES[storeName]);
    const request = store.put(value, key);

    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error || new Error("IndexedDB write failed."));
    transaction.oncomplete = () => database.close();
  });
}

export async function getStoreRecords<T>(
  storeName: CareVistaStoreName
): Promise<T[]> {
  if (typeof window === "undefined" || !("indexedDB" in window)) {
    return [];
  }

  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAMES[storeName], "readonly");
    const store = transaction.objectStore(STORE_NAMES[storeName]);
    const request = store.getAll();

    request.onsuccess = () => resolve((request.result as T[]) || []);
    request.onerror = () =>
      reject(request.error || new Error("IndexedDB read failed."));
    transaction.oncomplete = () => database.close();
  });
}
