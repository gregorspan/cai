'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box, Loader2, RotateCcw, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StatusChip } from '@/components/carbon/ui';
import { fmtKg } from '@/lib/format';
import { cn } from '@/lib/utils';
import { MUTED, SERIES } from './palette';

export type ViewerLayer = { lineItemId: number; material: string; kg: number | null; included: boolean; status: string | null; reason: string | null };
export type ViewerElement = { globalId: string; ifcType: string; label: string; kg: number | null; layers: ViewerLayer[] };

type Mesh = { globalId: string; ifcType: string; color: [number, number, number, number]; positions: number[]; indices: number[] };
type Mode = 'carbon' | 'type' | 'model';

// Sequential ramp for carbon: light (little) → dark red (most).
const RAMP = ['#fdecc8', '#f6b35c', '#eb6834', '#b8401b', '#7a2410'].map((c) => new THREE.Color(c));
const NO_DATA = new THREE.Color('#d9d8d3');

function rampColor(t: number) {
  const x = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  return RAMP[i].clone().lerp(RAMP[i + 1], x - i);
}

const TYPE_LABEL: Record<string, string> = {
  IFCWALL: 'Walls', IFCWALLSTANDARDCASE: 'Walls', IFCSLAB: 'Slabs', IFCFOOTING: 'Foundations', IFCWINDOW: 'Windows',
  IFCDOOR: 'Doors', IFCROOF: 'Roof', IFCCOLUMN: 'Columns', IFCBEAM: 'Beams', IFCSTAIR: 'Stairs',
};
const typeLabel = (t: string) => TYPE_LABEL[t.toUpperCase()] ?? t.replace(/^Ifc/i, '');
const TYPE_COLORS = [...SERIES, '#8e5cc7', '#3fb5c4', MUTED];

