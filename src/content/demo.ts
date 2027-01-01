import { sha256Hex } from '../core/model/hash.js';
import { nowIso } from '../core/model/time.js';
import type { ProjectSnapshot } from '../storage/adapter.js';
import type {
  ApprovedExcerpt, Check, Edge, Lesson, Objective, Project, Recipe, Source, SourceUnit, Step, TeacherText,
} from '../core/model/schemas.js';

const NOW = '2027-01-01T00:00:00Z';
const DEMO_TEXT_VERSION = 'demo-1';
void nowIso;

interface BlockSpec {
  key: string; // a | b | c
  objectiveTitle: string; pupilLabel: string;
  excerptText: string; sourceLabel: string;
  practicePrompt: string;
  readMinutes: number; practiceMinutes: number; checkMinutes: number;
  check: Omit<Check, 'id' | 'revision' | 'projectId' | 'objectiveId' | 'approvedRevision' | 'modifiedAt'>;
  optionalPrompt?: string;
}

interface DemoSpec {
  slug: string; title: string; description: string; subject: string;
  sourceLines: string[]; edges: Array<[string, string]>;
  blocks: BlockSpec[]; extraHuman?: boolean;
}

const SC = (prompt: string, opts: Array<[string, string]>, correctIndex: number, feedback: string, hint?: string): BlockSpec['check'] => ({
  prompt, type: 'SINGLE_CHOICE',
  options: opts.map(([id, label], i) => ({ id, label, ...(i === correctIndex && feedback ? { feedback } : {}) })),
  correctOptionId: opts[correctIndex]![0], feedback, ...(hint ? { hint } : {}), allowReveal: true,
});

