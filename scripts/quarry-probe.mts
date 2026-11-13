import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { writeFileSync } from 'fs';
const url = process.env.QUARRY_MCP_URL!, token = process.env.QUARRY_MCP_TOKEN!;
const c = new Client({ name: 'cai-probe', version: '0.1' });
await c.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
const mode = process.argv[2];
if (mode === 'tools') { const t = await c.listTools(); writeFileSync('/tmp/quarry_tools.json', JSON.stringify(t, null, 2)); console.log(t.tools.map(x => x.name)); }
else { const r = await c.callTool({ name: mode, arguments: JSON.parse(process.argv[3]) }); const out = process.argv[4]; if (out) writeFileSync(out, JSON.stringify(r, null, 2)); console.log(JSON.stringify(r, null, 1).slice(0, +(process.argv[5] ?? 4000))); }
await c.close();
