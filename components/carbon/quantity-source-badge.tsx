import { Badge } from '@/components/carbon/ui';
import { QUANTITY_SOURCE_HELP, QUANTITY_SOURCE_LABEL, type QuantitySource } from '@/lib/import/quantity-source';

/** Where a line item's quantity came from (IFC, Excel, …). Display only. */
export function QuantitySourceBadge({ source }: { source: QuantitySource }) {
  return (
    <Badge tone={source === 'ifc' ? 'blue' : 'gray'} title={QUANTITY_SOURCE_HELP[source] ?? source}>
      {QUANTITY_SOURCE_LABEL[source] ?? source}
    </Badge>
  );
}
