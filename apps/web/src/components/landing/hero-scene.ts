// The 3D hero: a port of the prototype's three.js module. This is the only file that imports
// `three`; HeroStage reaches it through import() after load + idle, never in lite mode.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TmContext } from '@/lib/landing/context';
import { lightFor } from '@/lib/landing/hero-light';
import { styledQr } from '@/lib/landing/qr';
import { heroBleed } from '@/lib/landing/hero-bleed';
// The canvas and poster-fade rules load with this module, not in the home page's first sheet.
import './styles/hero.css';

export interface HeroOptions {
  /** An empty element in the stage: the scene puts its canvas in here and takes it away again. */
  host: HTMLElement;
  ctx: TmContext;
  reduced: boolean;
  theme: () => 'light' | 'dark';
  hint: HTMLElement;
  onFirstFrame: () => void;
}

type Role = 'primary' | 'light' | 'dark' | 'metal';
type Finish = 'Mixed' | 'Gloss' | 'Clay' | 'Holo';

// Per-object state, kept on userData like the prototype.
interface ItemData {
  kind: string;
  home: THREE.Vector3;
  base: THREE.Euler;
  spin: number;
  spinAngle: number;
  phase: number;
  speed: number;
  sym?: number;
}

const SYMS = ['₦', '$', '€', '£'];
const NOGL_NOTE =
  'Your browser couldn’t start 3D graphics, so the floating objects aren’t shown here.';
const FIN_ORDER: Finish[] = ['Mixed', 'Gloss', 'Clay', 'Holo'];
// On the canvas only while the scene runs: lite mode and no WebGL have no canvas to describe.
const LABEL =
  'Floating 3D objects: a heart, currency coins, a padlock, a QR block and a service bell. Drag to turn them; click the big coin to change currency.';

/** The QR block's face: the placeholder QR (seed 11) drawn onto a rounded white square. */
function qrCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const x = c.getContext('2d');
  if (!x) return c;
  x.fillStyle = '#fff';
  x.beginPath();
  x.roundRect(0, 0, 512, 512, 70);
  x.fill();
  x.save();
  x.translate(62, 62);
  x.scale(388 / 21, 388 / 21);
  x.fillStyle = '#0b0b0b';
  for (const p of styledQr('plain', 11).paths)
    x.fill(new Path2D(p.d), p.evenodd ? 'evenodd' : 'nonzero');
  x.restore();
  return c;
}

/**
 * Starts the scene in the stage `el` on a canvas of its own (in `o.host`); returns the cleanup,
 * which disposes everything, gives the context back and removes the canvas. The canvas is never
 * React's: Next keeps "/" hidden in React's Activity after a soft nav, so this runs again on the way
 * back, and a canvas whose context was given back cannot start WebGL again.
 */