export const DEMO_SPECS: DemoSpec[] = [
  {
    slug: 'maths-demo', subject: 'Maths',
    title: 'Multi-step equations (illustrative)',
    description: 'Illustrative content — educator review pending before real classroom use. Returning to multi-step equations: inverse operations, expand brackets, collect like terms, then solve.',
    sourceLines: [
      'Inverse operations: addition and subtraction undo one another. If x + 5 = 12, subtract 5 from both sides to leave x = 7.',
      'Expanding brackets uses the distributive property: 3(x + 2) = 3x + 6. Multiply every term inside the bracket.',
      'Collecting like terms combines terms with the same variable: 2x + 3x = 5x. Terms must match exactly to combine.',
      'Vocabulary: the term that does not contain a variable is called the constant.',
    ],
    edges: [['a', 'c'], ['c', 't'], ['b', 't']],
    blocks: [
      {
        key: 'a', objectiveTitle: 'Use inverse operations', pupilLabel: 'Undo addition and subtraction',
        excerptText: 'Addition and subtraction undo one another. If x + 5 = 12, subtract 5 from both sides to leave x = 7.',
        sourceLabel: 'Class notes: inverse operations', practicePrompt: 'Solve x + 6 = 11. Write the value of x.',
        readMinutes: 2, practiceMinutes: 1, checkMinutes: 1,
        check: { prompt: 'Solve x + 4 = 10. What is x?', type: 'EXACT_NUMERIC', expectedRational: { n: '6', d: '1' }, hint: 'Subtract 4 from both sides.', feedback: 'Subtract 4 from both sides: x = 10 - 4 = 6.', allowReveal: true },
      },
      {
        key: 'b', objectiveTitle: 'Expand brackets', pupilLabel: 'Multiply out brackets',
        excerptText: 'Expanding brackets uses the distributive property: 3(x + 2) = 3x + 6. Multiply every term inside the bracket.',
        sourceLabel: 'Class notes: expanding brackets', practicePrompt: 'Expand 2(y + 4).',
        readMinutes: 3, practiceMinutes: 2, checkMinutes: 1,
        check: SC('Expand 2(y + 4).', [['o1', '2y + 4'], ['o2', '2y + 8'], ['o3', 'y + 8']], 1, 'Multiply both terms by 2: 2y + 8.'),
      },
      {
        key: 'c', objectiveTitle: 'Collect like terms', pupilLabel: 'Combine like terms',
        excerptText: 'Collecting like terms combines terms with the same variable: 2x + 3x = 5x. Terms must match exactly to combine.',
        sourceLabel: 'Class notes: like terms', practicePrompt: 'Simplify 4a + a.',
        readMinutes: 3, practiceMinutes: 2, checkMinutes: 2,
        check: SC('Simplify 4a + a.', [['o1', '4a²'], ['o2', '5a'], ['o3', '5 + a']], 1, '4a + a means four a plus one a, which is 5a.'),
        optionalPrompt: 'Vocabulary: what is the constant in 3x + 7?',
      },
    ],
  },
  {
    slug: 'history-demo', subject: 'History',
    title: 'Interpreting a historical claim — fictional Harbourton (illustrative)',
    description: 'Illustrative content — educator review pending before real classroom use. Entirely fictional town of Harbourton; all sources invented for classroom practice.',
    sourceLines: [
      'Council diary (fictional), 12 May 1901, written by Town Clerk E. Marsh: the harbour master reported the ferry cancelled in high wind.',
      'Local newspaper (fictional), 14 May 1901: repeats the diary account that the ferry was cancelled in high wind.',
      'Letter (fictional), 20 May 1901, from ferry passenger R. Adeyemi: describes waiting two hours before the ferry sailed.',
      'A source that repeats an earlier source is not independent evidence; it is a digest of the original.',
    ],
    edges: [['a', 'c'], ['a', 't'], ['b', 't'], ['c', 't']],
    blocks: [
      {
        key: 'a', objectiveTitle: 'Identify provenance', pupilLabel: 'Who made the source?',
        excerptText: 'Council diary (fictional), 12 May 1901, written by Town Clerk E. Marsh: the harbour master reported the ferry cancelled in high wind.',
        sourceLabel: 'Fictional diary entry, 12 May 1901', practicePrompt: 'Who produced the diary source?',
        readMinutes: 2, practiceMinutes: 1, checkMinutes: 1,
        check: SC('Which information tells you who produced the source?', [['o1', 'The date it was written'], ['o2', 'The author'], ['o3', 'The place of publication']], 1, 'The author is the provenance. Provenance is not a truth guarantee.'),
      },
      {
        key: 'b', objectiveTitle: 'Order chronologically', pupilLabel: 'Put dates in order',
        excerptText: 'Local newspaper (fictional), 14 May 1901: repeats the diary account that the ferry was cancelled in high wind.',
        sourceLabel: 'Fictional dated entries', practicePrompt: 'Which came first, the newspaper or the diary?',
        readMinutes: 2, practiceMinutes: 2, checkMinutes: 1,
        check: {
          prompt: 'Put the fictional Harbourton sources in chronological order.', type: 'ORDER_SEQUENCE',
          items: [{ id: 'newspaper', label: 'Newspaper — 14 May 1901' }, { id: 'letter', label: 'Letter — 20 May 1901' }, { id: 'diary', label: 'Diary — 12 May 1901' }],
          expectedOrder: ['diary', 'newspaper', 'letter'], feedback: 'Diary 12 May, newspaper 14 May, letter 20 May.', allowReveal: true,
        },
      },
      {
        key: 'c', objectiveTitle: 'Corroborate sources', pupilLabel: 'Check if evidence is independent',
        excerptText: 'A source that repeats an earlier source is not independent evidence; it is a digest of the original.',
        sourceLabel: 'Fictional comparison note', practicePrompt: 'Does the newspaper independently confirm the diary?',
        readMinutes: 3, practiceMinutes: 1, checkMinutes: 1,
        check: SC('Which source merely repeats the original diary?', [['o1', 'The separately authored letter'], ['o2', 'The newspaper digest'], ['o3', 'The diary itself']], 1, 'The newspaper quotes the same diary, so it is not independent evidence.'),
      },
    ],
    extraHuman: true,
  },
  {
    slug: 'science-demo', subject: 'Science',
    title: 'Planning simple fair comparisons — digital simulation (illustrative)',
    description: 'Illustrative content — educator review pending before real classroom use. Fictional digital toy model only; no real experiment, chemicals or health procedures.',
    sourceLines: [
      'In a digital simulation, change the simulated light level and record the fictional growth score. The score is the measured outcome.',
      'For a fair test in the simulation, compare two model units varying light while keeping the toy water factor the same.',
      'Repeated readings on the same model instance are not the same as independent units; record which you used.',
      'Vocabulary: the factor you change is the independent variable; the factor you measure is the outcome.',
    ],
    edges: [['a', 'b'], ['b', 't'], ['c', 't']],
    blocks: [
      {
        key: 'a', objectiveTitle: 'Identify variables', pupilLabel: 'Change one thing, measure one thing',
        excerptText: 'In a digital simulation, change the simulated light level and record the fictional growth score. The score is the measured outcome.',
        sourceLabel: 'Simulation guide: variables', practicePrompt: 'What will you record after changing the light?',
        readMinutes: 2, practiceMinutes: 1, checkMinutes: 1,
        check: SC('In the simulation, what is the measured outcome?', [['o1', 'The light level you set'], ['o2', 'The fictional growth score'], ['o3', 'The toy water factor']], 1, 'You change light, then record the growth score.'),
      },
      {
        key: 'b', objectiveTitle: 'Plan a fair comparison', pupilLabel: 'Keep everything else the same',
        excerptText: 'For a fair test in the simulation, compare two model units varying light while keeping the toy water factor the same.',
        sourceLabel: 'Simulation guide: fair tests', practicePrompt: 'Two units differ only in light. What stays the same?',
        readMinutes: 3, practiceMinutes: 1, checkMinutes: 1,
        check: SC('Which design is fair?', [['o1', 'Two light levels, same water factor'], ['o2', 'Two light levels, different water'], ['o3', 'One unit measured twice']], 0, 'Only light changes; the water factor stays the same.'),
      },
      {
        key: 'c', objectiveTitle: 'Record readings well', pupilLabel: 'Readings vs independent units',
        excerptText: 'Repeated readings on the same model instance are not the same as independent units; record which you used.',
        sourceLabel: 'Simulation guide: recording', practicePrompt: 'You read the same unit three times. Are those independent units?',
        readMinutes: 3, practiceMinutes: 1, checkMinutes: 1,
        check: SC('Three readings from the same model instance are…', [['o1', 'Three independent units'], ['o2', 'Repeated readings, not independent units']], 1, 'Same instance means repeated readings, not independent units.'),
      },
    ],
  },
  {
    slug: 'english-demo', subject: 'English',
    title: 'Evidence-supported paragraph (illustrative)',
    description: 'Illustrative content — educator review pending before real classroom use. Work with a short original text: observation, evidence and explanation.',
    sourceLines: [
      'At the end of the path, Mia stopped. The gate stood open, although she remembered closing it that morning. She held the key tightly and listened.',
      'An observation is what the text explicitly reports. An inference is a provisional idea you draw from evidence.',
      'A supported paragraph can sequence: claim, evidence, explanation. Quote or closely reference the text as evidence.',
      'Vocabulary: evidence is the part of the text you point to; explanation says how it supports your claim.',
    ],
    edges: [['a', 'b'], ['b', 't'], ['c', 't']],
    blocks: [
      {
        key: 'a', objectiveTitle: 'Observation vs inference', pupilLabel: 'What is stated, what is inferred?',
        excerptText: 'At the end of the path, Mia stopped. The gate stood open, although she remembered closing it that morning. She held the key tightly and listened.',
        sourceLabel: 'Original story extract', practicePrompt: 'Is “the gate stood open” stated or inferred?',
        readMinutes: 2, practiceMinutes: 1, checkMinutes: 1,
        check: SC('Which sentence is explicitly reported?', [['o1', 'An intruder opened the gate'], ['o2', 'The gate stood open'], ['o3', 'Mia was frightened']], 1, '“The gate stood open” is explicitly reported; the rest are inferences.'),
      },
      {
        key: 'b', objectiveTitle: 'Choose evidence', pupilLabel: 'Pick evidence for a claim',
        excerptText: 'She held the key tightly and listened.',
        sourceLabel: 'Original story extract', practicePrompt: 'Which detail best supports “Mia is uncertain”?',
        readMinutes: 2, practiceMinutes: 1, checkMinutes: 1,
        check: SC('Which detail best supports the claim that Mia is uncertain?', [['o1', 'The path ended'], ['o2', 'She held the key tightly and listened'], ['o3', 'It was morning']], 1, 'Holding the key tightly and listening suggests uncertainty — provisionally.'),
      },
      {
        key: 'c', objectiveTitle: 'Sequence a paragraph', pupilLabel: 'Claim, evidence, explanation',
        excerptText: 'A supported paragraph can sequence: claim, evidence, explanation. Quote or closely reference the text as evidence.',
        sourceLabel: 'Writing guide', practicePrompt: 'What usually comes first in this sequence?',
        readMinutes: 3, practiceMinutes: 1, checkMinutes: 1,
        check: {
          prompt: 'Put the paragraph parts in order.', type: 'ORDER_SEQUENCE',
          items: [{ id: 'evidence', label: 'Evidence' }, { id: 'explanation', label: 'Explanation' }, { id: 'claim', label: 'Claim' }],
          expectedOrder: ['claim', 'evidence', 'explanation'], feedback: 'Claim, then evidence, then explanation.', allowReveal: true,
        },
      },
    ],
    extraHuman: true,
  },
];

