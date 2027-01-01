import type { ProjectSnapshot, StorageAdapter, StoreName } from './adapter.js';

const DB_NAME = 'rejoin-v1';
const DB_VERSION = 1;
const STORES: StoreName[] = [
  'projects', 'sources', 'sourceUnits', 'excerpts', 'teacherTexts', 'lessons',
  'objectives', 'edges', 'recipes', 'checks', 'packs', 'reviews', 'results',
  'rawBlobs', 'revisions', 'settings',
];
const SEP = '\u0000';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

function reqToPromise<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('request failed'));
  });
}

const keyOf = (projectId: string, id: string, revision?: number): string =>
  revision === undefined ? projectId + SEP + id : projectId + SEP + id + SEP + String(revision);

interface Row { key: string; value: unknown }

export class IndexedDbAdapter implements StorageAdapter {
  readonly mode = 'indexeddb' as const;
  private db: IDBDatabase | null = null;

  private async getDb(): Promise<IDBDatabase> {
    if (!this.db) this.db = await openDb();
    return this.db;
  }

  async init(): Promise<void> { await this.getDb(); }

  private async getRow(store: StoreName, key: string): Promise<unknown> {
    const db = await this.getDb();
    const tx = db.transaction(store, 'readonly');
    const row = await reqToPromise(tx.objectStore(store).get(key) as IDBRequest<Row | undefined>);
    return row?.value ?? null;
  }

  private async allRows(store: StoreName, projectId: string): Promise<unknown[]> {
    const db = await this.getDb();
    const tx = db.transaction(store, 'readonly');
    const rows = (await reqToPromise(tx.objectStore(store).getAll() as IDBRequest<Row[]>)) ?? [];
    const prefix = projectId + SEP;
    return rows.filter((r) => r.key.startsWith(prefix)).map((r) => r.value);
  }

  async getProject(id: string): Promise<ProjectSnapshot | null> {
    const project = await this.getRow('projects', keyOf(id, id));
    if (!project) return null;
    const [sources, sourceUnits, excerpts, teacherTexts, lessons, objectives, edges, recipes, checks] = await Promise.all([
      this.allRows('sources', id), this.allRows('sourceUnits', id), this.allRows('excerpts', id),
      this.allRows('teacherTexts', id), this.allRows('lessons', id), this.allRows('objectives', id),
      this.allRows('edges', id), this.allRows('recipes', id), this.allRows('checks', id),
    ]);
    return { project, sources, sourceUnits, excerpts, teacherTexts, lessons, objectives, edges, recipes, checks };
  }

  async listProjects() {
    const db = await this.getDb();
    const tx = db.transaction('projects', 'readonly');
    const rows = (await reqToPromise(tx.objectStore('projects').getAll() as IDBRequest<Row[]>)) ?? [];
    return rows.map((r) => r.value as { id: string; title: string; archived: boolean; revision: number })
      .map((p) => ({ id: p.id, title: p.title, archived: p.archived, revision: p.revision }));
  }

  /** Single readwrite transaction across every store: revision check inside tx, all-or-nothing write. */
  async putProject(snapshot: ProjectSnapshot, expectedRevision: number): Promise<'ok' | 'conflict'> {
    const db = await this.getDb();
    const project = snapshot.project as { id: string; revision: number };
    const collectionStores: Array<[StoreName, unknown[]]> = [
      ['sources', snapshot.sources], ['sourceUnits', snapshot.sourceUnits],
      ['excerpts', snapshot.excerpts], ['teacherTexts', snapshot.teacherTexts],
      ['lessons', snapshot.lessons], ['objectives', snapshot.objectives],
      ['edges', snapshot.edges], ['recipes', snapshot.recipes], ['checks', snapshot.checks],
    ];
    const writeStores = ['projects', ...collectionStores.map(([s]) => s)] as StoreName[];
    const tx = db.transaction(writeStores, 'readwrite');
    const current = await reqToPromise(tx.objectStore('projects').get(keyOf(project.id, project.id)) as IDBRequest<Row | undefined>);
    const currentRev = current ? (current.value as { revision: number }).revision : 0;
    if (currentRev !== expectedRevision) {
      tx.abort();
      return 'conflict';
    }
    const put = (store: StoreName, key: string, value: unknown): void => {
      tx.objectStore(store).put({ key, value } satisfies Row);
    };
    put('projects', keyOf(project.id, project.id), project);
    for (const [store, items] of collectionStores) {
      for (const item of items) {
        const rec = item as { id: string; revision?: number };
        put(store, keyOf(project.id, rec.id, rec.revision), item);
      }
    }
    await txDone(tx);
    return 'ok';
  }

  async deleteProject(id: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction(STORES, 'readwrite');
    const prefix = id + SEP;
    for (const store of STORES) {
      const storeObj = tx.objectStore(store);
      const rows = (await reqToPromise(storeObj.getAllKeys() as IDBRequest<IDBValidKey[]>)) ?? [];
      for (const k of rows) if (String(k).startsWith(prefix)) storeObj.delete(k);
    }
    await txDone(tx);
  }

  async getPack(id: string): Promise<string | null> {
    const v = await this.getRow('packs', keyOf('packs', id));
    return v === null ? null : String(v);
  }
  async putPack(id: string, json: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction('packs', 'readwrite');
    tx.objectStore('packs').put({ key: keyOf('packs', id), value: json } satisfies Row);
    await txDone(tx);
  }
  async deletePack(id: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction('packs', 'readwrite');
    tx.objectStore('packs').delete(keyOf('packs', id));
    await txDone(tx);
  }
  async getSetting(key: string): Promise<string | null> {
    const v = await this.getRow('settings', keyOf('settings', key));
    return v === null ? null : String(v);
  }
  async setSetting(key: string, value: string): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ key: keyOf('settings', key), value } satisfies Row);
    await txDone(tx);
  }
  async estimate() {
    const storage = globalThis.navigator?.storage;
    if (storage && typeof storage.estimate === 'function') {
      const e = await storage.estimate();
      return { usage: e.usage ?? undefined, quota: e.quota ?? undefined };
    }
    return {};
  }

  async putReview(projectId: string, reviewId: string, value: unknown): Promise<void> {
    const db = await this.getDb();
    const tx = db.transaction('reviews', 'readwrite');
    tx.objectStore('reviews').put({ key: keyOf(projectId, reviewId), value } satisfies Row);
    await txDone(tx);
  }

  async listReviews(projectId: string): Promise<unknown[]> {
    return this.allRows('reviews', projectId);
  }
}
