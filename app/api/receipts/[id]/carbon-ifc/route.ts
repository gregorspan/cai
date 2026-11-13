import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/drizzle';
import { variantModels } from '@/lib/db/schema';
import { HttpError, handle, parseId, requireReceipt, requireTeam } from '@/lib/auth/team';
import { parseIfc } from '@/lib/import/ifc';
import { writeCarbonPassport } from '@/lib/passport/ifc-passport';
import { passportFilename, passportFromReceipt } from '@/lib/passport/passport';
import { receiptPayloadSchema } from '@/lib/receipt/receipt';

export const maxDuration = 60;

/**
 * Carbon passport (#10): the variant's stored IFC model with `Pset_CarbonArchitect` on every
 * element of this receipt. Values come from the stored receipt payload, so they match the receipt
 * (and its sha256) exactly. Team-only: the IFC model is the team's data, unlike the receipt JSON.
 */
export const GET = handle(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const { teamId } = await requireTeam();
  const { receipt, variant } = await requireReceipt(teamId, parseId((await params).id));
  const [model] = await db.select().from(variantModels).where(eq(variantModels.variantId, variant.id));
  if (!model) throw new HttpError(404, 'No IFC model stored for this variant. Attach one on the 3D tab first.');
  const payload = receiptPayloadSchema.parse(receipt.payload);
  const ifc = new Uint8Array(model.data);
  const sizes = new Map((await parseIfc(ifc)).elements.map((e) => [e.globalId, { volumeM3: e.volumeM3, areaM2: e.areaM2 }]));
  const passport = passportFromReceipt(payload, receipt.sha256, sizes);
  const { data, written, missing } = await writeCarbonPassport(ifc, passport);
  if (written === 0) throw new HttpError(409, 'None of the receipt’s elements are in the stored IFC model.');
  return new NextResponse(Buffer.from(data), {
    headers: {
      'content-type': 'application/x-step',
      'content-disposition': `attachment; filename="${passportFilename(variant.name)}"`,
      'x-passport-elements': String(written),
      'x-passport-missing': String(missing.length),
    },
  });
});
