export type StoreName =
  | 'projects' | 'sources' | 'sourceUnits' | 'excerpts' | 'teacherTexts'
  | 'lessons' | 'objectives' | 'edges' | 'recipes' | 'checks'
  | 'packs' | 'reviews' | 'results' | 'rawBlobs' | 'revisions' | 'settings';

export interface ProjectSnapshot {
  project: unknown;
  sources: unknown[];
  sourceUnits: unknown[];
  excerpts: unknown[];
  teacherTexts: unknown[];
  lessons: unknown[];
  objectives: unknown[];
  edges: unknown[];
  recipes: unknown[];
  checks: unknown[];
}

export interface StorageAdapter {
  readonly mode: 'indexeddb' | 'memory';
  init(): Promise<void>;
  getProject(id: string): Promise<ProjectSnapshot | null>;
  listProjects(): Promise<Array<{ id: string; title: string; archived: boolean; revision: number }>>;
  /** Atomic: validates revision inside the write; on mismatch nothing is written. */
  putProject(snapshot: ProjectSnapshot, expectedRevision: number): Promise<'ok' | 'conflict'>;
  deleteProject(id: string): Promise<void>;
  getPack(id: string): Promise<string | null>;
  putPack(id: string, json: string): Promise<void>;
  deletePack(id: string): Promise<void>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  estimate(): Promise<{ usage?: number | undefined; quota?: number | undefined }>;
  /** Append-only teacher reviews (manual observations, scoped acceptances). Stored under `reviews`. */
  putReview?(projectId: string, reviewId: string, value: unknown): Promise<void>;
  listReviews?(projectId: string): Promise<unknown[]>;
}