export function ModelViewer({ variantId, elements, hasModel }: { variantId: number; elements: ViewerElement[]; hasModel: boolean }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const meshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const resetRef = useRef<() => void>(() => {});
  const [meshes, setMeshes] = useState<Mesh[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('carbon');
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const byId = useMemo(() => new Map(elements.map((e) => [e.globalId, e])), [elements]);
  const maxKg = useMemo(() => Math.max(0, ...elements.map((e) => e.kg ?? 0)), [elements]);
  const types = useMemo(() => [...new Set((meshes ?? []).map((m) => typeLabel(m.ifcType)))], [meshes]);

  useEffect(() => {
    if (!hasModel) return;
    let cancelled = false;
    fetch(`/api/variants/${variantId}/model`)
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error ?? 'Could not load the model');
        if (!cancelled) setMeshes(body.meshes);
      })
      .catch((e) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [variantId, hasModel]);

  // Build the scene once the geometry is loaded.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || !meshes) return;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#f7f7f5');
    const camera = new THREE.PerspectiveCamera(45, mount.clientWidth / mount.clientHeight, 0.1, 2000);
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setError('Your browser cannot show 3D graphics (WebGL is turned off or not supported). The element list on the right and the IFC elements tab still work.');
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

    const group = new THREE.Group();
    const map = new Map<string, THREE.Mesh>();
    for (const m of meshes) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
      g.setIndex(m.indices);
      g.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      const mesh = new THREE.Mesh(g, mat);
      mesh.userData = { globalId: m.globalId, ifcType: m.ifcType, color: m.color };
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({ color: 0x55544f, transparent: true, opacity: 0.35 })));
      group.add(mesh);
      map.set(m.globalId, mesh);
    }
    scene.add(group);
    meshesRef.current = map;

    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3()).length();
    const grid = new THREE.GridHelper(Math.ceil(size * 1.5), 30, 0xd6d5cf, 0xe7e6e2);
    grid.position.set(center.x, box.min.y - 0.01, center.z);
    scene.add(grid);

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

  // Recolour when the mode, hover or selection changes.
  useEffect(() => {
    for (const [id, mesh] of meshesRef.current) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const el = byId.get(id);
      const ifcType: string = mesh.userData.ifcType;
      let color: THREE.Color;
      let opacity = 1;
      if (mode === 'carbon') {
        color = el?.kg && maxKg > 0 ? rampColor(Math.sqrt(Math.max(0, el.kg) / maxKg)) : NO_DATA;
        if (/WINDOW|DOOR/i.test(ifcType) && !el?.kg) opacity = 0.5;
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
    }
  }, [mode, hover?.id, selected, byId, maxKg, types, meshes]);

  if (!hasModel) return <AttachModel variantId={variantId} />;

  const sel = selected ? byId.get(selected) : null;
  const hov = hover ? byId.get(hover.id) : null;
  const top = [...elements].filter((e) => e.kg).sort((a, b) => (b.kg ?? 0) - (a.kg ?? 0)).slice(0, 8);

  return (
    <section className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-600">Colour by:</span>
          {([['carbon', 'Carbon (A1–A3)'], ['type', 'Element type'], ['model', 'Original colours']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setMode(k)} aria-pressed={mode === k} className={cn('rounded-full px-3 py-1', mode === k ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200')}>
              {l}
            </button>
          ))}
          <Button size="sm" variant="ghost" onClick={() => resetRef.current()} className="ml-auto"><RotateCcw className="mr-1 h-3.5 w-3.5" />Reset view</Button>
        </div>
        <div className="relative h-[520px] overflow-hidden rounded-xl border bg-[#f7f7f5]">
          <div ref={mountRef} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
          {!meshes && !error && (
            <div className="absolute inset-0 flex items-center justify-center text-sm text-gray-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Loading 3D model…</div>
          )}
          {error && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-red-700">{error}</div>}
          {hover && hov && (
            <div className="pointer-events-none absolute z-10 rounded-md border bg-white px-2 py-1 text-xs shadow" style={{ left: hover.x + 12, top: hover.y + 12 }}>
              <b>{hov.label}</b> · {hov.kg ? `${fmtKg(hov.kg)} kg CO₂e` : 'no carbon data'}
            </div>
          )}
          <p className="pointer-events-none absolute bottom-2 left-3 text-[11px] text-gray-500">Drag to rotate · scroll to zoom · right-drag to pan · click an element for details</p>
        </div>
        {mode === 'carbon' && (
          <div className="flex items-center gap-3 text-xs text-gray-600">
            <span>Less carbon</span>
            <span className="h-2.5 w-48 rounded-full" style={{ background: `linear-gradient(to right, ${RAMP.map((c) => `#${c.getHexString()}`).join(',')})` }} />
            <span>More ({fmtKg(maxKg)} kg max per element)</span>
            <span className="ml-3 inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: `#${NO_DATA.getHexString()}` }} />not counted / no data</span>
          </div>
        )}
        {mode === 'type' && (
          <div className="flex flex-wrap gap-3 text-xs text-gray-600">
            {types.map((t, i) => (
              <span key={t} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: TYPE_COLORS[i % TYPE_COLORS.length] }} />{t}</span>
            ))}
          </div>
        )}
      </div>

      <aside className="space-y-4">
        {sel ? (
          <div className="rounded-xl border bg-white p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-medium text-gray-900">{sel.label}</div>
                <div className="text-xs text-gray-500">{typeLabel(sel.ifcType)} · <span className="font-mono">{sel.globalId}</span></div>
              </div>
              <button onClick={() => setSelected(null)} className="text-xs text-gray-500 hover:underline">Close</button>
            </div>
            <div className="mt-3 text-2xl font-semibold tabular-nums text-gray-900">
              {sel.kg ? fmtKg(sel.kg) : '–'} <span className="text-sm font-normal text-gray-500">kg CO₂e (A1–A3)</span>
            </div>
            <h3 className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-500">Layers</h3>
            <ul className="mt-1 divide-y text-sm">
              {sel.layers.length === 0 && <li className="py-1 text-gray-500">Not linked to a line of the bill of quantities.</li>}
              {sel.layers.map((l) => (
                <li key={l.lineItemId} className="flex items-start justify-between gap-2 py-1.5">
                  <div>
                    <div>{l.material}</div>
                    {!l.included && <div className="text-xs text-amber-700">{l.reason ?? 'not counted'}</div>}
                  </div>
                  <div className="text-right">
                    <div className="tabular-nums">{l.included && l.kg !== null ? fmtKg(l.kg) : '–'}</div>
                    <StatusChip status={l.status} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="rounded-xl border bg-white p-4 text-sm text-gray-600">
            <Box className="mb-2 h-5 w-5 text-[#2a78d6]" />
            Click any wall, slab or window to see what it is made of and how much carbon each layer causes. Darker red means more carbon.
          </div>
        )}
        {top.length > 0 && (
          <div className="rounded-xl border bg-white p-4">
            <h3 className="text-sm font-medium text-gray-900">Elements with the most carbon</h3>
            <ol className="mt-2 space-y-1 text-sm">
              {top.map((e) => (
                <li key={e.globalId}>
                  <button onClick={() => setSelected(e.globalId)} className={cn('flex w-full justify-between gap-2 rounded px-1 text-left hover:bg-gray-50', selected === e.globalId && 'bg-blue-50')}>
                    <span className="truncate">{e.label}</span>
                    <span className="shrink-0 tabular-nums text-gray-600">{fmtKg(e.kg)} kg</span>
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

/** Shown when a variant was imported without a model: attach one afterwards. */
function AttachModel({ variantId }: { variantId: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/variants/${variantId}/model`, { method: 'POST', body: new FormData(e.currentTarget) });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? 'Upload failed');
    router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="rounded-xl border border-dashed bg-white p-8 text-center">
      <Box className="mx-auto h-6 w-6 text-gray-400" />
      <p className="mt-2 font-medium text-gray-900">No 3D model for this variant yet</p>
      <p className="mt-1 text-sm text-gray-600">Upload the IFC file exported from Revit, ArchiCAD etc. to see the building in 3D, coloured by carbon. Your quantities do not change.</p>
      <div className="mx-auto mt-4 flex max-w-md items-center gap-2">
        <Input type="file" name="ifc" accept=".ifc" required aria-label="IFC model" />
        <Button type="submit" disabled={busy}><Upload className="mr-1 h-4 w-4" />{busy ? 'Uploading…' : 'Upload'}</Button>
      </div>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </form>
  );
}