export function mountHero(el: HTMLElement, o: HeroOptions): () => void {
  const canvas = document.createElement('canvas');
  canvas.id = 'scene';
  canvas.setAttribute('aria-label', LABEL);
  o.host.appendChild(canvas);
  const still = o.reduced;
  const win = window;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
  } catch {
    // No WebGL: the poster stays, and the hint stops promising interaction.
    canvas.remove();
    o.hint.textContent = NOGL_NOTE;
    return () => {};
  }
  renderer.setPixelRatio(Math.min(win.devicePixelRatio, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // Everything created here is disposed by the cleanup.
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(d: T): T => {
    disposables.push(d);
    return d;
  };
  own(renderer);
  try {
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const roomTarget = pm.fromScene(roomEnv, 0.04);
    own(roomTarget);
    roomEnv.dispose();
    scene.environment = roomTarget.texture;

    const envHolo = (() => {
      const es = new THREE.Scene();
      const parts: THREE.Mesh[] = [];
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(20, 32, 16),
        new THREE.MeshBasicMaterial({ color: 0x1a1430, side: THREE.BackSide }),
      );
      es.add(sphere);
      parts.push(sphere);
      const panel = (
        c: number,
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
      ) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }),
        );
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        es.add(m);
        parts.push(m);
      };
      panel(0xffffff, -6, 8, 6, 10, 4);
      panel(0xff5fd2, 9, 2, 2, 5, 12);
      panel(0x47d7ff, -9, -1, -2, 5, 12);
      panel(0xffc46b, 2, -8, 6, 12, 3);
      panel(0x9a63ff, 0, 4, -10, 14, 6);
      panel(0xffffff, 6, 6, 8, 4, 4);
      const target = pm.fromScene(es, 0.02);
      for (const m of parts) {
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      }
      return own(target).texture;
    })();
    pm.dispose();

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(-5, 8, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.radius = 8;
    Object.assign(key.shadow.camera, {
      left: -9,
      right: 9,
      top: 9,
      bottom: -9,
      near: 1,
      far: 30,
    });
    const amb = new THREE.AmbientLight(0xffffff, 0.35);
    const rim = new THREE.DirectionalLight(0xffffff, 0);
    rim.position.set(6, 2, -6);
    scene.add(key, amb, rim);
    const L = lightFor(o.ctx.period, o.ctx.special);
    key.color.set(L.key);
    key.intensity = L.ki;
    amb.intensity = L.amb;
    rim.color.set(L.rim);
    rim.intensity = L.ri;
    renderer.toneMappingExposure = L.exp;
    const SPEC = o.ctx.special;

    const floorMat = new THREE.ShadowMaterial({ opacity: 0.4 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -4.4;
    floor.receiveShadow = true;
    scene.add(floor);
    own(floor.geometry);
    own(floorMat);

    const rig = new THREE.Group();
    scene.add(rig);
    const items: THREE.Object3D[] = [];
    const data = (obj: THREE.Object3D) => obj.userData as ItemData;
    const tag = (m: THREE.Mesh, role: Role) => {
      m.userData.role = role;
      m.castShadow = true;
      return m;
    };
    const std = () => new THREE.MeshStandardMaterial();

    function lathe(r: number, h: number, b: number) {
      const p = [new THREE.Vector2(0, -h)];
      for (let i = 0; i <= 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * (Math.PI / 2);
        p.push(
          new THREE.Vector2(r - b + Math.cos(a) * b, -h + b + Math.sin(a) * b),
        );
      }
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * (Math.PI / 2);
        p.push(
          new THREE.Vector2(r - b + Math.cos(a) * b, h - b + Math.sin(a) * b),
        );
      }
      p.push(new THREE.Vector2(0, h));
      return new THREE.LatheGeometry(p, 72);
    }
    function heart() {
      const s = new THREE.Shape();
      s.moveTo(0, -1.25);
      s.bezierCurveTo(-0.5, -0.8, -1.55, -0.15, -1.55, 0.6);
      s.bezierCurveTo(-1.55, 1.2, -1.1, 1.55, -0.65, 1.55);
      s.bezierCurveTo(-0.3, 1.55, -0.08, 1.35, 0, 1.1);
      s.bezierCurveTo(0.08, 1.35, 0.3, 1.55, 0.65, 1.55);
      s.bezierCurveTo(1.1, 1.55, 1.55, 1.2, 1.55, 0.6);
      s.bezierCurveTo(1.55, -0.15, 0.5, -0.8, 0, -1.25);
      let geo: THREE.BufferGeometry = new THREE.ExtrudeGeometry(s, {
        depth: 0.35,
        bevelEnabled: true,
        bevelThickness: 0.55,
        bevelSize: 0.5,
        bevelSegments: 28,
        curveSegments: 48,
      });
      geo.deleteAttribute('uv');
      geo.deleteAttribute('normal');
      geo = mergeVertices(geo, 1e-3);
      geo.computeVertexNormals();
      geo.center();
      const g = new THREE.Group();
      g.add(tag(new THREE.Mesh(geo, std()), 'primary'));
      return g;
    }

    // next/font gives Manrope a generated family name, exposed alone as --font-manrope-face.
    // Resolve it here so canvas text uses the real face, in the prototype's stack (the naira sign,
    // which Manrope lacks, from Helvetica Neue as there).
    const face = getComputedStyle(document.documentElement)
      .getPropertyValue('--font-manrope-face')
      .trim();
    const glyphFamily = `${face ? `${face}, ` : ''}"Helvetica Neue", Arial, sans-serif`;

    const glyphs: Record<
      string,
      { c: HTMLCanvasElement; tex?: THREE.CanvasTexture }
    > = {};
    function drawGlyph(sym: string) {
      const g =
        glyphs[sym] || (glyphs[sym] = { c: document.createElement('canvas') });
      g.c.width = g.c.height = 256;
      const x = g.c.getContext('2d');
      if (x) {
        x.fillStyle = '#000';
        x.fillRect(0, 0, 256, 256);
        x.fillStyle = '#fff';
        x.font = `800 178px ${glyphFamily}`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        x.fillText(sym, 128, 138);
      }
      if (!g.tex) g.tex = own(new THREE.CanvasTexture(g.c));
      g.tex.needsUpdate = true;
      return g.tex;
    }
    SYMS.forEach(drawGlyph);
    function coin(role: Role, symRole: Role, sym: string) {
      const g = new THREE.Group();
      const body = tag(new THREE.Mesh(lathe(1.25, 0.2, 0.18), std()), role);
      body.rotation.x = Math.PI / 2;
      g.add(body);
      for (const side of [1, -1]) {
        const f = new THREE.Mesh(new THREE.CircleGeometry(0.98, 48), std());
        f.userData.role = symRole;
        f.userData.glyph = sym;
        f.position.z = 0.206 * side;
        if (side < 0) f.rotation.y = Math.PI;
        g.add(f);
      }
      return g;
    }
    function padlock() {
      const g = new THREE.Group();
      const body = tag(
        new THREE.Mesh(new RoundedBoxGeometry(2.1, 1.7, 0.95, 8, 0.4), std()),
        'dark',
      );
      body.position.y = -0.45;
      g.add(body);
      const arc = tag(
        new THREE.Mesh(
          new THREE.TorusGeometry(0.62, 0.17, 24, 64, Math.PI),
          std(),
        ),
        'metal',
      );
      arc.position.y = 0.75;
      g.add(arc);
      for (const x of [-0.62, 0.62]) {
        const leg = tag(
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.17, 0.17, 0.5, 24),
            std(),
          ),
          'metal',
        );
        leg.position.set(x, 0.5, 0);
        g.add(leg);
      }
      const hole = tag(
        new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 32), std()),
        'metal',
      );
      hole.rotation.x = Math.PI / 2;
      hole.position.set(0, -0.3, 0.5);
      g.add(hole);
      const slot = tag(
        new THREE.Mesh(
          new RoundedBoxGeometry(0.16, 0.42, 0.08, 3, 0.03),
          std(),
        ),
        'metal',
      );
      slot.position.set(0, -0.58, 0.5);
      g.add(slot);
      return g;
    }
    function qrBlock() {
      const tex = own(new THREE.CanvasTexture(qrCanvas()));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const g = new THREE.Group();
      g.add(
        tag(
          new THREE.Mesh(new RoundedBoxGeometry(2.3, 2.3, 0.8, 8, 0.42), std()),
          'primary',
        ),
      );
      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        roughness: 0.5,
      });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), faceMat);
      face.position.z = 0.415;
      g.add(face);
      return g;
    }
    function bell() {
      const g = new THREE.Group();
      const dp = [new THREE.Vector2(0, 0)];
      for (let i = 0; i <= 32; i++) {
        const a = (i / 32) * (Math.PI / 2);
        dp.push(new THREE.Vector2(Math.cos(a) * 1.15, Math.sin(a) * 1.15));
      }
      g.add(
        tag(new THREE.Mesh(new THREE.LatheGeometry(dp, 72), std()), 'primary'),
      );
      const base = tag(new THREE.Mesh(lathe(1.4, 0.16, 0.15), std()), 'dark');
      base.position.y = -0.16;
      g.add(base);
      const stem = tag(
        new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 16), std()),
        'metal',
      );
      stem.position.y = 1.25;
      g.add(stem);
      const knob = tag(
        new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 16), std()),
        'metal',
      );
      knob.position.y = 1.45;
      g.add(knob);
      g.position.y = -0.4;
      const w = new THREE.Group();
      w.add(g);
      return w;
    }
    function place(
      obj: THREE.Object3D,
      kind: string,
      x: number,
      y: number,
      z: number,
      s: number,
      tilt: [number, number, number],
      speed: number,
    ) {
      obj.position.set(x, y, z);
      obj.scale.setScalar(s);
      obj.rotation.set(...tilt);
      Object.assign(obj.userData, {
        kind,
        home: new THREE.Vector3(x, y, z),
        base: obj.rotation.clone(),
        spin: 0,
        spinAngle: 0,
        phase: Math.random() * 6,
        speed,
      });
      rig.add(obj);
      items.push(obj);
    }
    place(heart(), 'heart', -0.2, 1.4, 0, 0.82, [0.1, -0.35, 0.12], 0.5);
    place(
      coin('primary', 'light', SYMS.includes(o.ctx.sym) ? o.ctx.sym : '₦'),
      'coin',
      2.6,
      2.3,
      -1,
      0.8,
      [0.2, 0.6, 0.1],
      0.8,
    );
    place(qrBlock(), 'qr', 2.4, -1.4, 0.8, 0.85, [-0.15, -0.5, -0.12], 0.4);
    place(padlock(), 'lock', -2.5, -1.3, 0, 0.8, [0.1, 0.45, -0.1], 0.6);
    place(bell(), 'bell', 0, -2.9, 1.2, 0.72, [0.25, 0, 0.08], 0.7);
    place(
      coin('light', 'dark', '$'),
      'coinLight',
      -2.7,
      2.6,
      -2,
      0.5,
      [0.4, -0.7, 0.2],
      1.1,
    );
    place(
      coin('dark', 'primary', '€'),
      'coinDark',
      3.6,
      0.2,
      -3,
      0.45,
      [-0.3, 0.9, 0],
      0.9,
    );
    place(
      coin('primary', 'light', '£'),
      'coinThird',
      -3.6,
      0.6,
      -2.5,
      0.42,
      [0.2, 0.5, -0.2],
      1.0,
    );
    // Geometry is created inline by the builders above; collect it once for disposal.
    rig.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (mesh.isMesh) own(mesh.geometry);
    });

    const P = THREE.MeshPhysicalMaterial;
    const M: Record<string, () => THREE.MeshPhysicalMaterial> = {
      glossP: () =>
        new P({
          color: 0x7a32f9,
          roughness: 0.16,
          clearcoat: 1,
          clearcoatRoughness: 0.06,
        }),
      glossW: () =>
        new P({
          color: 0xffffff,
          roughness: 0.2,
          clearcoat: 1,
          clearcoatRoughness: 0.08,
        }),
      glossK: () =>
        new P({
          color: 0x0b0b0b,
          roughness: 0.2,
          clearcoat: 1,
          clearcoatRoughness: 0.1,
        }),
      chrome: () =>
        new P({
          color: 0xffffff,
          metalness: 0.92,
          roughness: 0.16,
          envMapIntensity: 1.8,
        }),
      clayP: () => new P({ color: 0x7a32f9, roughness: 0.92 }),
      clayW: () => new P({ color: 0xfffdf9, roughness: 0.9 }),
      holo: () =>
        new P({
          color: 0xd9c2ff,
          roughness: 0.04,
          transmission: 0.85,
          thickness: 1.5,
          ior: 1.5,
          iridescence: 1,
          iridescenceIOR: 1.8,
          iridescenceThicknessRange: [120, 480],
          clearcoat: 1,
          clearcoatRoughness: 0.03,
          attenuationColor: new THREE.Color(0x9a63ff),
          attenuationDistance: 2.2,
          envMap: envHolo,
          envMapIntensity: 1.8,
        }),
      clayK: () => new P({ color: 0x1d1d1d, roughness: 0.9 }),
      holoChrome: () =>
        new P({
          color: 0xffffff,
          metalness: 0.95,
          roughness: 0.1,
          iridescence: 0.6,
          iridescenceIOR: 1.4,
          iridescenceThicknessRange: [250, 700],
          envMap: envHolo,
          envMapIntensity: 1.8,
        }),
    };
    const MAP: Record<string, Partial<Record<Role, string>>> = {
      heart: { primary: 'holo' },
      coin: { primary: 'glossP', light: 'glossW' },
      qr: { primary: 'clayP' },
      lock: { dark: 'glossK', metal: 'chrome' },
      bell: { primary: 'clayP', dark: 'chrome', metal: 'chrome' },
      coinLight: { light: 'chrome', dark: 'glossK' },
      coinDark: { dark: 'glossK', primary: 'glossP' },
      coinThird: { primary: 'clayP', light: 'clayW' },
    };
    const FIN: Record<Finish, (kind: string, role: Role) => string> = {
      Mixed: (kind, role) => MAP[kind]?.[role] || 'clayW',
      Gloss: (_k, role) =>
        ({
          primary: 'glossP',
          light: 'glossW',
          dark: 'glossK',
          metal: 'chrome',
        })[role],
      Clay: (_k, role) =>
        ({ primary: 'clayP', light: 'clayW', dark: 'clayK', metal: 'clayW' })[
          role
        ],
      Holo: (_k, role) =>
        ({
          primary: 'holo',
          light: 'holoChrome',
          dark: 'glossK',
          metal: 'holoChrome',
        })[role],
    };
    let finish: Finish = 'Mixed';
    const made: Record<string, THREE.MeshPhysicalMaterial> = {};
    const glyphMats = new Set<THREE.Material>();
    function applyFinish(name: Finish) {
      finish = name;
      for (const item of items)
        item.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          const role = mesh.userData.role as Role | undefined;
          if (!mesh.isMesh || !role) return;
          const k = FIN[name](data(item).kind, role);
          const make = M[k];
          if (!make) return;
          const base = made[k] || (made[k] = make());
          if (mesh.userData.glyph) {
            const m = base.clone();
            m.alphaMap = glyphs[mesh.userData.glyph as string]?.tex ?? null;
            m.transparent = true;
            m.depthWrite = false;
            if (m.transmission) {
              m.transmission = 0;
              m.color.set(0xffffff);
            }
            const prev = mesh.material as THREE.Material;
            if (prev !== base && glyphMats.delete(prev)) prev.dispose();
            glyphMats.add(m);
            mesh.material = m;
          } else mesh.material = base;
        });
    }
    applyFinish(SPEC === 'valentine' ? 'Holo' : 'Mixed');

    function draw() {
      renderer.render(scene, camera);
    }
    function themeShadow(t: 'light' | 'dark') {
      floorMat.opacity = t === 'dark' ? 0.5 : 0.07;
      draw();
    }
    const onTheme = (e: Event) => {
      const d = (e as CustomEvent).detail;
      themeShadow(d === 'light' || d === 'dark' ? d : o.theme());
    };
    win.addEventListener('tm-theme', onTheme);
    themeShadow(o.theme());

    let yaw = 0,
      pitch = 0,
      vy = 0,
      moved = 0,
      px = 0,
      py = 0;
    let drag: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      moved = 0;
    };
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      px = (e.clientX - r.left) / r.width - 0.5;
      py = (e.clientY - r.top) / r.height - 0.5;
      if (!drag) return;
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y;
      moved += Math.abs(dx) + Math.abs(dy);
      vy = dx * 0.006;
      yaw += vy;
      pitch = Math.max(-0.5, Math.min(0.5, pitch + dy * 0.004));
      drag = { x: e.clientX, y: e.clientY };
      if (still) draw();
    };
    const ray = new THREE.Raycaster();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    // The same at every hour (owner, 11 Dec): the light follows the time of day, the caption does not.
    const baseHint = 'Tap the coin or the heart.';
    const setHint = (t: string) => {
      o.hint.textContent = t || baseHint;
    };
    const onUp = (e: PointerEvent) => {
      if (drag && moved < 6) {
        const r = canvas.getBoundingClientRect();
        ray.setFromCamera(
          new THREE.Vector2(
            ((e.clientX - r.left) / r.width) * 2 - 1,
            -((e.clientY - r.top) / r.height) * 2 + 1,
          ),
          camera,
        );
        const hit = ray.intersectObjects(rig.children, true)[0];
        if (hit) {
          let obj: THREE.Object3D = hit.object;
          while (obj.parent && obj.parent !== rig) obj = obj.parent;
          const u = data(obj);
          u.spin = 0.55;
          if (still) u.spinAngle += Math.PI;
          if (u.kind === 'heart') {
            const nx =
              FIN_ORDER[(FIN_ORDER.indexOf(finish) + 1) % FIN_ORDER.length];
            applyFinish(nx ?? 'Mixed');
            setHint(
              nx === 'Mixed' ? '' : 'Finish: ' + nx + '. Tap the heart again.',
            );
            draw();
          }
          if (u.kind === 'coin') {
            u.sym = ((u.sym || 0) + 1) % SYMS.length;
            const swap = () => {
              obj.traverse((m) => {
                const mesh = m as THREE.Mesh;
                if (!mesh.userData.glyph) return;
                mesh.userData.glyph = SYMS[u.sym ?? 0];
                const mat = mesh.material as THREE.MeshPhysicalMaterial;
                mat.alphaMap =
                  glyphs[mesh.userData.glyph as string]?.tex ?? null;
                mat.needsUpdate = true;
              });
              draw();
            };
            if (still) swap();
            else {
              const id = setTimeout(() => {
                timers.delete(id);
                swap();
              }, 260);
              timers.add(id);
            }
          }
          if (still) {
            obj.rotation.y = u.base.y + u.spinAngle;
            draw();
          }
        }
      }
      drag = null;
    };
    // Presses start on the stage, not the canvas: the canvas is wider than the stage and lets
    // pointers through, so it never takes a press meant for the hero's text beside it.
    el.addEventListener('pointerdown', onDown);
    el.classList.add('gl');
    win.addEventListener('pointermove', onMove);
    win.addEventListener('pointerup', onUp);

    function fit() {
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      // The canvas reaches past each side of the stage by that side's own room, so an object that
      // swings out is not cut off at the stage's edge. The camera keeps the stage's framing (the
      // distance is the prototype's fit for the stage alone): it frames a canvas wide enough for the
      // larger side on both sides, and draws only the part this canvas covers, so every object is
      // at the same place and size as with an even bleed.
      const box = el.getBoundingClientRect();
      const { left, right } = heroBleed(
        box.left,
        w,
        document.documentElement.clientWidth,
      );
      const side = Math.max(left, right);
      canvas.style.left = `${-left}px`;
      // The stage's exact (fractional) width, as the canvas's old width: 100% was.
      canvas.style.width = `${box.width + left + right}px`;
      renderer.setSize(w + left + right, h, false);
      camera.aspect = (w + 2 * side) / h;
      camera.setViewOffset(
        w + 2 * side,
        h,
        side - left,
        0,
        w + left + right,
        h,
      );
      const t = Math.tan(THREE.MathUtils.degToRad(16));
      camera.position.set(0, 0, Math.max(4.5 / t, 4.7 / (t * (w / h))));
      camera.updateProjectionMatrix();
      draw();
    }
    setHint('');
    // e2e only (tests/e2e/home-hero-canvas.spec.ts sets window.__tmHeroProbe before load): where
    // the objects can reach on screen, over every yaw a drag can give, the pitch limits and the bob.
    if ((win as unknown as { __tmHeroProbe?: boolean }).__tmHeroProbe)
      (el as unknown as { tmHeroProbe: () => object }).tmHeroProbe = () => {
        const r = canvas.getBoundingClientRect();
        const toX = (v: THREE.Vector3) =>
          r.left + ((v.project(camera).x + 1) / 2) * r.width;
        let min = Infinity,
          max = -Infinity;
        const e = new THREE.Euler();
        for (const obj of items) {
          const u = data(obj);
          const sphere = new THREE.Box3()
            .setFromObject(obj)
            .getBoundingSphere(new THREE.Sphere());
          const wp = obj.getWorldPosition(new THREE.Vector3());
          const radius = sphere.radius + sphere.center.distanceTo(wp);
          for (let i = 0; i < 72; i++)
            for (const pitch of [-0.7, 0, 0.7])
              for (const bob of [-0.22, 0.22]) {
                e.set(pitch, (i / 72) * Math.PI * 2, 0);
                const c = u.home
                  .clone()
                  .setY(u.home.y + bob)
                  .applyEuler(e);
                for (const dx of [-radius, radius]) {
                  const x = toX(new THREE.Vector3(c.x + dx, c.y, c.z + radius));
                  min = Math.min(min, x);
                  max = Math.max(max, x);
                }
              }
        }
        return { min, max, left: r.left, right: r.right };
      };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    // The room beside the stage changes with the window even when the stage does not.
    win.addEventListener('resize', fit);

    let visible = true,
      running = false,
      raf = 0,
      dead = false;
    const clock = new THREE.Clock();
    function tick() {
      if (dead) return;
      if (!visible) {
        running = false;
        return;
      }
      const t = clock.getElapsedTime();
      if (!drag) {
        yaw += vy;
        vy *= 0.94;
        pitch *= 0.98;
      }
      rig.rotation.y += (yaw + px * 0.35 - rig.rotation.y) * 0.08;
      rig.rotation.x += (pitch + py * 0.2 - rig.rotation.x) * 0.08;
      for (const obj of items) {
        const u = data(obj);
        obj.position.y = u.home.y + Math.sin(t * u.speed + u.phase) * 0.22;
        u.spinAngle += u.spin;
        u.spin *= 0.95;
        obj.rotation.y =
          u.base.y + Math.sin(t * u.speed * 0.6 + u.phase) * 0.35 + u.spinAngle;
        obj.rotation.x =
          u.base.x + Math.cos(t * u.speed * 0.5 + u.phase) * 0.12;
      }
      draw();
      raf = requestAnimationFrame(tick);
    }
    const io = new IntersectionObserver((en) => {
      visible = en[0]?.isIntersecting ?? true;
      if (visible && !still && !running && !dead) {
        running = true;
        raf = requestAnimationFrame(tick);
      }
    });
    io.observe(el);

    fit();
    let fontGone = false;
    if (document.fonts && document.fonts.load)
      document.fonts
        .load(`800 178px ${glyphFamily}`)
        .then(() => {
          if (fontGone) return;
          SYMS.forEach(drawGlyph);
          draw();
        })
        .catch(() => {});

    let r1 = 0,
      r2 = 0;
    r1 = requestAnimationFrame(() => {
      r2 = requestAnimationFrame(() => o.onFirstFrame());
    });

    return () => {
      dead = true;
      fontGone = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(r1);
      cancelAnimationFrame(r2);
      timers.forEach(clearTimeout);
      ro.disconnect();
      io.disconnect();
      win.removeEventListener('resize', fit);
      win.removeEventListener('tm-theme', onTheme);
      win.removeEventListener('pointermove', onMove);
      win.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointerdown', onDown);
      el.classList.remove('gl');
      for (const m of Object.values(made)) m.dispose();
      glyphMats.forEach((m) => m.dispose());
      // Materials the builders made inline (the plain std() ones and the QR face).
      rig.traverse((m) => {
        const mesh = m as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material)
          ? mesh.material
          : [mesh.material];
        mats.forEach((mm) => mm.dispose());
      });
      glyphMats.clear();
      for (const g of Object.values(glyphs)) g.tex?.dispose();
      disposables.forEach((d) => d.dispose());
      renderer.forceContextLoss();
      canvas.remove();
    };
  } catch (e) {
    // Something failed part-way: free what was made, give the context back, let the caller keep the poster.
    disposables.forEach((d) => d.dispose());
    renderer.forceContextLoss();
    canvas.remove();
    throw e;
  }
}
