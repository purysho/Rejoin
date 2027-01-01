import { describe, expect, it } from 'vitest';
import { buildDemoPackJson, buildDemoSnapshots, DEMO_SPECS } from '../../src/content/demo.js';
import { strictParseJson } from '../../src/core/model/canonical.js';
import { sha256OfCanonical } from '../../src/core/model/hash.js';
import { validateGraph } from '../../src/core/map/validate.js';
import { verifyPackHash, validatePackShape, type StudentPack } from '../../src/core/recover/pack.js';
import { buildResult, parseAndVerifyResult, classifyImport } from '../../src/core/reconnect/reconnect.js';
import { validateProject, validateSource, validateSourceUnit, validateApprovedExcerpt, validateLesson, validateObjective, validateEdge, validateRecipe, validateCheck, validateTeacherText } from '../../src/core/model/schemas.js';
import type { Objective } from '../../src/core/model/schemas.js';

const projectId = (snap: unknown): string => (snap as { project: { id: string } }).project.id;

describe('demo packages (§13)', () => {
  it('four demos: valid snapshots, clean graphs, 3 ready blocks + upcoming target each', async () => {
    const snaps = await buildDemoSnapshots();
    expect(snaps.map((s) => (s.project as { id: string }).id)).toEqual(
      DEMO_SPECS.map((d) => `${d.slug}`),
    );
    let readyTotal = 0;
    for (const snap of snaps) {
      const issues: string[] = [];
      const collect = (v: { ok: boolean; issues?: string[] } | unknown): void => {
        const r = v as { ok?: boolean; issues?: string[] };
        if (r && typeof r === 'object' && Array.isArray(r.issues)) issues.push(...r.issues);
      };
      collect(validateProject(snap.project));
      (snap.sources as unknown[]).forEach((x) => collect(validateSource(x)));
      (snap.sourceUnits as unknown[]).forEach((x) => collect(validateSourceUnit(x)));
      (snap.excerpts as unknown[]).forEach((x) => collect(validateApprovedExcerpt(x)));
      (snap.teacherTexts as unknown[]).forEach((x) => collect(validateTeacherText(x)));
      (snap.lessons as unknown[]).forEach((x) => collect(validateLesson(x)));
      (snap.objectives as unknown[]).forEach((x) => collect(validateObjective(x)));
      (snap.edges as unknown[]).forEach((x) => collect(validateEdge(x)));
      (snap.recipes as unknown[]).forEach((x) => collect(validateRecipe(x)));
      (snap.checks as unknown[]).forEach((x) => collect(validateCheck(x)));
      expect(issues, projectId(snap)).toEqual([]);
      const objectives = snap.objectives as Objective[];
      // Ready = primaryRecipeId with a recipe whose required steps are all approved/non-empty.
      const recipes = new Map((snap.recipes as Array<{ id: string; requiredSteps: unknown[] }>).map((r) => [r.id, r]));
      const ready = objectives.filter((o) => {
        if (!o.primaryRecipeId) return false;
        const r = recipes.get(o.primaryRecipeId);
        return !!r && r.requiredSteps.length > 0;
      });
      // History/english human DISCUSS objective is not counted as a ready block.
      const human = objectives.filter((o) => o.id.endsWith('-human'));
      const blockReady = ready.filter((o) => !human.some((h) => h.id === o.id));
      expect(blockReady.length, projectId(snap)).toBe(3);
      readyTotal += blockReady.length;
      const target = objectives.find((o) => o.primaryRecipeId === null);
      expect(target, `${projectId(snap)} upcoming target`).toBeTruthy();
      const graph = validateGraph(objectives, snap.lessons as never, snap.edges as never);
      expect(graph.issues, projectId(snap)).toEqual([]);
    }
    expect(readyTotal).toBe(12);
  });

  it('Mapped budget-30 packs verify and stay within allowlist limits', async () => {
    const packs = await buildDemoPackJson();
    expect(Object.keys(packs).sort()).toEqual(['english-demo', 'history-demo', 'maths-demo', 'science-demo']);
    for (const [slug, json] of Object.entries(packs)) {
      const pack = strictParseJson(json) as StudentPack;
      expect(pack.packId, slug).toBe(`${slug}-pack`);
      expect(await verifyPackHash(pack), slug).toBe(true);
      const { packHash, ...rest } = pack;
      expect(await sha256OfCanonical(rest), slug).toBe(packHash);
      expect(validatePackShape(pack), slug).toEqual([]);
      expect(pack.activities.length, slug).toBeGreaterThan(0);
      // Human DISCUSS-only block must never appear as a pack activity for history/english.
      if (slug === 'history-demo' || slug === 'english-demo') {
        expect(pack.activities.some((a) => a.id.includes('human')), slug).toBe(false);
        expect(pack.activities.some((a) => a.kind === 'DISCUSS'), slug).toBe(false);
      }
    }
  });

  it('result round-trip: built result verifies and imports against its demo pack', async () => {
    const packs = await buildDemoPackJson();
    const pack = strictParseJson(packs['maths-demo'] ?? '') as StudentPack;
    const first = pack.activities[0]!;
    const progress = [{
      activityId: first.id, visited: true, skipped: false, help: false,
    }];
    const result = await buildResult(pack, progress as never, '0.2.0', 'result_demo_1');
    const parsed = await parseAndVerifyResult(JSON.stringify(result));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(classifyImport(parsed.result, pack, [])).toMatchObject({ status: 'IMPORTED' });
      expect(classifyImport(parsed.result, pack, [parsed.result])).toMatchObject({ status: 'DUPLICATE' });
    }
  });
});
