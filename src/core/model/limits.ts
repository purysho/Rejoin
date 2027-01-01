export const SCHEMA_VERSION = 1;
export const POLICY_VERSION = 'rj-policy-1';
export const CONTENT_VERSION = 'demo-1';
export const APP_VERSION = '0.2.0';

export const LIMITS = {
  maxProjectsSoft: 20,
  maxLessonsPerProject: 100,
  maxObjectivesPerProject: 300,
  maxEdgesPerProject: 1000,
  maxFilesPerProject: 100,
  maxUnitsPerSource: 100,
  maxUnitsCharsAggregate: 1_000_000,
  maxTitleChars: 120,
  maxTitleDescChars: 1000,
  maxUnitChars: 24_000,
  maxExcerptChars: 8_000,
  maxRequiredStepsPerRecipe: 12,
  maxOptionalStepsPerObjective: 12,
  maxChecksPerObjective: 10,
  maxTargetsPerRequest: 50,
  maxCasesPerBatch: 100,
  maxBudgetMinutes: 90,
  minBudgetMinutes: 5,
  maxPackSteps: 500,
  maxPackBytes: 5 * 1024 * 1024,
  maxResultBytes: 256 * 1024,
  maxBackupBytes: 100 * 1024 * 1024,
  maxSourceBytesPdfPptx: 50 * 1024 * 1024,
  maxSourceBytesText: 2 * 1024 * 1024,
  maxJsonDepth: 32,
  maxPdfPages: 100,
  maxPptxSlides: 100,
  maxPlainTextRunes: 2_000_000,
} as const;

export const STEP_MINUTES_MIN = 1;
export const STEP_MINUTES_MAX = 30;
