/**
 * Evidence upload validation (spec §11, §18). Pure. Files are checked by size, extension and
 * content signature (the browser-supplied MIME type is not trusted) and stored unchanged with
 * their SHA-256, so the original evidence is preserved. Document text is never executed or
 * followed as instructions; extracted values are stored as unverified.
 */
import { createHash } from 'node:crypto';

export const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;

const TYPES = [
  { ext: ['pdf'], mime: 'application/pdf', sig: (b: Buffer) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { ext: ['png'], mime: 'image/png', sig: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: ['jpg', 'jpeg'], mime: 'image/jpeg', sig: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: ['xlsx'], mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', sig: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  { ext: ['docx'], mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', sig: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) },
  { ext: ['csv', 'txt'], mime: 'text/plain', sig: (b: Buffer) => isUtf8Text(b) },
] as const;

export const ACCEPTED_EXTENSIONS = TYPES.flatMap((t) => t.ext.map((e) => `.${e}`));

function isUtf8Text(b: Buffer) {
  const s = b.subarray(0, 64 * 1024);
  if (s.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(s);
    return true;
  } catch {
    return false;
  }
}

/** Keeps a safe display name: no path, no control characters, at most 200 characters. */
export function safeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  const clean = [...base]
    .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || '<>:"|?*'.includes(ch) ? '_' : ch))
    .join('')
    .trim();
  return (clean || 'file').slice(0, 200);
}

export type ValidatedFile = { filename: string; mimeType: string; sizeBytes: number; sha256: string; bytes: Buffer };

export class EvidenceRejected extends Error {}

export function validateEvidenceFile(name: string, bytes: Buffer): ValidatedFile {
  if (!bytes.length) throw new EvidenceRejected('The file is empty.');
  if (bytes.length > MAX_EVIDENCE_BYTES) throw new EvidenceRejected(`The file is larger than ${MAX_EVIDENCE_BYTES / 1024 / 1024} MB.`);
  const filename = safeFilename(name);
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  const type = TYPES.find((t) => (t.ext as readonly string[]).includes(ext));
  if (!type) throw new EvidenceRejected(`Unsupported file type. Accepted: ${ACCEPTED_EXTENSIONS.join(', ')}.`);
  if (!type.sig(bytes)) throw new EvidenceRejected(`The file content does not match its .${ext} extension.`);
  return { filename, mimeType: type.mime, sizeBytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), bytes };
}
