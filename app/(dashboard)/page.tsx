import Link from 'next/link';
import { ArrowRight, FileSearch, GitCompare, Receipt, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

const FEATURES = [
  { icon: FileSearch, title: 'EPD forensics', text: 'Every material matched to a real EPD from Quarry or your PDF, with declared unit, stage values, source link, validity and a data-quality flag.' },
  { icon: GitCompare, title: 'Compare variants', text: 'Concrete vs brick vs timber, side by side by life-cycle stage, per m² of floor area.' },
  { icon: Sparkles, title: 'Optimizer', text: '“Cut 20 % CO₂e” proposes functionally equivalent material swaps, ranked by kg saved.' },
  { icon: Receipt, title: 'Carbon receipts', text: 'Every kg traces back to line item, IFC element, quantity, conversion, EPD and stage value. Anyone can verify it.' },
];

const STEPS = [
  'Upload your material list (Excel) and optionally the 3D model (IFC)',
  'The AI finds verified product data (EPD) for each material',
  'See total CO₂e, the biggest sources and compare design options',
  'Get suggestions for lower-carbon materials and a verifiable receipt',
];

export default function HomePage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-20">
      <h1 className="max-w-3xl text-4xl font-bold tracking-tight text-gray-900 sm:text-5xl">
        Embodied carbon you can <span className="text-[#1baf7a]">prove</span>.
      </h1>
      <p className="mt-5 max-w-2xl text-lg text-gray-600">
        Upload a bill of quantities and an IFC model. CarbonArchitect AI matches each material to a real EPD and calculates GWP per line,
        element and life-cycle stage. The arithmetic is deterministic and the result comes with a receipt that anyone can verify.
      </p>
      <p className="mt-3 max-w-2xl text-sm text-gray-500">
        New to this? <b className="font-medium text-gray-700">Embodied carbon</b> is the CO₂ released to make and transport a building&apos;s materials, before anyone
        moves in. This app tells you how much a design causes, which materials cause most of it, and what to change.{' '}
        <Link href="/help" className="text-blue-700 underline">How it works</Link>
      </p>
      <div className="mt-8 flex gap-3">
        <Button asChild size="lg" className="rounded-full"><Link href="/projects">Open projects <ArrowRight className="ml-1 h-4 w-4" /></Link></Button>
        <Button asChild size="lg" variant="outline" className="rounded-full"><Link href="/verify">Verify a receipt</Link></Button>
      </div>
      <ol className="mt-14 grid gap-3 sm:grid-cols-4">
        {STEPS.map((step, i) => (
          <li key={step} className="flex items-start gap-3 rounded-xl bg-gray-50 p-4 text-sm text-gray-700">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1baf7a] text-xs font-semibold text-white">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
      <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-xl border bg-white p-5">
            <f.icon className="h-5 w-5 text-[#2a78d6]" />
            <h2 className="mt-3 font-medium text-gray-900">{f.title}</h2>
            <p className="mt-1 text-sm text-gray-600">{f.text}</p>
          </div>
        ))}
      </div>
      <p className="mt-12 text-xs text-gray-500">The AI only searches for and matches data. All arithmetic and unit conversion is plain, unit-tested code, so the same input always gives the same number.</p>
    </main>
  );
}
