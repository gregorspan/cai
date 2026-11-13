import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: {
    ppr: true,
    clientSegmentCache: true
  },
  // web-ifc loads its .wasm from node_modules at runtime (path set in lib/import/ifc.ts);
  // keep it out of the server bundle and ship the wasm with the server functions.
  serverExternalPackages: ['web-ifc'],
  outputFileTracingIncludes: {
    '/api/projects/[id]/variants': ['./node_modules/web-ifc/web-ifc-node.wasm']
  }
};

export default nextConfig;
