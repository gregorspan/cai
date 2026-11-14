'use client';

/**
 * 3D carbon heatmap (issue #9). Loaded only on the client (see model-viewer-lazy.tsx), so three.js
 * stays out of the page bundle. All numbers come from `lib/heatmap/*` (pure, tested); this file
 * only draws them.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box, Loader2, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusChip } from '@/components/carbon/ui';
import { BiogenicToggle } from '@/components/carbon/biogenic-toggle';
import { fmtKg, fmtNum } from '@/lib/format';
import { cn } from '@/lib/utils';
import { greyReason, heatValue, stagesOf, type HeatElement, type HeatMetric, type LedgerEntry, type StageSelection } from '@/lib/heatmap/attribution';
import { buildScale, UNMATCHED_COLOR } from '@/lib/heatmap/scale';
import { MUTED, SERIES } from './palette';
import { ElementPicker } from './element-picker';

type Mesh = { globalId: string; ifcType: string; color: [number, number, number, number]; positions: number[]; indices: number[] };
type Mode = 'carbon' | 'type' | 'model';
type Load = { phase: 'download'; bytes: number; total: number | null } | { phase: 'build'; built: number; total: number } | { phase: 'done' };

/** Meshes added to the scene per animation frame stay within this budget (ms), so the page stays responsive. */
const FRAME_BUDGET_MS = 12;
/** Above this many elements, outline edges are skipped (they double the draw calls). */
const MAX_EDGED_MESHES = 2000;

const TYPE_LABEL: Record<string, string> = {
  IFCWALL: 'Walls', IFCWALLSTANDARDCASE: 'Walls', IFCSLAB: 'Slabs', IFCFOOTING: 'Foundations', IFCWINDOW: 'Windows',
  IFCDOOR: 'Doors', IFCROOF: 'Roof', IFCCOLUMN: 'Columns', IFCBEAM: 'Beams', IFCSTAIR: 'Stairs',
};
const typeLabel = (t: string) => TYPE_LABEL[t.toUpperCase()] ?? t.replace(/^Ifc/i, '');
const TYPE_COLORS = [...SERIES, '#8e5cc7', '#3fb5c4', MUTED];
const STAGE_LABEL: Record<StageSelection, string> = { a1a3: 'A1–A3', ac: 'A–C' };
const unitOf = (metric: HeatMetric) => (metric === 'total' ? 'kg CO₂e' : 'kg CO₂e/m³');
const fmtVal = (v: number, metric: HeatMetric) => fmtKg(v, metric === 'perM3' || Math.abs(v) < 10 ? 1 : 0);
const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

export type ModelViewerProps = {
  variantId: number;
  elements: HeatElement[];
  allStages: boolean;
  includeBiogenic: boolean;
  /** counted lines with no element in the model (not shown in 3D) */
  notInModel: { lines: number; a1a3: number; ac: number };
};

/** Downloads the geometry with a byte counter (the answer can be tens of MB for large models). */
async function fetchMeshes(url: string, onProgress: (bytes: number, total: number | null) => void, signal: AbortSignal): Promise<Mesh[]> {
  const r = await fetch(url, { signal });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error ?? 'Could not load the model');
  }
  const total = Number(r.headers.get('content-length')) || null;
  if (!r.body) return (await r.json()).meshes;
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    bytes += value.length;
    onProgress(bytes, total);
  }
  const all = new Uint8Array(bytes);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.length;
  }
  return JSON.parse(new TextDecoder().decode(all)).meshes;
}

