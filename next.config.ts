import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Material prices and uncertainty ranges moved under Team & billing.
  async redirects() {
    return [
      { source: '/settings/prices', destination: '/dashboard/prices', permanent: true },
      { source: '/settings/uncertainty', destination: '/dashboard/uncertainty', permanent: true }
    ];
  },
  experimental: {
    ppr: true,
    clientSegmentCache: true
  },
  // web-ifc loads its .wasm from node_modules at runtime (path set in lib/import/ifc.ts);
  // keep it out of the server bundle and ship the wasm with the server functions.
  // @react-pdf/renderer (report PDF, #12) runs as a plain Node package on the server.
  serverExternalPackages: ['web-ifc', '@react-pdf/renderer'],
  outputFileTracingIncludes: {
    '/api/projects/[id]/variants': ['./node_modules/web-ifc/web-ifc-node.wasm'],
    // The report PDF embeds DejaVu Sans (read from node_modules at runtime) for č, ć, đ and CO₂.
    '/api/variants/[id]/report': ['./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf', './node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf']
  }
};

export default nextConfig;
