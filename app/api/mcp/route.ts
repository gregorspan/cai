import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticateToken, dbMcpDeps } from '@/lib/mcp/data';
import { createCaiMcpServer } from '@/lib/mcp/server';
import { bearerToken } from '@/lib/mcp/tokens';

// run_optimizer searches Quarry and can take minutes, like /optimize.
export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const unauthorized = () =>
  Response.json(
    { jsonrpc: '2.0', error: { code: -32001, message: 'Missing or invalid API token. Create one under Settings → MCP access.' }, id: null },
    { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="carbonarchitect"' } }
  );

/**
 * MCP endpoint (Streamable HTTP, stateless): every request builds a fresh server for the token's
 * user and team, answers it as JSON and is done. Auth: `Authorization: Bearer cai_…`.
 */
async function handler(req: Request): Promise<Response> {
  const token = bearerToken(req.headers.get('authorization'));
  const auth = token ? await authenticateToken(token) : null;
  if (!auth) return unauthorized();

  const server = createCaiMcpServer(auth, dbMcpDeps);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    await server.close();
  }
}

export { handler as GET, handler as POST, handler as DELETE };
