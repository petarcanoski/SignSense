/* SignSense – real-time 3D robotic glove (three.js).
 * A rigged 25-joint human hand (WebXR generic-hand, MIT) is dressed as the product:
 * a pair of fabric gloves (the left one is a mirrored copy), armour plates, flex-sensor light strips, knuckle hinges, IMU module
 * and ESP32 cuff. One WebGL renderer draws every glove and speaker on the page.
 * glove.js loads this file only where live 3D is needed; pictures are shown first. */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const SS = window.SSGlove;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TEAL = new THREE.Color(0x12e8d0), AMBER = new THREE.Color(0xff9a0d);

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

async function init() {
  // a busy GPU can refuse a context for a moment: try again before falling back to the SVG glove
  let renderer = null;
  for (let i = 0; !renderer; i++) {
    try { renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "high-performance" }); }
    catch (e) { if (i >= 4) throw e; await new Promise((r) => setTimeout(r, 500 * (i + 1))); }
  }
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); SS.lost3d(); });
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(new RoomEnvironment(), .03).texture;

  /* ---------------- materials ---------------- */
  // woven technical fabric (bump)
  const weave = canvasTex(64, 64, (g) => {
    g.fillStyle = "#777"; g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const v = (x + y) % 2; const gr = v ? g.createLinearGradient(x * 16, 0, x * 16 + 16, 0) : g.createLinearGradient(0, y * 16, 0, y * 16 + 16);
      gr.addColorStop(0, "#333"); gr.addColorStop(.5, "#ddd"); gr.addColorStop(1, "#333"); g.fillStyle = gr; g.fillRect(x * 16, y * 16, 16, 16);
    }
  }, false);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.repeat.set(64, 64);
  const M = {
    fabric: new THREE.MeshPhysicalMaterial({ color: 0x0b0d10, roughness: .72, metalness: .08, bumpMap: weave, bumpScale: .55, sheen: .25, sheenRoughness: .5, sheenColor: new THREE.Color(0x3e5560), envMapIntensity: .8 }),
    armor: new THREE.MeshPhysicalMaterial({ color: 0x14181d, roughness: .36, metalness: .55, clearcoat: .5, clearcoatRoughness: .3 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xc3cbd1, roughness: .24, metalness: 1 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x0a0d10, roughness: .6, metalness: .3 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x101418, roughness: .85 }),
  };
  const glowTex = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 2, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(.35, "rgba(255,255,255,.35)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
  const pcbTex = canvasTex(256, 320, (g, w, h) => {
    g.fillStyle = "#07473f"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#2bb39c"; g.lineWidth = 3;
    for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(16 + i * 20, 8); g.lineTo(16 + i * 20, 46 + (i % 4) * 12); g.lineTo(70 + i * 10, 96 + (i % 3) * 8); g.stroke(); g.beginPath(); g.moveTo(16 + i * 20, h - 8); g.lineTo(16 + i * 20, h - 50 - (i % 4) * 11); g.lineTo(70 + i * 10, h - 110); g.stroke(); }
    g.fillStyle = "#d9b45b"; for (let i = 0; i < 12; i++) { g.fillRect(10 + i * 20, 4, 12, 10); g.fillRect(10 + i * 20, h - 14, 12, 10); }
    g.fillStyle = "#0c0f12"; g.fillRect(62, 94, 132, 120); g.strokeStyle = "#c9d2d6"; g.lineWidth = 4;
    for (let i = 0; i < 8; i++) { g.beginPath(); g.moveTo(54, 104 + i * 14); g.lineTo(62, 104 + i * 14); g.moveTo(194, 104 + i * 14); g.lineTo(202, 104 + i * 14); g.stroke(); }
    g.fillStyle = "#cfe9e4"; g.font = "800 44px Manrope, sans-serif"; g.textAlign = "center"; g.fillText("IMU", 128, 170);
  });
  const labelTex = canvasTex(512, 128, (g, w, h) => {
    g.fillStyle = "#0d1216"; g.fillRect(0, 0, w, h); g.fillStyle = "#eafffb"; g.font = "800 64px Manrope, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("SignSense", w / 2, h / 2 + 4);
  });
  const std = (o) => new THREE.MeshStandardMaterial(o);

  /* ---------------- glove ---------------- */
  const gltf = await new GLTFLoader().loadAsync("/SignSense/static/vendor/hand/right.glb");
  const arm = gltf.scene; arm.updateMatrixWorld(true);
  const J = {}; let skin;
  arm.traverse((o) => { if (o.isSkinnedMesh) skin = o; else if (o.name) J[o.name] = o; });
  const bindGeo = skin.geometry.clone();
  // glove thickness: push the surface out a little along the normals
  const p = skin.geometry.attributes.position, n = skin.geometry.attributes.normal;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + n.getX(i) * .0011, p.getY(i) + n.getY(i) * .0011, p.getZ(i) + n.getZ(i) * .0011);
  skin.material = M.fabric; skin.frustumCulled = false;

  // dorsal surface height, measured on the bind pose (+X is the back of the hand)
  const probe = new THREE.Mesh(bindGeo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  probe.updateMatrixWorld();
  const ray = new THREE.Raycaster();
  const surf = (pt, dir = V(1, 0, 0)) => {
    ray.set(pt.clone().addScaledVector(dir, .06), dir.clone().negate()); ray.far = .06;
    const hit = ray.intersectObject(probe)[0];
    return hit ? hit.point : pt.clone().addScaledVector(dir, .008);
  };
  const posOf = (name) => J[name].getWorldPosition(new THREE.Vector3());
  const axisOf = (name, a) => a.applyQuaternion(J[name].getWorldQuaternion(new THREE.Quaternion()));

  const FN = ["thumb", "index-finger", "middle-finger", "ring-finger", "pinky-finger"];
  const CH = FN.map((f) => f === "thumb" ? ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"]
    : [`${f}-metacarpal`, `${f}-phalanx-proximal`, `${f}-phalanx-intermediate`, `${f}-phalanx-distal`, `${f}-tip`]);
  const strips = FN.map(() => new THREE.MeshBasicMaterial({ color: TEAL.clone(), toneMapped: false }));
  const halos = FN.map(() => new THREE.MeshBasicMaterial({ map: glowTex, color: TEAL.clone(), transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  // attach in world (bind) space so that the part follows its joint
  const put = (joint, obj, pos, quat) => { obj.position.copy(pos); if (quat) obj.quaternion.copy(quat); arm.add(obj); obj.updateMatrixWorld(true); J[joint].attach(obj); return obj; };
  const frame = (fwd, up) => { const z = fwd.clone().negate().normalize(); const x = new THREE.Vector3().crossVectors(up, z).normalize(); const y = new THREE.Vector3().crossVectors(z, x); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); };

  CH.forEach((chain, fi) => {
    const first = fi === 0 ? 0 : 1;
    for (let s = first; s < chain.length - 1; s++) {
      const a = posOf(chain[s]), b = posOf(chain[s + 1]), dir = b.clone().sub(a), L = dir.length(), last = s === chain.length - 2;
      const up = axisOf(chain[s], V(0, 1, 0)); up.addScaledVector(dir.clone().normalize(), -up.dot(dir) / L).normalize();
      const side = new THREE.Vector3().crossVectors(dir, up).normalize();
      const mid = a.clone().lerp(b, last ? .62 : .5);
      const top = surf(mid, up), hUp = top.distanceTo(mid);
      const w = Math.min(.0115, Math.max(.0062, surf(mid, side).distanceTo(mid)));
      const q = frame(dir, up);
      // armour plate: a capsule whose upper half protrudes from the finger
      const len = L * (last ? .95 : .62);
      const plate = new THREE.Mesh(new THREE.CapsuleGeometry(1, 1, 8, 20), M.armor);
      const R = w * .80; plate.geometry = new THREE.CapsuleGeometry(R, Math.max(.001, len - R), 8, 24); plate.geometry.rotateX(Math.PI / 2); plate.geometry.scale(1, .62, 1);
      put(chain[s], plate, mid.clone().addScaledVector(up, hUp - R * .62 + .0024), q);
      // flex sensor light strip
      const strip = new THREE.Mesh(new THREE.CapsuleGeometry(.00115, len * .80, 4, 10), strips[fi]); strip.geometry.rotateX(Math.PI / 2);
      put(chain[s], strip, mid.clone().addScaledVector(up, hUp + .0026), q);
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(.013, len * 1.25), halos[fi]); halo.geometry.rotateX(-Math.PI / 2);
      put(chain[s], halo, mid.clone().addScaledVector(up, hUp + .0046), q);
      if (last) { // smooth fabric fingertip over the low-poly tip
        const rt = Math.min(w, hUp) * 1.06, tip = new THREE.Mesh(new THREE.CapsuleGeometry(rt, L * .75, 12, 28), M.fabric); tip.geometry.rotateX(Math.PI / 2);
        put(chain[s], tip, a.clone().lerp(b, .60), q);
      }
      // knuckle hinge
      if (!(fi === 0 && s === 0)) {
        const top2 = surf(a, up).distanceTo(a), w2 = Math.min(.0125, Math.max(.0075, surf(a, side).distanceTo(a)));
        const pin = new THREE.Mesh(new THREE.CylinderGeometry(.0030, .0030, w2 * .95, 24), M.metal); pin.geometry.rotateZ(Math.PI / 2);
        put(chain[s], pin, a.clone().addScaledVector(up, top2 - .0009), q);
        for (const sg of [-1, 1]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(.0037, .0037, .0020, 28), M.armor); cap.geometry.rotateZ(Math.PI / 2); put(chain[s], cap, a.clone().addScaledVector(up, top2 - .0009).addScaledVector(side, sg * w2 * .52), q); }
      }
    }
  });

  // IMU module on the back of the hand
  const X = V(1, 0, 0), F = V(0, -1, 0);
  const c0 = posOf("middle-finger-metacarpal").lerp(posOf("middle-finger-phalanx-proximal"), .42).add(V(0, 0, .006));
  const s1 = surf(c0.clone().add(V(0, -.014, 0))), s2 = surf(c0.clone().add(V(0, .014, 0)));
  const fwd = s1.clone().sub(s2).normalize(), mUp = new THREE.Vector3().crossVectors(V(0, 0, 1), fwd).normalize(); if (mUp.x < 0) mUp.negate();
  const mq = frame(fwd, mUp), mpos = surf(c0).addScaledVector(mUp, .0028);
  const mod = new THREE.Group();
  mod.add(new THREE.Mesh(new RoundedBoxGeometry(.030, .0080, .035, 5, .003), M.armor));
  const pcb = new THREE.Mesh(new THREE.PlaneGeometry(.0235, .0285), new THREE.MeshStandardMaterial({ map: pcbTex, roughness: .6, metalness: .1, envMapIntensity: .5 })); pcb.geometry.rotateX(-Math.PI / 2); pcb.position.y = .00415; mod.add(pcb);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(.0012, .0012, .001, 14), M.metal); sc.position.set(x * .0133, .0040, z * .0158); mod.add(sc); }
  const ledMat = std({ color: 0x110a00, emissive: AMBER.clone(), emissiveIntensity: 3 });
  const led = new THREE.Mesh(new THREE.SphereGeometry(.0012, 12, 12), ledMat); led.position.set(.0090, .0045, -.0120); mod.add(led);
  put("wrist", mod, mpos, mq);

  // sensor cables: module -> each knuckle (and along the thumb)
  CH.forEach((chain, fi) => {
    const k = posOf(chain[fi === 0 ? 0 : 1]);
    const start = mpos.clone().addScaledVector(fwd, fi === 0 ? .004 : .016).add(V(0, 0, fi === 0 ? -.015 : (fi - 2.5) * .0068));
    const pts = []; for (let i = 0; i <= 8; i++) { const q = start.clone().lerp(k, i / 8); const sp = surf(V(.03, q.y, q.z)); pts.push(sp.addScaledVector(X, i === 0 ? .001 : .0016)); }
    const curve = new THREE.CatmullRomCurve3(pts);
    put("wrist", new THREE.Mesh(new THREE.TubeGeometry(curve, 40, .0021, 10), M.rubber), V(0, 0, 0));
    const up = pts.map((v) => v.clone().addScaledVector(X, .0016));
    put("wrist", new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(up), 40, .0009, 8), strips[fi]), V(0, 0, 0));
  });

  // wrist cuff with the ESP32 unit
  bindGeo.computeBoundingBox();
  let zmin = 9, zmax = -9, xmin = 9, xmax = -9;
  const bp = bindGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) if (bp.getY(i) > .062) { zmin = Math.min(zmin, bp.getZ(i)); zmax = Math.max(zmax, bp.getZ(i)); xmin = Math.min(xmin, bp.getX(i)); xmax = Math.max(xmax, bp.getX(i)); }
  const cx = (xmin + xmax) / 2, cz = (zmin + zmax) / 2, rx = (xmax - xmin) / 2 + .0045, rz = (zmax - zmin) / 2 + .0045;
  const cuff = new THREE.Group();
  const ell = (g) => { g.scale(rx, 1, rz); return g; };
  const prof = [[.9, -.026], [1.0, -.0265], [1.05, -.024], [1.06, 0], [1.05, .024], [1.0, .0265], [.9, .026]].map(([r, y]) => new THREE.Vector2(r, y));
  cuff.add(new THREE.Mesh(ell(new THREE.LatheGeometry(prof, 72)), M.rubber));
  for (const y of [-.019, .019]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(1.055, .02, 10, 80), M.metal); ring.geometry.rotateX(Math.PI / 2); ring.geometry.scale(rx, .06, rz); ring.position.y = y; cuff.add(ring); }
  const cuffStrip = new THREE.MeshBasicMaterial({ color: TEAL.clone(), toneMapped: false });
  const gr = new THREE.Mesh(new THREE.TorusGeometry(1.062, .018, 8, 80), cuffStrip); gr.geometry.rotateX(Math.PI / 2); gr.geometry.scale(rx, .05, rz); gr.position.y = -.0135; cuff.add(gr);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(1, 48), M.dark); bottom.geometry.rotateX(-Math.PI / 2); bottom.geometry.scale(rx * .97, 1, rz * .97); bottom.position.y = .0255; cuff.add(bottom);
  const esp = new THREE.Group();
  esp.add(new THREE.Mesh(new RoundedBoxGeometry(.040, .010, .024, 5, .003), M.armor));
  const lab = new THREE.Mesh(new THREE.PlaneGeometry(.033, .0083), new THREE.MeshBasicMaterial({ map: labelTex, toneMapped: false })); lab.geometry.rotateX(-Math.PI / 2); lab.position.set(0, .0052, .001); esp.add(lab);
  const led2Mat = std({ color: 0x001a10, emissive: TEAL.clone(), emissiveIntensity: 3 });
  const led2 = new THREE.Mesh(new THREE.SphereGeometry(.0011, 12, 12), led2Mat); led2.position.set(.015, .0052, -.0075); esp.add(led2);
  esp.position.set(rx * 1.06 + .0015, .003, 0); esp.quaternion.copy(frame(F, X)); cuff.add(esp);
  put("wrist", cuff, V(cx, .076, cz));

  // joints are siblings in WebXR assets: rebuild the finger hierarchy so that bends accumulate
  CH.forEach((chain) => { J.wrist.attach(J[chain[0]]); for (let s = 1; s < chain.length; s++) J[chain[s - 1]].attach(J[chain[s]]); });
  // left glove: a mirrored copy with its own bones and its own light colours
  const armL = cloneSkinned(arm), JL = {}; armL.traverse((o) => { if (J[o.name]) JL[o.name] = o; });
  const stripsL = strips.map((m) => m.clone()), halosL = halos.map((m) => m.clone());
  armL.traverse((o) => {
    if (!o.isMesh) return;
    let i = strips.indexOf(o.material); if (i >= 0) o.material = stripsL[i];
    i = halos.indexOf(o.material); if (i >= 0) o.material = halosL[i];
    if (o.material.map === pcbTex || o.material.map === labelTex) { // keep the lettering readable
      o.geometry = o.geometry.clone(); const uv = o.geometry.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k));
    }
  });
  const rest = {}; CH.flat().forEach((k) => (rest[k] = J[k].quaternion.clone()));
  const D = Math.PI / 180, q = new THREE.Quaternion(), eu = new THREE.Euler();
  let glowK = 1;
  function pose(flex, B = J, st = strips, ha = halos) {
    const bend = (name, x, y = 0, z = 0) => B[name].quaternion.copy(rest[name]).multiply(q.setFromEuler(eu.set(x * -D, y * D, z * D)));
    flex.forEach((f, fi) => {
      const c = CH[fi];
      if (fi === 0) { bend(c[0], 14 * f, -20 * f, 0); bend(c[1], 34 * f, 0, 0); bend(c[2], 58 * f); }
      else { const spread = [0, 3, 0, -3, -7][fi] * (1 - f); bend(c[1], -4 + 82 * f, -spread); bend(c[2], 2 + 98 * f); bend(c[3], 2 + 62 * f); }
      const col = ha[fi].color.copy(TEAL).lerp(AMBER, Math.min(1, f * 1.1)); st[fi].color.copy(col).multiplyScalar(glowK);
    });
  }

  // orient: fingers up (+Y), back of the hand to the viewer (+Z), thumb left
  const place = (a, mirror) => {
    const inner = new THREE.Group(); inner.add(a);
    a.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 1), V(0, -1, 0), V(1, 0, 0)));
    inner.scale.set(mirror ? -10 : 10, 10, 10); a.position.set(.004, -.018, -.02);
    const turn = new THREE.Group(); turn.add(inner); return turn;
  };
  const right = place(arm, false), left = place(armL, true);
  const glove = new THREE.Group(); glove.add(right, left);

  /* ---------------- speaker ---------------- */
  const speaker = new THREE.Group();
  const sProf = [[0, -.30], [.86, -.30], [.97, -.25], [1.0, -.12], [1.0, .12], [.965, .22], [.90, .26], [.84, .24]].map(([r, y]) => new THREE.Vector2(r, y));
  speaker.add(new THREE.Mesh(new THREE.LatheGeometry(sProf, 96), M.armor));
  const trim = new THREE.Mesh(new THREE.TorusGeometry(.865, .022, 14, 96), M.metal); trim.geometry.rotateX(Math.PI / 2); trim.position.y = .245; speaker.add(trim);
  const holes = (bg, fg) => canvasTex(1024, 1024, (g) => { g.fillStyle = bg; g.fillRect(0, 0, 1024, 1024); g.fillStyle = fg; const st = 26; for (let r = 0; r < 42; r++) for (let c = 0; c < 42; c++) { g.beginPath(); g.arc(c * st + (r % 2) * st / 2, r * st * .9, 8.2, 0, 7); g.fill(); } }, bg !== "#fff");
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2.2, 64, 24, 0, Math.PI * 2, 0, Math.asin(.85 / 2.2)), new THREE.MeshStandardMaterial({ color: 0xffffff, map: null, roughness: .38, metalness: .9 }));
  { const uv = mesh.geometry.attributes.uv, mp = mesh.geometry.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, mp.getX(i) / 1.75 + .5, mp.getZ(i) / 1.75 + .5); }
  mesh.material.map = holes("#59636b", "#020303"); mesh.material.bumpMap = holes("#fff", "#000"); mesh.material.bumpScale = 3;
  mesh.position.y = -2.2 + .42 - .0; mesh.position.y = .245 - (2.2 * Math.cos(Math.asin(.85 / 2.2))) ; speaker.add(mesh);
  const spkGlow = std({ color: 0x1a1000, emissive: AMBER.clone(), emissiveIntensity: 0 });
  const sring = new THREE.Mesh(new THREE.TorusGeometry(.985, .02, 12, 96), spkGlow); sring.geometry.rotateX(Math.PI / 2); sring.position.y = .02; speaker.add(sring);
  const sled = new THREE.Mesh(new THREE.SphereGeometry(.022, 12, 12), led2Mat); sled.position.set(.655, .262, -.655); speaker.add(sled);
  const spkRoot = new THREE.Group(); speaker.rotation.x = Math.PI / 2; spkRoot.add(speaker);

  /* ---------------- scene ---------------- */
  const scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = .42;
  const key = new THREE.DirectionalLight(0xf2f7ff, 1.9); key.position.set(1.5, 3, 4); scene.add(key);
  const rimT = new THREE.DirectionalLight(0x2ff5dc, 4.2); rimT.position.set(-4, 1.5, -1.6); scene.add(rimT);
  const rimA = new THREE.DirectionalLight(0xffa23a, 3.4); rimA.position.set(4, .5, -1.8); scene.add(rimA);
  scene.add(glove, spkRoot);
  const cam = new THREE.PerspectiveCamera(26, 1, .1, 50);

  const ANCHORS = { flex: ["index-finger-phalanx-intermediate", V(0, .012, 0)], imu: [mod, V(0, .005, 0)], esp: [esp, V(0, .006, 0)] };
  let curW = 0, curH = 0;
  function draw(h, time) {
    const c = h.canvas, dpr = h.opts.dpr || Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round((h.opts.w || c.clientWidth) * dpr), hh = Math.round((h.opts.h || c.clientHeight) * dpr);
    if (!w || !hh) return;
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    // the shared buffer only grows, so different canvas sizes do not thrash it
    if (w > curW || hh > curH) { curW = Math.max(curW, w); curH = Math.max(curH, hh); renderer.setPixelRatio(1); renderer.setSize(curW, curH, false); }
    const o = h.opts, sway = REDUCED ? 0 : (o.sway ?? 1), isG = h.model === "glove";
    glove.visible = isG; spkRoot.visible = !isG;
    const obj = isG ? glove : spkRoot;
    obj.rotation.set(((o.pitch || 0) + h.pitch + sway * 2.5 * Math.sin(time * .9)) * D, ((o.yaw || 0) + h.yaw + sway * 9 * Math.sin(time * .55)) * D, ((o.roll || 0) - h.roll + sway * 1.5 * Math.sin(time * .7 + 1)) * D, "YXZ");
    obj.position.set(h.x, h.y + sway * .03 * Math.sin(time * 1.2), 0);
    if (isG) {
      // light smoothing makes the fingers move like a hand, not like a slider (off in the film: frames must be exact)
      const ease = (cur, to) => (!cur || o.manual ? [...to] : cur.map((v, i) => v + (to[i] - v) * .28));
      h.cur = ease(h.cur, h.flex); h.curL = ease(h.curL, h.flexL);
      const pair = !o.single; left.visible = pair;
      right.position.x = pair ? .98 : 0; left.position.x = -.98; right.rotation.z = pair ? -.07 : 0; left.rotation.z = .07;
      right.rotation.y = left.rotation.y = (h.spin || 0) * D; // each glove turns around its own centre (recorded for the turntable)
      const hl = h.highlight, pulse = 1 + .5 * Math.sin(time * 5);
      glowK = hl && hl !== "flex" ? .45 : 1; [...halos, ...halosL].forEach((m) => (m.opacity = hl === "flex" ? .5 * pulse + .3 : hl ? .2 : .5));
      pose(h.cur); if (pair) pose(h.curL, JL, stripsL, halosL);
      
      ledMat.emissiveIntensity = hl === "imu" ? 6 * pulse : 3; cuffStrip.color.copy(hl === "esp" ? AMBER : TEAL);
    } else { spkGlow.emissiveIntensity = h.level * 4; mesh.scale.y = 1 + h.level * .012 * Math.sin(time * 60); }
    const asp = w / hh, fit = isG ? { h: 2.7, w: o.single ? 1.9 : 3.95 } : { h: 2.35, w: 2.35 };
    const dist = Math.max(fit.h, fit.w / asp) / (2 * Math.tan(13 * D)) / (o.zoom || 1);
    cam.aspect = asp; cam.position.set(0, 0, dist); cam.lookAt(0, 0, 0); cam.updateProjectionMatrix();
    renderer.setViewport(0, 0, w, hh); renderer.setScissor(0, 0, w, hh); renderer.setScissorTest(true);
    renderer.setClearColor(0, 0); renderer.clear(); renderer.render(scene, cam);
    const g = h.ctx; g.clearRect(0, 0, w, hh);
    g.drawImage(renderer.domElement, 0, curH - hh, w, hh, 0, 0, w, hh);
    if (h.onAnchors && isG) {
      const out = {}; for (const [k, [node, off]] of Object.entries(ANCHORS)) { const v = off.clone(); (typeof node === "string" ? J[node] : node).localToWorld(v); v.project(cam); out[k] = [(v.x + 1) / 2, (1 - v.y) / 2]; }
      h.onAnchors(out);
    }
  }

  function upgrade(h) {
    h.canvas = document.createElement("canvas"); h.canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;" + (h.opts.manual ? "" : "opacity:0;transition:opacity .35s;"); h.el.appendChild(h.canvas);
    h.ctx = h.canvas.getContext("2d"); h.visible = false;
    h.render = (t) => { draw(h, t); if (!h.live3d) { h.live3d = true; h.canvas.style.opacity = 1; h.pics && (h.pics.style.opacity = 0); } };
    if (h.opts.manual) return;
    new IntersectionObserver((e) => (h.visible = e[0].isIntersecting), { rootMargin: "80px" }).observe(h.el);
    if (h.opts.drag) {
      let d = null; h.el.style.touchAction = "pan-y"; h.el.style.cursor = "grab";
      h.el.addEventListener("pointerdown", (e) => { d = { x: e.clientX, y: e.clientY, yaw: h.yaw, pitch: h.pitch }; h.el.setPointerCapture(e.pointerId); h.el.style.cursor = "grabbing"; });
      h.el.addEventListener("pointermove", (e) => { if (d) { h.yaw = d.yaw + (e.clientX - d.x) * .6; h.pitch = Math.max(-50, Math.min(50, d.pitch + (e.clientY - d.y) * .4)); } });
      const up = () => { d = null; h.el.style.cursor = "grab"; }; h.el.addEventListener("pointerup", up); h.el.addEventListener("pointercancel", up);
    }
  }
  (function loop(ms) { requestAnimationFrame(loop); if (document.hidden) return; for (const h of SS.handles) if (h.visible && h.render && !h.opts.manual) h.render((ms || 0) / 1000); })(0);
  await document.fonts.ready;
  return upgrade;
}
export default init();
