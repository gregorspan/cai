/**
 * The CarbonArchitect MCP server: lets an MCP client (Claude, Cursor, …) read a team's projects,
 * variants, ledger and EPDs. It is a thin layer over the assistant toolbox (lib/assistant/tools.ts),
 * so the numbers, team scoping ("not found" for other teams) and plan limits are the same as in the
 * in-app "Ask" tab. Nothing here writes: `run_optimizer` only proposes swaps.
 *
 * No database import here: the data comes in through `McpDeps`, so tests can use fakes.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { createToolbox, type AssistantData, type ToolName } from '@/lib/assistant/tools';

export type McpAuth = {
  userId: number;
  teamId: number;
  /** plan limits, from getEntitlements */
  allStages: boolean;
  optimizer: boolean;
};

export type ProjectListItem = { id: number; name: string; buildingType: string | null; gfaM2: number | null; createdAt: Date; variants: number };
export type VariantListItem = { id: number; name: string; status: string; createdAt: Date };

export interface McpDeps {
  assistant: AssistantData;
  listProjects(teamId: number): Promise<ProjectListItem[]>;
  /** null when the project does not exist or belongs to another team */
  listVariants(teamId: number, projectId: number): Promise<{ project: { id: number; name: string }; variants: VariantListItem[] } | null>;
  /** absolute app URL for links, e.g. https://cai-black.vercel.app */
  baseUrl?: string;
}

export const SERVER_INFO = { name: 'carbonarchitect', version: '1.0.0' };

const INSTRUCTIONS = `CarbonArchitect AI: embodied-carbon (kg CO2e) results of building design variants, matched to EPDs.
Start with list_projects, then list_variants for a project; the other tools take a variant_id.
All numbers come from the app's calculation ledger. Stage A1-A3 is the product stage; D is reported separately and never added to totals.
Quote numbers as returned and cite the "ref" fields (e.g. line:42, epd:7). Nothing is ever saved through this server.`;

const id = z.number().int().positive();

function json(value: unknown): CallToolResult {
  const isError = typeof value === 'object' && value !== null && 'error' in value;
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], isError };
}

export function createCaiMcpServer(auth: McpAuth, deps: McpDeps): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });
  const base = deps.baseUrl?.replace(/\/$/, '') ?? '';
  const variantUrl = (projectId: number, variantId: number) => (base ? `${base}/projects/${projectId}/variants/${variantId}` : null);

  /** One toolbox call; `variantId` is the toolbox's "current variant" (used by run_optimizer). */
  const runTool = async (name: ToolName, args: Record<string, unknown>, variantId = 0) => {
    const tb = createToolbox({ teamId: auth.teamId, variantId, allStages: auth.allStages, optimizer: auth.optimizer }, deps.assistant);
    return json(await tb.execute({ name, args }));
  };

  const readOnly = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description: "The team's projects with their gross floor area and number of variants.",
      inputSchema: {},
      annotations: readOnly,
    },
    async () => {
      const rows = await deps.listProjects(auth.teamId);
      return json({
        plan: { all_stages: auth.allStages, optimizer: auth.optimizer },
        projects: rows.map((p) => ({ project_id: p.id, name: p.name, building_type: p.buildingType, gross_floor_area_m2: p.gfaM2, variants: p.variants, created_at: p.createdAt.toISOString() })),
      });
    }
  );

  server.registerTool(
    'list_variants',
    {
      title: 'List variants',
      description: 'The design variants of one project (e.g. concrete vs timber), with their status and a link to the app.',
      inputSchema: { project_id: id },
      annotations: readOnly,
    },
    async ({ project_id }) => {
      const r = await deps.listVariants(auth.teamId, project_id);
      if (!r) return json({ error: `Project ${project_id} not found.` });
      return json({
        project: { project_id: r.project.id, name: r.project.name },
        variants: r.variants.map((v) => ({ variant_id: v.id, name: v.name, status: v.status, created_at: v.createdAt.toISOString(), url: variantUrl(r.project.id, v.id) })),
      });
    }
  );

  server.registerTool(
    'get_variant_summary',
    {
      title: 'Variant summary',
      description: 'Totals (kg CO2e, per m2), coverage, top hotspots, breakdown by element type and material, and excluded lines of a variant.',
      inputSchema: { variant_id: id },
      annotations: readOnly,
    },
    async (args) => runTool('get_variant_summary', args)
  );

  server.registerTool(
    'get_line_items',
    {
      title: 'Line items',
      description: 'Line items of a variant with their kg CO2e, share of the total, EPD and status. Filter by text (material/description), element type (e.g. "IfcWall") or whether they are counted.',
      inputSchema: {
        variant_id: id,
        text: z.string().max(100).optional().describe('Case-insensitive words that must appear in the material, description or element type.'),
        element_type: z.string().max(100).optional(),
        included: z.boolean().optional().describe('true = only counted lines, false = only excluded lines.'),
        sort: z.enum(['a1a3_desc', 'row']).optional(),
        limit: z.number().int().min(1).max(50).optional().describe('1–50, default 20.'),
      },
      annotations: readOnly,
    },
    async (args) => runTool('get_line_items', args)
  );

  server.registerTool(
    'get_ledger_entry',
    {
      title: 'Ledger entry',
      description: "How one line item's carbon was calculated: quantity, unit conversion, EPD values per stage, layers, and the stored result rows (method and calculation version, date).",
      inputSchema: { line_item_id: id },
      annotations: readOnly,
    },
    async (args) => runTool('get_ledger_entry', args)
  );

  server.registerTool(
    'get_epd',
    {
      title: 'EPD',
      description: 'One EPD: product, manufacturer, declared unit, GWP per declared unit per stage, validity, scheme, standard and data-quality flags.',
      inputSchema: { epd_id: id },
      annotations: readOnly,
    },
    async (args) => runTool('get_epd', args)
  );

  server.registerTool(
    'compare_variants',
    {
      title: 'Compare variants',
      description: 'Compares two variants: totals, difference (b − a) in kg and %, and the materials and element types whose carbon differs most.',
      inputSchema: { variant_a: id, variant_b: id },
      annotations: readOnly,
    },
    async (args) => runTool('compare_variants', args)
  );

  server.registerTool(
    'run_optimizer',
    {
      title: 'Optimizer what-if',
      description: "Proposes lower-carbon EPD swaps for a variant's biggest sources to cut A1-A3 by target_pct. Nothing is saved; the user applies a proposal in the app. Studio plan only. Slow (up to a few minutes).",
      inputSchema: { variant_id: id, target_pct: z.number().min(1).max(90).describe('1–90') },
      annotations: { ...readOnly, openWorldHint: true },
    },
    async ({ variant_id, target_pct }) => runTool('run_optimizer', { target_pct }, variant_id)
  );

  return server;
}
