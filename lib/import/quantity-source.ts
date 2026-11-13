/**
 * Where a line item's quantity came from. Only `ifc`, `excel` and `manual` are written today;
 * `delivery_note` and `invoice` are reserved for as-built tracking (#14).
 * The calculation never reads this field. No imports here: the UI uses this module client-side.
 */
export const QUANTITY_SOURCES = ['ifc', 'excel', 'delivery_note', 'invoice', 'manual'] as const;
export type QuantitySource = (typeof QUANTITY_SOURCES)[number];

/** Sources written today. `delivery_note` and `invoice` are reserved for as-built tracking (#14). */
export const ACTIVE_QUANTITY_SOURCES = ['ifc', 'excel', 'manual'] as const satisfies readonly QuantitySource[];

export const QUANTITY_SOURCE_LABEL: Record<QuantitySource, string> = {
  ifc: 'IFC',
  excel: 'Excel',
  delivery_note: 'Delivery note',
  invoice: 'Invoice',
  manual: 'Manual',
};

export const QUANTITY_SOURCE_HELP: Record<QuantitySource, string> = {
  ifc: 'Quantity taken from the IFC model.',
  excel: 'Quantity taken from the uploaded bill of quantities (spreadsheet).',
  delivery_note: 'Quantity taken from a delivery note (as-built).',
  invoice: 'Quantity taken from an invoice (as-built).',
  manual: 'Quantity entered by hand.',
};

const IFC_FILE = /\.(ifc|ifczip|ifcxml)$/i;

/**
 * Where an imported line item's quantity was read from, judged by the file the quantities came from.
 * Used for new imports and mirrored by the backfill in lib/db/migrations/0003_quantity_source.sql.
 */
export function inferQuantitySource(quantityFile: { filename: string | null | undefined }): Extract<QuantitySource, 'ifc' | 'excel'> {
  return quantityFile.filename && IFC_FILE.test(quantityFile.filename.trim()) ? 'ifc' : 'excel';
}
