/** ISO UTC seconds. Audit/display only — never influences planner selection (§4.1). */
export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}
