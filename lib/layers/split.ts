import { z } from 'zod';
import { callTool, type ToolSpec } from '@/lib/ai/llm';
import type { CanonicalUnit } from '@/lib/calc/units';
import { buildUpLayers, buildUpText, type LayerOutcome, type ProposedLayer } from './layers';

/**
 * Excel build-up rows ("AB 20 cm + EPS 15 cm + omet 2 cm"): the LLM proposes the layers through the
 * forced tool `split_layers` (material + the thickness exactly as written). Quantities are computed
 * by buildUpLayers() in plain code, which also rejects thicknesses that are not in the row. The
 * result is stored unconfirmed; the user confirms it before it is used.
 */

const splitLayersSchema = z.object({
  layers: z
    .array(z.object({ material_text: z.string().min(1).max(200), thickness_text: z.string().min(1).max(40) }))
    .max(20),
});

export const splitLayersTool: ToolSpec<{ layers: ProposedLayer[] }> = {
  name: 'split_layers',
  description:
    'Split a bill-of-quantities row that describes a build-up (several material layers with thicknesses) into its layers, in the order written. Return an empty list if the row is not a build-up.',
  inputSchema: {
    type: 'object',
    properties: {
      layers: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            material_text: {
              type: 'string',
              description: 'Material of the layer, abbreviations expanded where unambiguous (e.g. "AB" → "armirani beton", "EPS" → "toplotna izolacija EPS"). Keep the original language.',
            },
            thickness_text: { type: 'string', description: 'The layer thickness exactly as written in the row, with its unit (e.g. "20 cm", "150 mm"). Never convert or estimate.' },
          },
          required: ['material_text', 'thickness_text'],
          additionalProperties: false,
        },
      },
    },
    required: ['layers'],
    additionalProperties: false,
  },
  schema: splitLayersSchema,
};

const SYSTEM = `You read rows of a building's bill of quantities (mostly Slovenian, Croatian, German or English).
Some rows describe a build-up of several layers, e.g. "AB 20 cm + EPS 15 cm + omet 2 cm".
You only identify the layers and copy each layer's thickness exactly as written. You never compute quantities.`;

export type SplitLine = { materialText: string; description: string; quantity: number; unit: CanonicalUnit; thicknessM: number | null };

/** Asks the LLM for a split and computes layer quantities from it. `call` is injectable for tests. */
export async function proposeSplit(line: SplitLine, call: typeof callTool = callTool): Promise<LayerOutcome> {
  const text = buildUpText(line);
  const { layers } = await call({
    system: SYSTEM,
    tool: splitLayersTool,
    effort: 'low',
    maxTokens: 2000,
    content: `Row:\n${text}\nQuantity: ${line.quantity} ${line.unit}`,
  });
  if (!layers.length) return { ok: false, reason: 'the model did not find a build-up in this row' };
  return buildUpLayers(line, text, layers);
}
