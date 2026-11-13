import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { db, client } from '@/lib/db/drizzle';
import { variantModels, variants } from '@/lib/db/schema';
import { importVariant } from '@/lib/variants/import';
import { extractGeometry } from '@/lib/import/ifc';
const res = await importVariant({ projectId: 1, name: 'zz-temp-check', boq: { name: 'b.xlsx', data: new Uint8Array(readFileSync('data/hackathon/popis_Stavba_M_A_beton.xlsx')) }, ifc: { name: 'Stavba_M_A_beton.ifc', data: new Uint8Array(readFileSync('data/hackathon/Stavba_M_A_beton.ifc')) } });
try {
  const [m] = await db.select().from(variantModels).where(eq(variantModels.variantId, res.variant.id));
  console.log('stored', m?.filename, m?.data.length, 'bytes; meshes from DB:', (await extractGeometry(new Uint8Array(m.data))).length);
} finally {
  await db.delete(variants).where(eq(variants.id, res.variant.id));
  const left = await db.select().from(variantModels).where(eq(variantModels.variantId, res.variant.id));
  console.log('cleaned up, model rows left:', left.length);
  await client.end();
}
