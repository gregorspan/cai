import { VariantWorkspace } from './variant-workspace';

export const dynamic = 'force-dynamic';

export default async function VariantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; vid: string }>;
  searchParams: Promise<{ tab?: string; v?: string }>;
}) {
  const { id, vid } = await params;
  const sp = await searchParams;
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-8">
      <VariantWorkspace
        projectId={Number(id)}
        variantId={Number(vid)}
        tab={sp.tab}
        versionNumber={sp.v ? Number(sp.v) : null}
        base={`/projects/${id}/variants/${vid}?`}
      />
    </main>
  );
}