async function buildDemo(spec: DemoSpec): Promise<ProjectSnapshot> {
  const pid = spec.slug;
  const fullText = spec.sourceLines.join('\n\n');
  const unitHash = await sha256Hex(new TextEncoder().encode(fullText));
  const rawHash = await sha256Hex(new TextEncoder().encode(fullText));
  const source: Source = {
    id: `${spec.slug}-src`, projectId: pid, version: 1, kind: 'TEXT',
    displayName: `${spec.subject} demo source (original)`, rawSha256: rawHash,
    byteLength: new TextEncoder().encode(fullText).length, parserId: 'demo-author', parserVersion: DEMO_TEXT_VERSION,
    parseStatus: 'SUCCESS', unitIds: [`${spec.slug}-unit1`], warningCodes: [], rawRetained: false,
    importedAt: NOW, revision: 1, modifiedAt: NOW,
  };
  const unit: SourceUnit = {
    id: `${spec.slug}-unit1`, sourceId: source.id, sourceVersion: 1, order: 0, label: 'Text 1', kind: 'TEXT_BLOCK',
    text: fullText, textSha256: unitHash, warnings: [], selectable: true,
  };
  const lessons: Lesson[] = [];
  const objectives: Objective[] = [];
  const excerpts: ApprovedExcerpt[] = [];
  const recipes: Recipe[] = [];
  const checks: Check[] = [];
  const teacherTexts: TeacherText[] = [{
    id: `${spec.slug}-tt1`, revision: 1, projectId: pid,
    text: 'Tip: read the excerpt once, then try the practice in your head before checking. If a check does not make sense, note it and ask your teacher — an unclear practice item is not your failure.',
    purpose: 'EXPLANATION', relatedExcerptIds: [], attribution: 'Teacher explanation (demo)', approvalLabel: 'Teacher tip',
    approved: true, approvedAt: NOW, modifiedAt: NOW,
  }];
  const allKeys = [...spec.blocks.map((b) => b.key), 't'];
  spec.blocks.forEach((b, i) => {
    const lessonId = `${spec.slug}-l${i + 1}`;
    const objId = `${spec.slug}-${b.key}`;
    lessons.push({ id: lessonId, revision: 1, projectId: pid, title: `${spec.subject} lesson ${i + 1}`, ordinal: i + 1, instructionState: 'TAUGHT', objectiveIds: [objId], modifiedAt: NOW });
    objectives.push({
      id: objId, revision: 1, projectId: pid, lessonId, title: b.objectiveTitle, pupilLabel: b.pupilLabel,
      importance: 'ESSENTIAL', order: 0, primaryRecipeId: `${spec.slug}-r-${b.key}`,
      approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW,
    });
    const start = fullText.toLowerCase().indexOf(b.excerptText.toLowerCase());
    if (start < 0) throw new Error(`demo ${spec.slug}/${b.key}: excerpt not found in source`);
    const excerptText = fullText.slice(start, start + b.excerptText.length);
    excerpts.push({
      id: `${spec.slug}-ex-${b.key}`, revision: 1, projectId: pid, sourceId: source.id, sourceVersion: 1,
      sourceRawSha256: rawHash, unitId: unit.id, unitTextSha256: unitHash, start, end: start + b.excerptText.length,
      excerptText, publicSourceLabel: b.sourceLabel, approved: true, reviewedWarningCodes: [],
      approvedAt: NOW, purpose: 'EXPLANATION', modifiedAt: NOW,
    });
    const checkId = `${spec.slug}-ck-${b.key}`;
    checks.push({ ...b.check, id: checkId, revision: 1, projectId: pid, objectiveId: objId, approvedRevision: 1, modifiedAt: NOW });
    const required: Step[] = [
      { id: `${spec.slug}-s-${b.key}-read`, kind: 'READ_SOURCE', title: `Read: ${b.pupilLabel}`, estimatedMinutes: b.readMinutes, excerptRefs: [`${spec.slug}-ex-${b.key}`], teacherTextRefs: [], approved: true },
      { id: `${spec.slug}-s-${b.key}-practice`, kind: 'PRACTICE', title: 'Practise', estimatedMinutes: b.practiceMinutes, excerptRefs: [], teacherTextRefs: [], promptText: b.practicePrompt, approved: true },
      { id: `${spec.slug}-s-${b.key}-check`, kind: 'CHECK', title: 'Check yourself', estimatedMinutes: b.checkMinutes, excerptRefs: [], teacherTextRefs: [], checkId, approved: true },
    ];
    const optional: Step[] = b.optionalPrompt
      ? [{ id: `${spec.slug}-s-${b.key}-opt`, kind: 'PRACTICE', title: 'Extra vocabulary', estimatedMinutes: 1, excerptRefs: [], teacherTextRefs: [`${spec.slug}-tt1`], promptText: b.optionalPrompt, approved: true }]
      : [];
    recipes.push({
      id: `${spec.slug}-r-${b.key}`, revision: 1, projectId: pid, objectiveId: objId,
      title: `Catch-up: ${b.pupilLabel}`, requiredSteps: required, optionalSteps: optional,
      reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [source.id], modifiedAt: NOW,
    });
  });
  // Upcoming target lesson (not taught) + optional human-only objective for history/english.
  const tLesson = `${spec.slug}-lt`;
  lessons.push({ id: tLesson, revision: 1, projectId: pid, title: `${spec.subject}: next lesson`, ordinal: spec.blocks.length + 1, instructionState: 'PLANNED', objectiveIds: [`${spec.slug}-t`], modifiedAt: NOW });
  objectives.push({
    id: `${spec.slug}-t`, revision: 1, projectId: pid, lessonId: tLesson, title: 'Next classroom activity',
    pupilLabel: 'Get ready for the next lesson', importance: 'ESSENTIAL', order: 0, primaryRecipeId: null,
    approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW,
  });
  if (spec.extraHuman) {
    const hId = `${spec.slug}-human`;
    (lessons[lessons.length - 1]!.objectiveIds as string[]).push(hId);
    objectives.push({
      id: hId, revision: 1, projectId: pid, lessonId: tLesson, title: 'Discuss interpretations with your teacher',
      pupilLabel: 'Discuss with your teacher', importance: 'OPTIONAL', order: 1, primaryRecipeId: `${spec.slug}-r-human`,
      approvedRevision: 1, approvedAt: NOW, modifiedAt: NOW,
    });
    recipes.push({
      id: `${spec.slug}-r-human`, revision: 1, projectId: pid, objectiveId: hId, title: 'Teacher discussion',
      requiredSteps: [{ id: `${spec.slug}-s-human-discuss`, kind: 'DISCUSS', title: 'Discuss possible interpretations', estimatedMinutes: 5, excerptRefs: [], teacherTextRefs: [], promptText: 'Discuss which interpretations the evidence supports.', requiresTeacher: true, approved: true }],
      optionalSteps: [], reviewedAt: NOW, approvedRevision: 1, sourceRevisionManifest: [], modifiedAt: NOW,
    });
    checks.push({
      id: `${spec.slug}-ck-human`, revision: 1, projectId: pid, objectiveId: hId, prompt: 'Discuss possible interpretations with your teacher.',
      type: 'HUMAN_CHECK', allowReveal: false, approvedRevision: 1, modifiedAt: NOW,
    });
  }
  void allKeys;
  const edges: Edge[] = spec.edges.map(([from, to], i) => ({
    id: `${spec.slug}-e${i + 1}`, revision: 1, projectId: pid,
    fromObjectiveId: `${spec.slug}-${from}`, toObjectiveId: `${spec.slug}-${to}`, kind: 'REQUIRED',
    reason: 'Recorded prerequisite for the next activity (demo).',
    approvedFromRevision: 1, approvedToRevision: 1, approvedEdgeRevision: 1, modifiedAt: NOW,
  }));
  const project: Project = {
    id: pid, title: spec.title, description: spec.description, locale: 'en-GB',
    createdAt: NOW, updatedAt: NOW, revision: 1,
    lessonIds: lessons.map((l) => l.id), sourceIds: [source.id],
    objectiveIds: objectives.map((o) => o.id), edgeIds: edges.map((e) => e.id),
    recipeIds: recipes.map((r) => r.id), archived: false,
  };
  return { project, sources: [source], sourceUnits: [unit], excerpts, teacherTexts, lessons, objectives, edges, recipes, checks };
}

