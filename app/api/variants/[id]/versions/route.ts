import { NextResponse } from 'next/server';
import { HttpError, handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { importVersion } from '@/lib/variants/import';
import { listVersions } from '@/lib/variants/calc';
import { llmColumnMapper } from '@/lib/import/llmMapper';

export const maxDuration = 60;
const MAX_BYTES = 25 * 1024 * 1024;

/** GET: the variant's model versions, newest first. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const versions = await listVersions(variant.id);
  return NextResponse.json({ versions });
});

/**
 * POST multipart `boq` (+ optional `ifc`, `note`): re-import the variant as a new version.
 * Older versions and their results are kept; the variant is matched again for the new version.
 */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const form = await req.formData();
  const boq = form.get('boq');
  const ifc = form.get('ifc');
  const note = String(form.get('note') ?? '').trim().slice(0, 500) || null;
  if (!(boq instanceof File) || boq.size === 0) throw new HttpError(400, 'Upload the bill of quantities (.xlsx)');
  if (!/\.xlsx?$/i.test(boq.name)) throw new HttpError(400, 'The bill of quantities must be an .xlsx file');
  if (boq.size > MAX_BYTES || (ifc instanceof File && ifc.size > MAX_BYTES)) throw new HttpError(413, 'Files must be under 25 MB');
  const ifcFile = ifc instanceof File && ifc.size > 0 ? ifc : null;
  if (ifcFile && !/\.ifc$/i.test(ifcFile.name)) throw new HttpError(400, 'The model must be an .ifc file');

  const res = await importVersion({
    variantId: variant.id,
    boq: { name: boq.name, data: new Uint8Array(await boq.arrayBuffer()) },
    ifc: ifcFile ? { name: ifcFile.name, data: new Uint8Array(await ifcFile.arrayBuffer()) } : null,
    note,
    mapper: llmColumnMapper,
  });
  return NextResponse.json(
    { versionId: res.version.id, versionNumber: res.version.versionNumber, lineItems: res.lineItems, ifcElements: res.ifcElements, ifcWarning: res.ifcWarning, skipped: res.skipped },
    { status: 201 }
  );
});
