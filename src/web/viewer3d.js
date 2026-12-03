// Viewport 3D do Design Studio (DS-09): Three.js + GLTFLoader + OrbitControls + TransformControls (bundle vendorizado, MIT).
// A cena exibida e o GLB EXPORTADO pelo servidor (ida e volta real: o que se ve e o que se exporta). Navegacao por orbita, selecao por raycast,
// manipulacao (mover/girar/escalar) que devolve valores ao servidor como comandos versionados. Modelos locais (GLB/glTF) so para conferencia: nao sao salvos.
const T = await import('/vendor/three/three-bundle.js');

export function mountViewer(host, { glbBase64, doc, selected, onSelect, onTransform, mode = 'translate' }) {
  const W = 640; const H = 400; const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; canvas.className = 'ds-3d'; canvas.id = 'ds-3d-canvas'; canvas.tabIndex = 0; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Viewport 3D: arraste para orbitar, role para aproximar, clique para selecionar');
  host.append(canvas);
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); renderer.setSize(W, H, false); renderer.setPixelRatio(1);
  const scene = new T.Scene(); scene.background = new T.Color('#e8eaee'); const grid = new T.GridHelper(20, 20, 0x999999, 0xcccccc); scene.add(grid);
  const cam = new T.PerspectiveCamera(doc.data.camera?.fov ?? 50, W / H, 0.1, 500); cam.position.set(...(doc.data.camera?.position ?? [0, 1, 5])); cam.lookAt(0, 0, 0);
  const lights = doc.data.lights?.length ? doc.data.lights : [{ color: '#ffffff', intensity: 1 }]; scene.add(new T.AmbientLight(0xffffff, 0.5));
  lights.forEach((l, i) => { const d = new T.DirectionalLight(new T.Color(l.color), l.intensity); d.position.set(4 - i * 3, 6, 5); scene.add(d); });
  const orbit = new T.OrbitControls(cam, canvas); orbit.enableDamping = false; const tc = new T.TransformControls(cam, canvas); tc.setMode(mode); scene.add(tc.getHelper());
  const root = new T.Group(); scene.add(root); const local = new T.Group(); scene.add(local); const box = new T.BoxHelper(new T.Object3D(), 0x2563eb); box.visible = false; scene.add(box);
  let dirty = true; let sel = null; const loader = new T.GLTFLoader(); const byId = new Map();
  const draw = () => { if (!dirty) return; dirty = false; if (sel) { box.setFromObject(sel); box.visible = true; } else box.visible = false; renderer.render(scene, cam); canvas.dataset.frames = String(Number(canvas.dataset.frames ?? 0) + 1); }; const tick = () => { draw(); raf = requestAnimationFrame(tick); }; let raf = requestAnimationFrame(tick);
  orbit.addEventListener('change', () => { dirty = true; }); tc.addEventListener('change', () => { dirty = true; });
  tc.addEventListener('dragging-changed', (e) => { orbit.enabled = !e.value; if (!e.value && sel) { const d = (r) => Math.round(T.MathUtils.radToDeg(r) * 1000) / 1000; const v = (a) => a.map((n) => Math.round(n * 10000) / 10000);
    onTransform?.(sel.name, { position: v(sel.position.toArray()), rotation: [d(sel.rotation.x), d(sel.rotation.y), d(sel.rotation.z)], scale: v(sel.scale.toArray()) }); } });
  const select = (obj) => { sel = obj; canvas.dataset.selected = obj?.name ?? ''; if (obj) tc.attach(obj); else tc.detach(); dirty = true; };
  const bin = Uint8Array.from(atob(glbBase64), (c) => c.charCodeAt(0)).buffer;
  loader.parse(bin, '', (g) => { for (const n of [...g.scene.children]) root.add(n); root.traverse((o) => { if (o.name && o !== root) byId.set(o.name, o); }); root.updateMatrixWorld(true); canvas.dataset.objects = String([...byId.values()].filter((o) => o.isMesh || o.children.some((c) => c.isMesh)).length); canvas.dataset.ready = '1';
    if (selected && byId.get(selected)) select(byId.get(selected)); dirty = true; }, (err) => { canvas.dataset.error = String(err?.message ?? err).slice(0, 120); });
  const ray = new T.Raycaster(); const ndc = new T.Vector2(); let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => { if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || tc.dragging) return; const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, cam);
    const hit = ray.intersectObjects(root.children, true)[0]; let o = hit?.object; while (o && o.parent !== root) o = o.parent; select(o ?? null); onSelect?.(o?.name ?? null); });
  canvas.addEventListener('keydown', (e) => { const km = { w: 'translate', e: 'rotate', r: 'scale' }[e.key]; if (km) { tc.setMode(km); canvas.dataset.mode = km; } if (e.key === 'Escape') { select(null); onSelect?.(null); } dirty = true; });
  host.__viewer = { nudge: (id, axis, delta) => { const o = byId.get(id); if (!o) return false; select(o); o.position[axis] += delta; dirty = true; const d = (r) => Math.round(T.MathUtils.radToDeg(r) * 1000) / 1000; onTransform?.(o.name, { position: o.position.toArray().map((n) => Math.round(n * 10000) / 10000), rotation: [d(o.rotation.x), d(o.rotation.y), d(o.rotation.z)], scale: o.scale.toArray() }); return true; },
    setMode: (m) => { tc.setMode(m); dirty = true; canvas.dataset.mode = m; }, screenOf: (id) => { const o = byId.get(id); if (!o) return null; const p = o.getWorldPosition(new T.Vector3()).project(cam); const r = canvas.getBoundingClientRect(); return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }; },
    loadLocal: async (file) => { const buf = await file.arrayBuffer(); return new Promise((res, rej) => loader.parse(buf, '', (g) => { local.clear(); g.scene.position.x = 0; local.add(g.scene); const bb = new T.Box3().setFromObject(g.scene); const sz = bb.getSize(new T.Vector3()); const m = Math.max(sz.x, sz.y, sz.z) || 1; g.scene.scale.multiplyScalar(2 / m); dirty = true; canvas.dataset.local = file.name.slice(0, 60); res({ meshes: (() => { let n = 0; g.scene.traverse((o) => { if (o.isMesh) n++; }); return n; })() }); }, rej)); },
    pixels: () => { const gl = renderer.getContext(); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); let non = 0; const bg = [0xe8, 0xea, 0xee]; for (let i = 0; i < px.length; i += 16) if (Math.abs(px[i] - bg[0]) + Math.abs(px[i + 1] - bg[1]) + Math.abs(px[i + 2] - bg[2]) > 30) non++; return non; } };
  return { dispose() { cancelAnimationFrame(raf); orbit.dispose(); tc.dispose(); renderer.dispose(); canvas.remove(); } };
}