export function ModelViewer({ variantId, elements, allStages, includeBiogenic, notInModel }: ModelViewerProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const meshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const paintRef = useRef<(id: string, mesh: THREE.Mesh) => void>(() => {});
  const resetRef = useRef<() => void>(() => {});
  const [meshes, setMeshes] = useState<Mesh[] | null>(null);
  const [load, setLoad] = useState<Load>({ phase: 'download', bytes: 0, total: null });
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('carbon');
  const [stageSel, setStageSel] = useState<StageSelection>('a1a3');
  const [metric, setMetric] = useState<HeatMetric>('total');
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const sel: StageSelection = allStages ? stageSel : 'a1a3';
  const byId = useMemo(() => new Map(elements.map((e) => [e.globalId, e])), [elements]);
  const value = useMemo(() => new Map(elements.map((e) => [e.globalId, heatValue(e, sel, metric)])), [elements, sel, metric]);
  // The legend covers the elements that are in the geometry (or all elements until it is loaded).
  const scale = useMemo(() => {
    const ids = meshes ? meshes.map((m) => m.globalId) : elements.map((e) => e.globalId);
    return buildScale(ids.map((id) => value.get(id) ?? null));
  }, [meshes, elements, value]);
  const types = useMemo(() => [...new Set((meshes ?? []).map((m) => typeLabel(m.ifcType)))], [meshes]);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchMeshes(`/api/variants/${variantId}/model`, (bytes, total) => setLoad({ phase: 'download', bytes, total }), ctrl.signal)
      .then((m) => {
        setLoad({ phase: 'build', built: 0, total: m.length });
        setMeshes(m);
      })
      .catch((e: Error) => e.name !== 'AbortError' && setError(e.message));
    return () => ctrl.abort();
  }, [variantId]);

  // Build the scene once the geometry is downloaded: elements are added in time-sliced batches.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !meshes) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f7f7f5');
    const camera = new THREE.PerspectiveCamera(45, mount.clientWidth / mount.clientHeight, 0.1, 5000);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setError('Your browser cannot show 3D graphics (WebGL is turned off or not supported). The element list on the right and the IFC element list below still work.');
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', '3D model of the building, coloured by embodied carbon');
    renderer.domElement.setAttribute('role', 'img');

    scene.add(new THREE.HemisphereLight(0xffffff, 0xb0b0a8, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(20, 40, 25);
    scene.add(sun);

    // Bounds from the raw positions, so the camera is placed before any element is built.
    const box = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const m of meshes) for (let i = 0; i < m.positions.length; i += 3) box.expandByPoint(p.set(m.positions[i], m.positions[i + 1], m.positions[i + 2]));
    if (box.isEmpty()) box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const center = box.getCenter(new THREE.Vector3());
    const size = Math.max(1, box.getSize(new THREE.Vector3()).length());
    const grid = new THREE.GridHelper(Math.ceil(size * 1.5), 30, 0xd6d5cf, 0xe7e6e2);
    grid.position.set(center.x, box.min.y - 0.01, center.z);
    scene.add(grid);

    const group = new THREE.Group();
    scene.add(group);
    const map = new Map<string, THREE.Mesh>();
    meshesRef.current = map;
    const edged = meshes.length <= MAX_EDGED_MESHES;
    let next = 0;
    let buildFrame = 0;
    const buildBatch = () => {
      const start = performance.now();
      while (next < meshes.length && performance.now() - start < FRAME_BUDGET_MS) {
        const m = meshes[next++];
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
        g.setIndex(m.indices);
        g.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
        const mesh = new THREE.Mesh(g, mat);
        mesh.userData = { globalId: m.globalId, ifcType: m.ifcType, color: m.color };
        if (edged) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0x55544f, transparent: true, opacity: 0.35 })));
        group.add(mesh);
        map.set(m.globalId, mesh);
        paintRef.current(m.globalId, mesh);
      }
      setLoad(next < meshes.length ? { phase: 'build', built: next, total: meshes.length } : { phase: 'done' });
      if (next < meshes.length) buildFrame = requestAnimationFrame(buildBatch);
    };
    buildBatch();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    const reset = () => {
      camera.position.copy(center).add(new THREE.Vector3(size * 0.7, size * 0.55, size * 0.8));
      controls.target.copy(center);
      controls.update();
    };
    reset();
    resetRef.current = reset;

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const pick = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(group.children, false).find((h) => (h.object as THREE.Mesh).visible);
      return hit ? { id: hit.object.userData.globalId as string, x: e.clientX - r.left, y: e.clientY - r.top } : null;
    };
    let down = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => setHover(pick(e));
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return; // a drag, not a click
      setSelected(pick(e)?.id ?? null);
    };
    const onLeave = () => setHover(null);
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    const ro = new ResizeObserver(() => {
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
    });
    ro.observe(mount);

    let frame = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(buildFrame);
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      renderer.dispose();
      mount.removeChild(renderer.domElement);
      meshesRef.current = new Map();
    };
  }, [meshes]);

  // Recolour when the mode, toggles, hover or selection change (and for each newly built element).
  useEffect(() => {
    const paint = (id: string, mesh: THREE.Mesh) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const ifcType: string = mesh.userData.ifcType;
      let color: THREE.Color;
      let opacity = 1;
      if (mode === 'carbon') {
        const v = value.get(id) ?? null;
        color = new THREE.Color(scale.colorFor(v));
        if (/WINDOW|DOOR/i.test(ifcType) && v === null) opacity = 0.5;
      } else if (mode === 'type') {
        color = new THREE.Color(TYPE_COLORS[Math.max(0, types.indexOf(typeLabel(ifcType))) % TYPE_COLORS.length]);
      } else {
        const [r, g, b, a] = mesh.userData.color as number[];
        color = new THREE.Color(r, g, b);
        opacity = a;
      }
      mat.color.copy(color);
      mat.transparent = opacity < 1;
      mat.opacity = opacity;
      mat.emissive.set(id === selected ? 0x2a78d6 : id === hover?.id ? 0x555555 : 0x000000);
      mat.emissiveIntensity = id === selected ? 0.55 : 0.35;
      mat.needsUpdate = true;
    };
    paintRef.current = paint;
    for (const [id, mesh] of meshesRef.current) paint(id, mesh);
  }, [mode, hover?.id, selected, value, scale, types, meshes]);

  const selEl = selected ? byId.get(selected) : null;
  const hov = hover ? byId.get(hover.id) : null;
  const top = elements
    .map((e) => ({ e, v: value.get(e.globalId) ?? null }))
    .filter((x): x is { e: HeatElement; v: number } => x.v !== null)
    .sort((a, b) => b.v - a.v)
    .slice(0, 8);
  const notInModelKg = sel === 'a1a3' ? notInModel.a1a3 : notInModel.ac;

  return (
    <section className="grid gap-4 lg:grid-cols-[1fr_340px]">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-600">Colour by:</span>
          {([['carbon', 'Carbon'], ['type', 'Element type'], ['model', 'Original colours']] as const).map(([k, l]) => (
            <Pill key={k} on={mode === k} onClick={() => setMode(k)}>{l}</Pill>
          ))}
          <Button size="sm" variant="ghost" onClick={() => resetRef.current()} className="ml-auto"><RotateCcw className="mr-1 h-3.5 w-3.5" />Reset view</Button>
        </div>
        {mode === 'carbon' && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-white px-3 py-2 text-sm">
            <span className="inline-flex items-center gap-1">
              <Pill on={metric === 'total'} onClick={() => setMetric('total')}>Total</Pill>
              <Pill on={metric === 'perM3'} onClick={() => setMetric('perM3')} title="kg CO₂e per m³ of element volume (from the IFC base quantities)">Per m³</Pill>
            </span>
            <span className="inline-flex items-center gap-1">
              <Pill on={sel === 'a1a3'} onClick={() => setStageSel('a1a3')}>A1–A3</Pill>
              <Pill on={sel === 'ac'} onClick={() => setStageSel('ac')} disabled={!allStages} title={allStages ? 'All declared stages A1–C4; module D is never included' : 'A–C needs the Studio plan'}>
                A–C{!allStages && ' 🔒'}
              </Pill>
            </span>
            <BiogenicToggle on={includeBiogenic} />
          </div>
        )}
        <div className="relative h-[520px] overflow-hidden rounded-xl border bg-[#f7f7f5]">
          <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
          {!error && load.phase !== 'done' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#f7f7f5]/70 text-sm text-gray-600" role="status">
              <span className="inline-flex items-center"><Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {load.phase === 'download'
                  ? `Loading 3D model… ${(load.bytes / 1e6).toFixed(1)}${load.total ? ` of ${(load.total / 1e6).toFixed(1)}` : ''} MB`
                  : `Building elements… ${load.built} of ${load.total}`}
              </span>
              {load.phase === 'build' && (
                <span className="h-1.5 w-48 overflow-hidden rounded-full bg-gray-200"><span className="block h-full bg-gray-700" style={{ width: `${(load.built / Math.max(1, load.total)) * 100}%` }} /></span>
              )}
            </div>
          )}
          {error && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-red-700">{error}</div>}
          {hover && hov && (
            <div className="pointer-events-none absolute z-10 rounded-md border bg-white px-2 py-1 text-xs shadow" style={{ left: hover.x + 12, top: hover.y + 12 }}>
              <b>{hov.label}</b> · {value.get(hov.globalId) !== null && value.get(hov.globalId) !== undefined ? `${fmtVal(value.get(hov.globalId)!, metric)} ${unitOf(metric)}` : 'no carbon data'}
            </div>
          )}
          <p className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-gray-500">Drag to rotate · scroll to zoom · right-drag to pan · click an element to change its material</p>
        </div>
        {mode === 'carbon' && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600" aria-label="Legend">
            <span className="font-medium text-gray-700">{STAGE_LABEL[sel]}, {unitOf(metric)}{metric === 'total' ? ' per element' : ''}:</span>
            {scale.negative && (
              <LegendItem color={scale.negative.color} title={`${scale.negative.count} elements below zero (biogenic uptake)`}>
                below 0 ({fmtVal(scale.negative.min, metric)} … {fmtVal(scale.negative.max, metric)})
              </LegendItem>
            )}
            {scale.bins.map((b) => (
              <LegendItem key={b.color + b.min} color={b.color} title={`${b.count} elements`}>
                {b.min === b.max ? fmtVal(b.min, metric) : `${fmtVal(b.min, metric)}–${fmtVal(b.max, metric)}`}
              </LegendItem>
            ))}
            <LegendItem color={UNMATCHED_COLOR} title={`${scale.unmatched.count} elements`}>
              {metric === 'perM3' ? 'no data or no volume' : 'not matched / not counted'}
            </LegendItem>
          </div>
        )}
        {mode === 'carbon' && notInModel.lines > 0 && (
          <p className="text-xs text-gray-500">
            {notInModel.lines} counted lines ({fmtKg(notInModelKg)} kg CO₂e, {STAGE_LABEL[sel]}) have no element in the model and are not shown in 3D.
          </p>
        )}
        {mode === 'type' && (
          <div className="flex flex-wrap gap-3 text-xs text-gray-600">
            {types.map((t, i) => <LegendItem key={t} color={TYPE_COLORS[i % TYPE_COLORS.length]}>{t}</LegendItem>)}
          </div>
        )}
        {selEl && <ElementLedger el={selEl} sel={sel} metric={metric} includeBiogenic={includeBiogenic} onClose={() => setSelected(null)} />}
      </div>

      <aside className="space-y-4">
        {selected ? (
          <ElementPicker key={selected} variantId={variantId} globalId={selected} onClose={() => setSelected(null)} />
        ) : (
          <div className="rounded-xl border bg-white p-4 text-sm text-gray-600">
            <Box className="mb-2 h-5 w-5 text-[#2a78d6]" />
            Click any wall, slab, roof, window or door to change its material: take its build-up from another variant, or pick another EPD for one layer. Its ledger (lines, quantity × factor, EPD, kg CO₂e per stage) opens below the model. Darker red means more carbon; grey means no counted line.
          </div>
        )}
        {top.length > 0 && (
          <div className="rounded-xl border bg-white p-4">
            <h3 className="text-sm font-medium text-gray-900">Elements with the most carbon ({STAGE_LABEL[sel]}{metric === 'perM3' ? ', per m³' : ''})</h3>
            <ol className="mt-2 space-y-1 text-sm">
              {top.map(({ e, v }) => (
                <li key={e.globalId}>
                  <button onClick={() => setSelected(e.globalId)} className={cn('flex w-full justify-between gap-2 rounded px-1 text-left hover:bg-gray-50', selected === e.globalId && 'bg-blue-50')}>
                    <span className="truncate">{e.label}</span>
                    <span className="shrink-0 tabular-nums text-gray-600">{fmtVal(v, metric)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
    </section>
  );
}

function Pill({ on, onClick, children, disabled, title }: { on: boolean; onClick: () => void; children: React.ReactNode; disabled?: boolean; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      disabled={disabled}
      title={title}
      className={cn('rounded-full px-3 py-1 text-sm disabled:cursor-not-allowed disabled:opacity-50', on ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200')}
    >
      {children}
    </button>
  );
}

function LegendItem({ color, title, children }: { color: string; title?: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1" title={title}>
      <span className="h-2.5 w-2.5 rounded-sm border border-black/10" style={{ background: color }} />
      {children}
    </span>
  );
}

/** The element's ledger: per linked line, quantity × factor ← EPD and kg CO₂e per stage. */
function ElementLedger({ el, sel, metric, includeBiogenic, onClose }: { el: HeatElement; sel: StageSelection; metric: HeatMetric; includeBiogenic: boolean; onClose: () => void }) {
  const v = heatValue(el, sel, metric);
  const grey = greyReason(el, sel, metric);
  const stages = stagesOf(sel);
  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-medium text-gray-900">{el.label}</div>
          <div className="text-xs text-gray-500">
            {typeLabel(el.ifcType)} · <span className="font-mono">{el.globalId}</span>
            {el.volumeM3 ? <> · {fmtNum(el.volumeM3, 3)} m³</> : null}
          </div>
        </div>
        <button onClick={onClose} className="text-xs text-gray-500 hover:underline">Close</button>
      </div>
      <div className="mt-3 text-2xl font-semibold tabular-nums text-gray-900">
        {v !== null ? fmtVal(v, metric) : '–'} <span className="text-sm font-normal text-gray-500">{unitOf(metric)} ({STAGE_LABEL[sel]}{includeBiogenic ? '' : ', excl. biogenic'})</span>
      </div>
      {grey && <p className="text-xs text-gray-500">Grey: {grey}.</p>}
      <h3 className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-500">Ledger</h3>
      {el.entries.length === 0 && <p className="mt-1 text-sm text-gray-500">Not linked to a line of the bill of quantities.</p>}
      <ul className="mt-1 divide-y text-sm">
        {el.entries.map((x) => <LedgerRow key={x.lineItemId} x={x} stages={stages} />)}
      </ul>
    </div>
  );
}

function LedgerRow({ x, stages }: { x: LedgerEntry; stages: readonly string[] }) {
  const shown = x.stages.filter((s) => stages.includes(s.stage));
  const kg = shown.reduce((a, s) => a + s.kgCo2e, 0);
  return (
    <li className="space-y-1 py-2">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-medium">{x.materialText}</div>
          <div className="text-xs text-gray-500">row {x.rowIndex} · {x.description}</div>
        </div>
        <div className="text-right">
          <div className="tabular-nums">{x.included && shown.length ? fmtKg(kg, Math.abs(kg) < 10 ? 1 : 0) : '–'}</div>
          <StatusChip status={x.status} />
        </div>
      </div>
      <div className="font-mono text-[11px] leading-relaxed text-gray-600">
        {x.elementsOnLine > 1 && <div>{pct(x.share)} of the row (split over {x.elementsOnLine} elements by {x.basis})</div>}
        <div>
          {fmtNum(x.quantity, 3)} {x.unit}
          {x.factor !== null && x.epd && <> × {fmtNum(x.factor, 4)} = {fmtNum(x.quantity * x.factor, 3)} {x.epd.declaredUnit}</>}
        </div>
        {x.included && shown.map((s) => (
          <div key={s.stage}>
            {s.stage}: {s.gwpPerDeclaredUnit !== null && x.epd
              ? <>× {fmtNum(s.gwpPerDeclaredUnit, 4)} / {fmtNum(x.epd.declaredUnitAmount, 3)} {x.epd.declaredUnit} = </>
              : null}
            {fmtKg(s.kgCo2e, 2)} kg CO₂e
          </div>
        ))}
        {x.included && !shown.length && <div>no {stages.join(', ')} declared</div>}
      </div>
      {x.epd ? (
        <div className="text-xs text-gray-600">
          ← EPD{' '}
          {x.epd.sourceUrl ? <a href={x.epd.sourceUrl} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{x.epd.productName}</a> : x.epd.productName}
          {x.epd.manufacturer && <> · {x.epd.manufacturer}</>} · source {x.epd.source}{x.epd.documentCode && <> · {x.epd.documentCode}</>}
        </div>
      ) : x.layers ? (
        <ul className="text-xs text-gray-600">
          {x.layers.map((l) => <li key={l.index}>layer {l.index}: {l.material} ← {l.epd ?? 'no EPD'}</li>)}
        </ul>
      ) : null}
      {x.conversionNote && <div className="text-xs text-gray-500">{x.conversionNote}</div>}
      {!x.included && <div className="text-xs text-amber-700">Not counted: {x.exclusionReason ?? 'excluded'}</div>}
      {x.biogenicNote && <div className="text-xs text-gray-500">{x.biogenicNote}</div>}
    </li>
  );
}
