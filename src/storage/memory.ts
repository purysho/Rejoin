import type { ProjectSnapshot, StorageAdapter } from './adapter.js';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export class MemoryAdapter implements StorageAdapter {
  readonly mode = 'memory' as const;
  private projects = new Map<string, ProjectSnapshot>();
  private packs = new Map<string, string>();
  private settings = new Map<string, string>();
  private reviews = new Map<string, unknown>();

  async init(): Promise<void> { /* nothing */ }

  async getProject(id: string): Promise<ProjectSnapshot | null> {
    const p = this.projects.get(id);
    return p ? clone(p) : null;
  }

  async listProjects() {
    return [...this.projects.values()].map((s) => {
      const pr = s.project as { id: string; title: string; archived: boolean; revision: number };
      return { id: pr.id, title: pr.title, archived: pr.archived, revision: pr.revision };
    });
  }

  async putProject(snapshot: ProjectSnapshot, expectedRevision: number): Promise<'ok' | 'conflict'> {
    const incoming = snapshot.project as { id: string; revision: number };
    const existing = this.projects.get(incoming.id);
    const currentRev = existing ? (existing.project as { revision: number }).revision : 0;
    if (currentRev !== expectedRevision) return 'conflict';
    if (incoming.revision !== expectedRevision + 1 && !(currentRev === 0 && incoming.revision === 1)) return 'conflict';
    this.projects.set(incoming.id, clone(snapshot));
    return 'ok';
  }

  async deleteProject(id: string): Promise<void> { this.projects.delete(id); }
  async getPack(id: string): Promise<string | null> { return this.packs.get(id) ?? null; }
  async putPack(id: string, json: string): Promise<void> { this.packs.set(id, json); }
  async deletePack(id: string): Promise<void> { this.packs.delete(id); }
  async getSetting(key: string): Promise<string | null> { return this.settings.get(key) ?? null; }
  async setSetting(key: string, value: string): Promise<void> { this.settings.set(key, value); }
  async putReview(projectId: string, reviewId: string, value: unknown): Promise<void> {
    this.reviews.set(`${projectId}\u0000${reviewId}`, clone(value));
  }
  async listReviews(projectId: string): Promise<unknown[]> {
    const prefix = `${projectId}\u0000`;
    return [...this.reviews.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => clone(v));
  }
  async estimate() { return {}; }
}
