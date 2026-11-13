import { NextResponse } from 'next/server';
import { HttpError, handle, parseId, requireLineItem, requireTeam } from '@/lib/auth/team';
import { extractEpdFromPdf, saveExtractedEpd } from '@/lib/epd/pdf';

export const maxDuration = 300;
const MAX_BYTES = 20 * 1024 * 1024;

/** Extracts an EPD from a PDF. The result is stored unconfirmed and shown for the user to confirm. */
export const POST = handle(async (req: Request) => {
  const { teamId } = await requireTeam();
  const form = await req.formData();
  const file = form.get('file');
  await requireLineItem(teamId, parseId(String(form.get('lineItemId') ?? '')));
  if (!(file instanceof File) || file.size === 0) throw new HttpError(400, 'Upload an EPD PDF');
  if (file.size > MAX_BYTES) throw new HttpError(413, 'PDF must be under 20 MB');
  const data = new Uint8Array(await file.arrayBuffer());
  if (Buffer.from(data.slice(0, 5)).toString('latin1') !== '%PDF-') throw new HttpError(400, 'Not a PDF file');
  const extracted = await extractEpdFromPdf(data);
  const epdId = await saveExtractedEpd(extracted, data, file.name, teamId);
  return NextResponse.json({ epdId, extracted });
});
