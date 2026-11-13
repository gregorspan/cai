import Link from 'next/link';
import { GLOSSARY, STATUS_HELP } from '@/lib/glossary';
import { StatusChip } from '@/components/carbon/ui';

export const metadata = { title: 'How it works – CarbonArchitect AI' };

const STEPS = [
  {
    title: 'Create a project',
    text: 'A project is one building. Enter its gross floor area (GFA) if you know it, so results can also be shown per m².',
  },
  {
    title: 'Upload a variant',
    text: 'Upload the bill of quantities (Excel list of materials and amounts) and, optionally, the IFC model. Each design option (e.g. concrete vs timber) is its own variant.',
  },
  {
    title: 'The app finds an EPD for each material',
    text: 'The AI searches the Quarry database for the Environmental Product Declaration that best fits each material. Unsure matches are marked "needs review" and are not counted until you check them.',
  },
  {
    title: 'Read, compare, improve, prove',
    text: 'See the total carbon and the biggest sources, compare variants side by side, let the optimizer suggest lower-carbon materials, and generate a receipt anyone can verify.',
  },
];

const READING = [
  ['The headline number', 'Product stage A1–A3 in tonnes CO₂e: the carbon released to make the materials. It is the most reliable figure because every EPD declares it.'],
  ['Per m²', 'The same number divided by floor area. Use it to compare buildings of different sizes. Shown only when the project has a GFA.'],
  ['Coverage', 'For example "92 % (40/44)" means 40 of 44 material lines are in the total. The other 4 are listed with the reason; fix them on the Materials tab.'],
  ['Hotspots', 'The lines with the most carbon. Swapping one hotspot material usually saves more than many small changes.'],
  ['Hover any kg value', 'Numbers with a dotted underline show how they were calculated: quantity × conversion × EPD value, and which EPD and page it came from.'],
];

export default function HelpPage() {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-12 px-4 py-10">
      <div>
        <h1 className="text-3xl font-semibold text-gray-900">How it works</h1>
        <p className="mt-2 text-gray-600">
          CarbonArchitect AI calculates the <b>embodied carbon</b> of a building: the greenhouse gases released to produce, transport and dispose of its
          materials. You bring the list of materials; the app finds verified data for each one and does the maths.
        </p>
      </div>

      <section>
        <h2 className="text-xl font-medium text-gray-900">Four steps</h2>
        <ol className="mt-4 grid gap-4 sm:grid-cols-2">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-xl border bg-white p-5">
              <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1baf7a] text-sm font-semibold text-white">{i + 1}</div>
              <h3 className="mt-3 font-medium text-gray-900">{s.title}</h3>
              <p className="mt-1 text-sm text-gray-600">{s.text}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm text-gray-600">
          The AI only searches for and matches data. All arithmetic is plain, tested code, so the same input always gives the same number.
        </p>
      </section>

      <section>
        <h2 className="text-xl font-medium text-gray-900">How to read the results</h2>
        <dl className="mt-4 divide-y rounded-xl border bg-white">
          {READING.map(([t, d]) => (
            <div key={t} className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="font-medium text-gray-900">{t}</dt>
              <dd className="text-sm text-gray-600">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h2 className="text-xl font-medium text-gray-900">Match statuses</h2>
        <dl className="mt-4 divide-y rounded-xl border bg-white">
          {['auto', 'confirmed', 'needs_review', 'no_match', 'rejected'].map((s) => (
            <div key={s} className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr]">
              <dt><StatusChip status={s} /></dt>
              <dd className="text-sm text-gray-600">{STATUS_HELP[s]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section id="glossary">
        <h2 className="text-xl font-medium text-gray-900">Glossary</h2>
        <dl className="mt-4 divide-y rounded-xl border bg-white">
          {Object.entries(GLOSSARY).map(([k, g]) => (
            <div key={k} className="grid gap-1 px-5 py-3 sm:grid-cols-[180px_1fr]">
              <dt className="font-medium text-gray-900">{g.term}</dt>
              <dd className="text-sm text-gray-600">{g.short}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="flex gap-4 text-sm">
        <Link href="/projects" className="rounded-full bg-gray-900 px-4 py-2 font-medium text-white hover:bg-gray-700">Go to projects</Link>
        <Link href="/verify" className="rounded-full border px-4 py-2 font-medium text-gray-800 hover:bg-gray-50">Verify a receipt</Link>
      </div>
    </main>
  );
}
