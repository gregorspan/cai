import { NextResponse } from 'next/server';
import { count, eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { projects, variants } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireProject, requireTeam } from '@/lib/auth/team';
import { EntitlementError, getEntitlements } from '@/lib/entitlements';
import { importVariant } from '@/lib/variants/import';
import { llmColumnMapper } from '@/lib/import/llmMapper';

export const maxDuration = 60;
const MAX_BYTES = 25 * 1024 * 1024;

export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const project = await requireProject(teamId, parseId((await params).id));
  const ent = await getEntitlements(teamId);
  const [{ n }] = await db
    .select({ n: count() })
    .from(variants)
    .innerJoin(projects, eq(projects.id, variants.projectId))
    .where(eq(projects.teamId, teamId));
  if (n >= ent.maxVariants) throw new EntitlementError(`The Free plan includes ${ent.maxVariants} variants. Upgrade to Studio for more.`);

  const form = await req.formData();
  const boq = form.get('boq');
  const ifc = form.get('ifc');
  const name = String(form.get('name') ?? '').trim();
  if (!(boq instanceof File) || boq.size === 0) throw new HttpError(400, 'Upload the bill of quantities (.xlsx)');
  if (!/\.xlsx?$/i.test(boq.name)) throw new HttpError(400, 'The bill of quantities must be an .xlsx file');
  if (boq.size > MAX_BYTES || (ifc instanceof File && ifc.size > MAX_BYTES)) throw new HttpError(413, 'Files must be under 25 MB');
  const ifcFile = ifc instanceof File && ifc.size > 0 ? ifc : null;
  if (ifcFile && !/\.ifc$/i.test(ifcFile.name)) throw new HttpError(400, 'The model must be an .ifc file');

  const res = await importVariant({
    projectId: project.id,
    name: name || boq.name.replace(/\.[^.]+$/, ''),
    boq: { name: boq.name, data: new Uint8Array(await boq.arrayBuffer()) },
    ifc: ifcFile ? { name: ifcFile.name, data: new Uint8Array(await ifcFile.arrayBuffer()) } : null,
    mapper: llmColumnMapper,
  });
  return NextResponse.json({ id: res.variant.id, lineItems: res.lineItems, ifcElements: res.ifcElements, ifcWarning: res.ifcWarning, skipped: res.skipped }, { status: 201 });
});
