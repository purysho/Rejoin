import { parsePdf } from '../core/extract/pdf.js';
import { parsePptx } from '../core/extract/pptx.js';
import { parsePlainText, type ExtractUnitDraft } from '../core/extract/text.js';

export interface ExtractJobMessage {
  jobId: string;
  kind: 'TEXT' | 'PDF' | 'PPTX';
  bytes?: ArrayBuffer;
  text?: string;
}

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<ExtractJobMessage>) => void) | null;
  postMessage: (msg: unknown) => void;
};

let currentJobId: string | null = null;
const cancelled = { cancelled: false };

ctx.onmessage = (ev: MessageEvent<ExtractJobMessage>): void => {
  const msg = ev.data;
  if (msg.kind === 'PDF' || msg.kind === 'PPTX' || msg.kind === 'TEXT') {
    currentJobId = msg.jobId;
    cancelled.cancelled = false;
  }
  void run(msg);
};

async function run(msg: ExtractJobMessage): Promise<void> {
  const reply = (payload: Record<string, unknown>): void => {
    if (currentJobId !== msg.jobId) return; // stale job: ignore
    ctx.postMessage({ jobId: msg.jobId, ...payload });
  };
  try {
    if (msg.kind === 'TEXT') {
      const { units, errorCode } = parsePlainText(msg.text ?? '');
      reply({ type: 'result', ok: !errorCode, errorCode, units: units as ExtractUnitDraft[] });
      return;
    }
    const bytes = new Uint8Array(msg.bytes ?? new ArrayBuffer(0));
    if (msg.kind === 'PPTX') {
      const r = await parsePptx(bytes);
      reply({ type: 'result', ok: r.ok, errorCode: r.errorCode, units: r.units, warningCodes: r.warningCodes });
      return;
    }
    const r = await parsePdf(bytes, cancelled);
    reply({ type: 'result', ok: r.ok, errorCode: r.errorCode, units: r.units, warningCodes: r.warningCodes });
  } catch (e) {
    reply({ type: 'error', message: e instanceof Error ? e.message : 'parse failed' });
  }
}

export {};