export interface OutboxEntry {
  id: string;
  deviceId: string;
  idempotencyKey: string;
  checksum: string;
  endpoint: string;
  method: string;
  payload: any;
  createdAt: number;
  status: 'queued' | 'synced' | 'failed';
}

const DB_NAME = 'ems_outbox';
const STORE = 'outbox';
const DEVICE_KEY = 'ems_device_id';

function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

class OfflineQueue {
  private db: IDBDatabase | null = null;
  private ready: Promise<void>;
  private listeners: Array<() => void> = [];

  constructor() {
    this.ready = this.init();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.replay());
    }
  }

  private init(): Promise<void> {
    return new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') {
        resolve();
        return;
      }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        this.db = req.result;
        resolve();
      };
      req.onerror = () => resolve();
    });
  }

  private async getAll(): Promise<OutboxEntry[]> {
    await this.ready;
    if (!this.db) {
      try {
        const raw = localStorage.getItem(STORE);
        return raw ? JSON.parse(raw) : [];
      } catch {
        return [];
      }
    }
    return new Promise((resolve) => {
      const tx = this.db!.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  }

  private async put(entry: OutboxEntry): Promise<void> {
    await this.ready;
    if (!this.db) {
      const all = await this.getAll();
      const idx = all.findIndex((e) => e.id === entry.id);
      if (idx >= 0) all[idx] = entry; else all.push(entry);
      localStorage.setItem(STORE, JSON.stringify(all));
      return;
    }
    return new Promise((resolve) => {
      const tx = this.db!.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async enqueue(endpoint: string, method: string, payload: any): Promise<OutboxEntry> {
    const deviceId = getDeviceId();
    const idempotencyKey = crypto.randomUUID();
    const checksum = await sha256Hex(JSON.stringify(payload));
    const entry: OutboxEntry = {
      id: crypto.randomUUID(),
      deviceId,
      idempotencyKey,
      checksum,
      endpoint,
      method,
      payload,
      createdAt: Date.now(),
      status: 'queued',
    };
    await this.put(entry);
    this.notify();
    if (navigator.onLine) this.replay();
    return entry;
  }

  async list(): Promise<OutboxEntry[]> {
    return this.getAll();
  }

  async pendingCount(): Promise<number> {
    const all = await this.getAll();
    return all.filter((e) => e.status === 'queued').length;
  }

  async replay(): Promise<void> {
    const all = await this.getAll();
    for (const entry of all) {
      if (entry.status !== 'queued') continue;
      try {
        const token = localStorage.getItem('auth_token');
        const baseApiUrl = ((import.meta as any).env?.VITE_API_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
        const res = await fetch(`${baseApiUrl}${entry.endpoint}`, {
          method: entry.method,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-Idempotency-Key': entry.idempotencyKey,
            'X-Device-Id': entry.deviceId,
            'X-Checksum': entry.checksum,
          },
          body: JSON.stringify(entry.payload),
        });
        if (res.ok) {
          entry.status = 'synced';
          await this.put(entry);
        }
      } catch {
        // keep queued
      }
    }
    this.notify();
  }

  onChange(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter((l) => l !== cb); };
  }

  private notify() {
    this.listeners.forEach((cb) => cb());
  }
}

export const offlineQueue = new OfflineQueue();