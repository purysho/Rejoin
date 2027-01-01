export interface AppErrorInfo {
  code: string;
  userMessage: string;
  detail?: string;
  recover: string;
}

export class AppError extends Error {
  readonly info: AppErrorInfo;
  constructor(code: string, userMessage: string, recover: string, detail?: string) {
    super(userMessage);
    this.info = detail === undefined ? { code, userMessage, recover } : { code, userMessage, recover, detail };
  }
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppErrorInfo };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err<T>(error: AppErrorInfo): Result<T> {
  return { ok: false, error };
}

export function toResult<T>(fn: () => T): Result<T> {
  try {
    return ok(fn());
  } catch (e) {
    if (e instanceof AppError) return err(e.info);
    return err({
      code: 'INTERNAL',
      userMessage: 'Something went wrong and the change was not saved.',
      recover: 'Try again. If it keeps happening, export a backup and reload.',
      detail: e instanceof Error ? e.message : String(e),
    });
  }
}