export async function buildDemoSnapshots(): Promise<ProjectSnapshot[]> {
  const out: ProjectSnapshot[] = [];
  for (const spec of DEMO_SPECS) out.push(await buildDemo(spec));
  return out;
}

export async function buildDemoPackJson(): Promise<Record<string, string>> {
  const { computePlan }: typeof import('../core/recover/planner.js') = await import('../core/recover/planner.js');
  const { validateGraph }: typeof import('../core/map/validate.js') = await import('../core/map/validate.js');
  const { buildPack }: typeof import('../core/recover/pack.js') = await import('../core/recover/pack.js');
  const snaps = await buildDemoSnapshots();
  const result: Record<string, string> = {};
  for (const snap of snaps) {
    const project = snap.project as Project;
    const objectives = snap.objectives as Objective[];
    const lessons = snap.lessons as Lesson[];
    const recipes = snap.recipes as Recipe[];
    const target = objectives.find((o) => o.primaryRecipeId === null)!;
    const plan = await computePlan({
      id: 'demo-req', projectId: project.id, projectRevision: 1, mode: 'MAPPED',
      targetObjectiveIds: [target.id],
      missedLessonIds: lessons.filter((l) => l.instructionState === 'TAUGHT').map((l) => l.id),
      explicitNeedObjectiveIds: [], dispositions: [], targetNoPrereqConfirmedIds: [],
      budgetMinutes: 30, optionalPractice: false, locale: 'en-GB',
      contentHash: '0'.repeat(64), revision: 1, modifiedAt: NOW,
    }, {
      objectives: new Map(objectives.map((o) => [o.id, o])),
      lessons: new Map(lessons.map((l) => [l.id, l])),
      recipes: new Map(recipes.map((r) => [r.id, r])),
      graph: validateGraph(objectives, lessons, snap.edges as Edge[]),
      recipeContentHash: new Map(),
      approvedExcerptIds: new Set((snap.excerpts as ApprovedExcerpt[]).filter((e) => e.approved).map((e) => e.id)),
      approvedTeacherTextIds: new Set((snap.teacherTexts as TeacherText[]).filter((t) => t.approved).map((t) => t.id)),
    });
    const optById = new Map<string, Step>();
    for (const r of recipes) for (const s of r.optionalSteps) optById.set(s.id, s);
    const { pack } = await buildPack({
      plan, title: project.title, locale: 'en-GB',
      excerpts: new Map((snap.excerpts as ApprovedExcerpt[]).map((e) => [e.id, e])),
      teacherTexts: new Map((snap.teacherTexts as TeacherText[]).map((t) => [t.id, t])),
      checks: new Map((snap.checks as Check[]).map((c) => [c.id, c])),
      optionalStepsById: optById, includeToken: false, exportKind: 'PACK',
      packIdOverride: `${project.id}-pack`, createdAtOverride: NOW,
    });
    result[project.id] = JSON.stringify(pack);
  }
  return result;
}
