/* ==========================================================================
   Meu Amor · Interactive 3D Haute-Couture Atelier Mannequins (Three.js)
   Smooth lofted anatomical silhouettes, satin/velvet shading, champagne rings,
   360° touch/mouse spin, and 3D-to-2D hotspot projection
   ========================================================================== */
import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js";

(() => {
  let containerEl = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let pivotGroup = null;
  let figures = { ela: null, ele: null };
  let activePartner = "ela";
  let activePin = "topo";
  let isVisible = true;
  let rafId = 0;

  let currentYaw = 0.24;
  let targetYaw = 0.24;
  let isDragging = false;
  let lastPointerX = 0;
  let lastUserInteractMs = 0;
  let onProjectPinsCb = null;

  const ZONE_YAW = {
    ombros: 0.28,
    topo: -0.22,
    cintura: -0.18,
    pulso: 0.56,
    quadril: 0.3,
    calcado: 0.22
  };

  function catmullRomValue(p0, p1, p2, p3, t) {
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      0.5 *
      (2 * p1 +
        (-p0 + p2) * t +
        (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
        (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
    );
  }

  function sampleProfile(slices, t) {
    const n = slices.length - 1;
    const scaled = Math.max(0, Math.min(n, t * n));
    const i = Math.min(n - 1, Math.floor(scaled));
    const frac = scaled - i;
    const s0 = slices[Math.max(0, i - 1)];
    const s1 = slices[i];
    const s2 = slices[Math.min(n, i + 1)];
    const s3 = slices[Math.min(n, i + 2)];
    const pick = (k, def = 0) =>
      catmullRomValue(s0[k] ?? def, s1[k] ?? def, s2[k] ?? def, s3[k] ?? def, frac);

    return {
      y: pick("y"),
      rx: Math.max(0.002, pick("rx", 0.05)),
      rz: Math.max(0.002, pick("rz", 0.05)),
      cx: pick("cx", 0),
      cz: pick("cz", 0),
      bust: Math.max(0, pick("bust", 0)),
      glute: Math.max(0, pick("glute", 0))
    };
  }

  function createLoftedGeometry(slices, radialSegs = 44, vSteps = 44, capEnds = true) {
    const positions = [];
    const indices = [];
    const ringStride = radialSegs + 1;

    for (let iv = 0; iv <= vSteps; iv++) {
      const t = iv / vSteps;
      const p = sampleProfile(slices, t);
      for (let ir = 0; ir <= radialSegs; ir++) {
        const theta = (ir / radialSegs) * Math.PI * 2;
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);

        let extraZ = 0;
        if (p.bust > 0 && sinT > 0) {
          const twin =
            Math.exp(-Math.pow((cosT - 0.43) / 0.34, 2)) +
            Math.exp(-Math.pow((cosT + 0.43) / 0.34, 2));
          extraZ += p.bust * sinT * twin;
        }
        if (p.glute > 0 && sinT < 0) {
          const twinBack =
            Math.exp(-Math.pow((cosT - 0.38) / 0.42, 2)) +
            Math.exp(-Math.pow((cosT + 0.38) / 0.42, 2));
          extraZ -= p.glute * -sinT * twinBack;
        }

        const x = p.cx + p.rx * cosT;
        const z = p.cz + p.rz * sinT + extraZ;
        positions.push(x, p.y, z);
      }
    }

    for (let iv = 0; iv < vSteps; iv++) {
      for (let ir = 0; ir < radialSegs; ir++) {
        const a = iv * ringStride + ir;
        const b = a + 1;
        const c = (iv + 1) * ringStride + ir;
        const d = c + 1;
        indices.push(a, b, d);
        indices.push(a, d, c);
      }
    }

    if (capEnds) {
      const botCenterIdx = positions.length / 3;
      const bSlice = slices[0];
      positions.push(bSlice.cx ?? 0, bSlice.y, bSlice.cz ?? 0);
      for (let ir = 0; ir < radialSegs; ir++) {
        indices.push(botCenterIdx, ir + 1, ir);
      }

      const topCenterIdx = positions.length / 3;
      const tSlice = slices[slices.length - 1];
      const topBase = vSteps * ringStride;
      positions.push(tSlice.cx ?? 0, tSlice.y, tSlice.cz ?? 0);
      for (let ir = 0; ir < radialSegs; ir++) {
        indices.push(topCenterIdx, topBase + ir, topBase + ir + 1);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    return geom;
  }

  function createMeasurementRing(rx, rz, y, cz = 0, cx = 0, tiltZ = 0) {
    const pts = [];
    const segs = 64;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * rx, 0, Math.sin(a) * rz));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    const geom = new THREE.TubeGeometry(curve, 64, 0.0055, 8, true);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf1cf96,
      emissive: 0xf1cf96,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.75,
      transparent: true,
      opacity: 0.26
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(cx, y, cz);
    mesh.rotation.z = tiltZ;
    return mesh;
  }

  function createMirroredLimbs(armSlices, legSlices, bodyMat) {
    const group = new THREE.Group();
    [-1, 1].forEach((side) => {
      const mirroredArms = armSlices.map((s) => ({ ...s, cx: (s.cx ?? 0) * side }));
      const arm = new THREE.Mesh(createLoftedGeometry(mirroredArms, 28, 34, true), bodyMat);
      group.add(arm);

      const mirroredLegs = legSlices.map((s) => ({ ...s, cx: (s.cx ?? 0) * side }));
      const leg = new THREE.Mesh(createLoftedGeometry(mirroredLegs, 32, 38, true), bodyMat);
      group.add(leg);
    });
    return group;
  }

  function buildPartnerFigure(partnerKey) {
    const group = new THREE.Group();
    const isEla = partnerKey === "ela";

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: isEla ? 0x2f2144 : 0x222848,
      roughness: 0.34,
      metalness: 0.14,
      clearcoat: 0.42,
      clearcoatRoughness: 0.25,
      sheen: 0.9,
      sheenColor: new THREE.Color(isEla ? 0xf5b3c9 : 0xf1cf96),
      sheenRoughness: 0.42
    });

    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf1cf96,
      emissive: 0x3b2a10,
      emissiveIntensity: 0.25,
      metalness: 0.88,
      roughness: 0.22
    });

    // Head + Neck
    const headSlices = isEla
      ? [
          { y: 1.46, rx: 0.048, rz: 0.046, cz: 0.002 },
          { y: 1.54, rx: 0.043, rz: 0.042, cz: 0.005 },
          { y: 1.56, rx: 0.056, rz: 0.064, cz: 0.015 },
          { y: 1.61, rx: 0.072, rz: 0.086, cz: 0.015 },
          { y: 1.68, rx: 0.075, rz: 0.09, cz: 0.008 },
          { y: 1.75, rx: 0.058, rz: 0.07, cz: 0.004 },
          { y: 1.78, rx: 0.015, rz: 0.018, cz: 0.002 }
        ]
      : [
          { y: 1.47, rx: 0.057, rz: 0.054, cz: 0.002 },
          { y: 1.54, rx: 0.052, rz: 0.05, cz: 0.004 },
          { y: 1.56, rx: 0.066, rz: 0.072, cz: 0.015 },
          { y: 1.61, rx: 0.078, rz: 0.09, cz: 0.016 },
          { y: 1.69, rx: 0.079, rz: 0.092, cz: 0.008 },
          { y: 1.76, rx: 0.06, rz: 0.072, cz: 0.004 },
          { y: 1.79, rx: 0.016, rz: 0.018, cz: 0.002 }
        ];
    group.add(new THREE.Mesh(createLoftedGeometry(headSlices, 36, 30, true), bodyMat));

    // Collar Ring
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(isEla ? 0.052 : 0.06, 0.005, 12, 48),
      goldMat
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.49, 0.004);
    group.add(collar);

    // Sculpted Torso & Pelvis
    const torsoSlices = isEla
      ? [
          { y: 0.72, rx: 0.045, rz: 0.048, cz: 0.0 },
          { y: 0.76, rx: 0.145, rz: 0.104, cz: 0.0, glute: 0.032 },
          { y: 0.86, rx: 0.178, rz: 0.122, cz: 0.004, glute: 0.048 },
          { y: 0.97, rx: 0.145, rz: 0.105, cz: 0.008, glute: 0.02 },
          { y: 1.07, rx: 0.116, rz: 0.092, cz: 0.012 },
          { y: 1.18, rx: 0.138, rz: 0.106, cz: 0.012, bust: 0.022 },
          { y: 1.28, rx: 0.156, rz: 0.114, cz: 0.012, bust: 0.044 },
          { y: 1.38, rx: 0.175, rz: 0.104, cz: 0.006, bust: 0.012 },
          { y: 1.44, rx: 0.152, rz: 0.088, cz: 0.002 },
          { y: 1.48, rx: 0.052, rz: 0.05, cz: 0.002 }
        ]
      : [
          { y: 0.72, rx: 0.05, rz: 0.05, cz: 0.0 },
          { y: 0.77, rx: 0.142, rz: 0.1, cz: 0.0, glute: 0.022 },
          { y: 0.88, rx: 0.164, rz: 0.114, cz: 0.004, glute: 0.03 },
          { y: 0.98, rx: 0.152, rz: 0.108, cz: 0.008 },
          { y: 1.08, rx: 0.144, rz: 0.104, cz: 0.01 },
          { y: 1.2, rx: 0.168, rz: 0.118, cz: 0.012, bust: 0.018 },
          { y: 1.31, rx: 0.188, rz: 0.122, cz: 0.012, bust: 0.026 },
          { y: 1.4, rx: 0.205, rz: 0.11, cz: 0.006 },
          { y: 1.45, rx: 0.165, rz: 0.09, cz: 0.002 },
          { y: 1.49, rx: 0.06, rz: 0.055, cz: 0.002 }
        ];
    group.add(new THREE.Mesh(createLoftedGeometry(torsoSlices, 48, 52, true), bodyMat));

    // Arms & Legs (mirrored cleanly on X)
    const armSlices = isEla
      ? [
          { y: 0.84, cx: 0.24, cz: 0.04, rx: 0.016, rz: 0.022 },
          { y: 0.94, cx: 0.23, cz: 0.028, rx: 0.024, rz: 0.026 },
          { y: 1.07, cx: 0.218, cz: 0.012, rx: 0.032, rz: 0.034 },
          { y: 1.24, cx: 0.198, cz: 0.004, rx: 0.038, rz: 0.038 },
          { y: 1.38, cx: 0.168, cz: 0.004, rx: 0.046, rz: 0.048 },
          { y: 1.43, cx: 0.145, cz: 0.004, rx: 0.032, rz: 0.038 }
        ]
      : [
          { y: 0.83, cx: 0.268, cz: 0.042, rx: 0.02, rz: 0.026 },
          { y: 0.94, cx: 0.258, cz: 0.028, rx: 0.029, rz: 0.031 },
          { y: 1.08, cx: 0.244, cz: 0.012, rx: 0.04, rz: 0.042 },
          { y: 1.25, cx: 0.224, cz: 0.004, rx: 0.048, rz: 0.048 },
          { y: 1.39, cx: 0.194, cz: 0.004, rx: 0.056, rz: 0.056 },
          { y: 1.44, cx: 0.165, cz: 0.004, rx: 0.038, rz: 0.044 }
        ];

    const legSlices = isEla
      ? [
          { y: 0.0, cx: 0.088, cz: 0.035, rx: 0.034, rz: 0.068 },
          { y: 0.04, cx: 0.088, cz: 0.01, rx: 0.032, rz: 0.04 },
          { y: 0.12, cx: 0.086, cz: 0.0, rx: 0.032, rz: 0.034 },
          { y: 0.28, cx: 0.085, cz: -0.006, rx: 0.048, rz: 0.052 },
          { y: 0.44, cx: 0.083, cz: 0.004, rx: 0.044, rz: 0.048 },
          { y: 0.64, cx: 0.084, cz: 0.005, rx: 0.068, rz: 0.072 },
          { y: 0.78, cx: 0.086, cz: 0.002, rx: 0.084, rz: 0.088 }
        ]
      : [
          { y: 0.0, cx: 0.095, cz: 0.04, rx: 0.04, rz: 0.078 },
          { y: 0.05, cx: 0.095, cz: 0.01, rx: 0.036, rz: 0.046 },
          { y: 0.14, cx: 0.094, cz: 0.0, rx: 0.036, rz: 0.039 },
          { y: 0.3, cx: 0.093, cz: -0.005, rx: 0.054, rz: 0.058 },
          { y: 0.46, cx: 0.091, cz: 0.005, rx: 0.052, rz: 0.056 },
          { y: 0.65, cx: 0.09, cz: 0.005, rx: 0.074, rz: 0.078 },
          { y: 0.79, cx: 0.088, cz: 0.002, rx: 0.086, rz: 0.09 }
        ];

    group.add(createMirroredLimbs(armSlices, legSlices, bodyMat));

    // Delicate gold center couture line on front torso
    const seamPts = isEla
      ? [
          new THREE.Vector3(0, 1.47, 0.052),
          new THREE.Vector3(0, 1.38, 0.109),
          new THREE.Vector3(0, 1.28, 0.141),
          new THREE.Vector3(0, 1.07, 0.104),
          new THREE.Vector3(0, 0.88, 0.126)
        ]
      : [
          new THREE.Vector3(0, 1.48, 0.057),
          new THREE.Vector3(0, 1.39, 0.116),
          new THREE.Vector3(0, 1.3, 0.143),
          new THREE.Vector3(0, 1.08, 0.114),
          new THREE.Vector3(0, 0.89, 0.118)
        ];
    const seamGeom = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPts), 32, 0.0026, 6, false);
    group.add(new THREE.Mesh(seamGeom, goldMat));

    // 6 Measurement Rings + 3D Pin Anchors
    const rings = {
      ombros: createMeasurementRing(
        isEla ? 0.188 : 0.214,
        isEla ? 0.106 : 0.116,
        isEla ? 1.39 : 1.4,
        0.006
      ),
      topo: createMeasurementRing(
        isEla ? 0.168 : 0.194,
        isEla ? 0.148 : 0.142,
        isEla ? 1.28 : 1.3,
        0.016
      ),
      cintura: createMeasurementRing(
        isEla ? 0.122 : 0.148,
        isEla ? 0.098 : 0.11,
        isEla ? 1.07 : 1.08,
        0.012
      ),
      pulso: createMeasurementRing(
        isEla ? 0.032 : 0.038,
        isEla ? 0.034 : 0.04,
        0.95,
        0.028,
        isEla ? 0.23 : 0.258,
        -0.15
      ),
      quadril: createMeasurementRing(
        isEla ? 0.184 : 0.17,
        isEla ? 0.144 : 0.132,
        isEla ? 0.86 : 0.88,
        -0.006
      ),
      calcado: createMeasurementRing(
        isEla ? 0.042 : 0.046,
        isEla ? 0.05 : 0.055,
        0.06,
        0.012,
        isEla ? -0.088 : -0.095,
        0
      )
    };

    const anchors = {
      ombros: new THREE.Vector3(isEla ? -0.178 : -0.204, isEla ? 1.39 : 1.4, 0.045),
      topo: new THREE.Vector3(isEla ? 0.132 : 0.148, isEla ? 1.28 : 1.3, 0.128),
      cintura: new THREE.Vector3(isEla ? 0.11 : 0.132, isEla ? 1.07 : 1.08, 0.095),
      pulso: new THREE.Vector3(isEla ? 0.242 : 0.272, 0.94, 0.045),
      quadril: new THREE.Vector3(isEla ? -0.168 : -0.156, isEla ? 0.84 : 0.85, 0.075),
      calcado: new THREE.Vector3(isEla ? -0.088 : -0.095, 0.06, 0.055)
    };

    Object.values(rings).forEach((ring) => group.add(ring));

    return { group, rings, anchors };
  }

  function buildAtelierPedestal() {
    const pedestal = new THREE.Group();
    const baseMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b1024,
      roughness: 0.25,
      metalness: 0.65,
      clearcoat: 0.6
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf1cf96,
      emissive: 0x5c4218,
      emissiveIntensity: 0.4,
      metalness: 0.9,
      roughness: 0.2
    });

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.04, 64), baseMat);
    disc.position.y = -0.02;
    pedestal.add(disc);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.328, 0.006, 12, 72), goldMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.002;
    pedestal.add(rim);

    return pedestal;
  }

  function updateRingVisuals(timeSec) {
    const fig = figures[activePartner];
    if (!fig) return;
    const pulse = 0.5 + 0.5 * Math.sin(timeSec * 3.4);
    Object.entries(fig.rings).forEach(([key, mesh]) => {
      const isAct = key === activePin;
      mesh.material.opacity = isAct ? 0.92 : 0.22;
      mesh.material.emissiveIntensity = isAct ? 1.35 + pulse * 0.65 : 0.35;
      const s = isAct ? 1.02 + pulse * 0.015 : 1.0;
      mesh.scale.set(s, 1, s);
    });
  }

  function projectHotspots() {
    if (!onProjectPinsCb || !camera || !pivotGroup || !figures[activePartner]) return;
    const fig = figures[activePartner];
    const cosY = Math.cos(pivotGroup.rotation.y);
    const sinY = Math.sin(pivotGroup.rotation.y);
    const out = {};

    Object.entries(fig.anchors).forEach(([key, localPos]) => {
      const worldPos = localPos.clone().applyMatrix4(pivotGroup.matrixWorld);
      const ndc = worldPos.project(camera);
      const xPct = (ndc.x * 0.5 + 0.5) * 100;
      const yPct = (-ndc.y * 0.5 + 0.5) * 100;
      // Compute rotated local Z relative to camera (+Z faces viewer)
      const rotZ = -localPos.x * sinY + localPos.z * cosY;
      out[key] = {
        xPct: Math.max(12, Math.min(88, xPct)),
        yPct: Math.max(8, Math.min(92, yPct)),
        front: rotZ >= -0.04
      };
    });
    onProjectPinsCb(out);
  }

  function animate(nowMs) {
    if (!renderer || !isVisible || document.hidden) {
      rafId = 0;
      return;
    }

    const idleReady = !isDragging && nowMs - lastUserInteractMs > 3600;
    if (idleReady) {
      targetYaw += 0.0032;
    }
    currentYaw += (targetYaw - currentYaw) * 0.1;
    if (pivotGroup) {
      pivotGroup.rotation.y = currentYaw;
      pivotGroup.updateMatrixWorld(true);
    }

    updateRingVisuals(nowMs * 0.001);
    renderer.render(scene, camera);
    projectHotspots();
    rafId = requestAnimationFrame(animate);
  }

  function ensureRenderLoop() {
    if (!rafId && renderer && isVisible && !document.hidden) {
      rafId = requestAnimationFrame(animate);
    }
  }

  function syncSize() {
    if (!containerEl || !renderer || !camera) return;
    const w = Math.max(240, containerEl.clientWidth);
    const h = Math.max(300, containerEl.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  const Mannequin3D = {
    mount(container, options = {}) {
      if (!container) return false;
      containerEl = container;
      onProjectPinsCb = options.onProjectPins || null;

      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: "high-performance"
        });
      } catch (_) {
        return false;
      }

      if (!renderer || !renderer.getContext()) return false;

      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      renderer.domElement.style.display = "block";

      container.innerHTML = "";
      container.appendChild(renderer.domElement);

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
      camera.position.set(0, 0.94, 3.38);
      camera.lookAt(0, 0.9, 0);

      // 3-Point Couture Studio Lighting
      const hemi = new THREE.HemisphereLight(0xaec2ff, 0x100820, 1.05);
      scene.add(hemi);

      const keyLight = new THREE.DirectionalLight(0xffe6bf, 2.35);
      keyLight.position.set(2.4, 3.2, 2.8);
      scene.add(keyLight);

      const rimLight = new THREE.DirectionalLight(0xf472b6, 1.9);
      rimLight.position.set(-2.5, 2.2, -2.4);
      scene.add(rimLight);

      const fillLight = new THREE.DirectionalLight(0xf1cf96, 0.95);
      fillLight.position.set(-1.8, 0.9, 2.1);
      scene.add(fillLight);

      const pedestalGlow = new THREE.PointLight(0xf1cf96, 1.4, 3.5);
      pedestalGlow.position.set(0, 0.14, 0.25);
      scene.add(pedestalGlow);

      // Floating Starlight Specks
      const starGeo = new THREE.BufferGeometry();
      const starCount = 48;
      const starPos = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        starPos[i * 3] = (Math.random() - 0.5) * 2.2;
        starPos[i * 3 + 1] = Math.random() * 1.9;
        starPos[i * 3 + 2] = (Math.random() - 0.5) * 1.6 - 0.3;
      }
      starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
      const starMat = new THREE.PointsMaterial({
        color: 0xf1cf96,
        size: 0.018,
        transparent: true,
        opacity: 0.55
      });
      scene.add(new THREE.Points(starGeo, starMat));

      pivotGroup = new THREE.Group();
      pivotGroup.add(buildAtelierPedestal());
      figures.ela = buildPartnerFigure("ela");
      figures.ele = buildPartnerFigure("ele");
      pivotGroup.add(figures.ela.group);
      pivotGroup.add(figures.ele.group);
      scene.add(pivotGroup);

      this.setPartner(activePartner);

      // Drag 360° Controls (preserving vertical scroll on touch via pan-y)
      container.addEventListener("pointerdown", (e) => {
        if (e.target.closest(".mannequin-pin")) return;
        isDragging = true;
        lastPointerX = e.clientX;
        lastUserInteractMs = performance.now();
        container.setPointerCapture?.(e.pointerId);
      });
      container.addEventListener("pointermove", (e) => {
        if (!isDragging) return;
        const dx = e.clientX - lastPointerX;
        lastPointerX = e.clientX;
        targetYaw += dx * 0.012;
        lastUserInteractMs = performance.now();
      });
      const endDrag = () => {
        isDragging = false;
      };
      container.addEventListener("pointerup", endDrag);
      container.addEventListener("pointercancel", endDrag);

      window.addEventListener("resize", syncSize);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) ensureRenderLoop();
      });

      syncSize();
      ensureRenderLoop();
      return true;
    },

    setPartner(partnerKey) {
      activePartner = partnerKey === "ele" ? "ele" : "ela";
      if (figures.ela) figures.ela.group.visible = activePartner === "ela";
      if (figures.ele) figures.ele.group.visible = activePartner === "ele";
      syncSize();
      ensureRenderLoop();
    },

    setActivePin(pinKey, turnToFace = false) {
      activePin = pinKey || "topo";
      if (turnToFace && ZONE_YAW[activePin] !== undefined) {
        targetYaw = ZONE_YAW[activePin];
        lastUserInteractMs = performance.now();
      }
      ensureRenderLoop();
    },

    resetView() {
      targetYaw = 0.24;
      lastUserInteractMs = 0;
      ensureRenderLoop();
    },

    setVisible(visible) {
      isVisible = Boolean(visible);
      if (isVisible) {
        syncSize();
        ensureRenderLoop();
      }
    },

    isReady() {
      return Boolean(renderer);
    }
  };

  window.Mannequin3D = Mannequin3D;
  window.dispatchEvent(new CustomEvent("mannequin3d-ready"));
})();
