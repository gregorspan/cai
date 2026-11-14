import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import UploadMatchDemo from '@/components/stageshow/demos/upload-match';
import CompareDemo from '@/components/stageshow/demos/compare';
import OptimizeDemo from '@/components/stageshow/demos/optimize';
import ReceiptDemo from '@/components/stageshow/demos/receipt';
import McpDemo from '@/components/stageshow/demos/mcp';
import CertificationDemo from '@/components/stageshow/demos/certification';
import TaxonomyDemo from '@/components/stageshow/demos/taxonomy';
import NebDemo from '@/components/stageshow/demos/neb';
import LevelsDemo from '@/components/stageshow/demos/levels';

const FLOW = [
  { title: 'Upload your files', text: 'Drop the bill of quantities and the IFC model. Every material is matched to a verified EPD.', Demo: UploadMatchDemo },
  { title: 'Compare options', text: 'Concrete, brick or timber: see which design has the lowest embodied carbon.', Demo: CompareDemo },
  { title: 'Cut the carbon', text: 'Get lower-carbon material swaps for the biggest sources and save them as a new version.', Demo: OptimizeDemo },
  { title: 'Prove it', text: 'A signed receipt traces every kg to its source. Anyone can verify it, no account needed.', Demo: ReceiptDemo },
];

const BEYOND = [
  { id: 'certification', eyebrow: 'Certification readiness', title: 'Know where you stand', text: 'Pick the LEED level you are aiming for and see how many points you have and how many are still missing.', Demo: CertificationDemo },
  { id: 'taxonomy', eyebrow: 'EU Taxonomy', title: 'Pre-check Taxonomy alignment', text: 'Check the design against the activity 7.1 criteria for climate mitigation and do-no-significant-harm, and see what data is still missing.', Demo: TaxonomyDemo },
  { id: 'neb', eyebrow: 'New European Bauhaus', title: 'Beautiful, sustainable, together', text: 'Rate the design against the New European Bauhaus Compass and log the design decisions behind each rating, kept apart from the measured values.', Demo: NebDemo },
  { id: 'levels', eyebrow: 'Level(s)', title: 'Report on the Level(s) indicators', text: 'Life cycle carbon and the bill of materials come straight from your model. Add the rest and see what is still missing for each indicator.', Demo: LevelsDemo },
];

export default function HomePage() {
  return (
    <main className="bg-white">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:py-28">
        <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-gray-900 sm:text-6xl">
          Embodied carbon you can <span className="text-[#1baf7a]">prove</span>.
        </h1>
        <p className="mt-6 max-w-xl text-lg text-gray-600">
          Upload a bill of quantities and an IFC model. Get the CO₂ of every material, compare designs and share a receipt anyone can check.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg" className="rounded-full"><Link href="/projects">Open projects <ArrowRight className="ml-1 h-4 w-4" /></Link></Button>
          <Button asChild size="lg" variant="ghost" className="rounded-full"><Link href="/help">How it works</Link></Button>
        </div>

        <section className="mt-20 grid items-center gap-8 sm:mt-24 lg:grid-cols-[minmax(0,1fr)_720px] lg:gap-16" aria-label="MCP connector">
          <div>
            <p className="text-sm font-medium text-[#1baf7a]">MCP connector</p>
            <h2 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">Ask your AI assistant</h2>
            <p className="mt-3 max-w-sm text-gray-600">
              Connect Claude, Cursor or any MCP client with a personal token. It reads your projects, compares variants and answers with your numbers.
            </p>
          </div>
          <div className="min-w-0">
            <McpDemo />
          </div>
        </section>

        <section className="mt-24 space-y-24 sm:mt-32 sm:space-y-32" aria-label="How it works">
          {FLOW.map(({ title, text, Demo }, i) => (
            <div key={title} className={`grid items-center gap-8 lg:gap-16 ${i % 2 ? 'lg:grid-cols-[720px_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_720px]'}`}>
              <div className={i % 2 ? 'lg:order-2' : undefined}>
                <p className="text-sm font-medium text-[#1baf7a]">Step {i + 1}</p>
                <h2 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">{title}</h2>
                <p className="mt-3 max-w-sm text-gray-600">{text}</p>
              </div>
              <div className={i % 2 ? 'min-w-0 lg:order-1' : 'min-w-0'}>
                <Demo />
              </div>
            </div>
          ))}
        </section>

        <section className="mt-24 sm:mt-32" aria-label="Sustainability beyond carbon">
          <p className="text-sm font-medium text-[#1baf7a]">Beyond carbon</p>
          <h2 className="mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl">Sustainability beyond carbon</h2>
          <div className="mt-16 space-y-24 sm:space-y-32">
            {BEYOND.map(({ id, eyebrow, title, text, Demo }, i) => (
              <div key={id} id={`demo-${id}`} className={`grid items-center gap-8 lg:gap-16 ${i % 2 ? 'lg:grid-cols-[720px_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_720px]'}`}>
                <div className={i % 2 ? 'lg:order-2' : undefined}>
                  <p className="text-sm font-medium text-[#1baf7a]">{eyebrow}</p>
                  <h3 className="mt-2 text-3xl font-semibold tracking-tight text-gray-900">{title}</h3>
                  <p className="mt-3 max-w-sm text-gray-600">{text}</p>
                </div>
                <div className={i % 2 ? 'min-w-0 lg:order-1' : 'min-w-0'}>
                  <Demo />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
