import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { variantModels } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireTeam, requireVariant } from '@/lib/auth/team';
import { extractGeometry, type ModelMesh } from '@/lib/import/ifc';
import { attachModel } from '@/lib/variants/import';

export const maxDuration = 60;
const MAX_BYTES = 25 * 1024 * 1024;

/** Geometry is derived from immutable bytes, so cache it per variant + upload time. */
const cache = new Map<string, ModelMesh[]>();

/** GET: triangulated geometry of the variant's IFC model for the 3D viewer. */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const [model] = await db.select().from(variantModels).where(eq(variantModels.variantId, variant.id));
  if (!model) throw new HttpError(404, 'No 3D model stored for this variant.');
  const key = `${variant.id}:${model.createdAt.getTime()}`;
  let meshes = cache.get(key);
  if (!meshes) {
    meshes = await extractGeometry(new Uint8Array(model.data));
    if (cache.size > 50) cache.clear();
    cache.set(key, meshes);
  }
  return NextResponse.json({ filename: model.filename, meshes }, { headers: { 'cache-control': 'private, max-age=300' } });
});

/** POST multipart `ifc`: attach or replace the model of an existing variant. */
export const POST = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { variant } = await requireVariant(teamId, parseId((await params).id));
  const file = (await req.formData()).get('ifc');
  if (!(file instanceof File) || file.size === 0) throw new HttpError(400, 'Choose an .ifc file');
  if (!/\.ifc$/i.test(file.name)) throw new HttpError(400, 'The model must be an .ifc file');
  if (file.size > MAX_BYTES) throw new HttpError(413, 'Files must be under 25 MB');
  try {
    const res = await attachModel(variant.id, { name: file.name, data: new Uint8Array(await file.arrayBuffer()) });
    return NextResponse.json(res, { status: 201 });
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
});
