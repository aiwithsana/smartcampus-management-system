import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface Login3DStageProps {
  academyName: string;
  isProgrammerTab?: boolean;
}

type StageTone = 'royal' | 'emerald' | 'amber';

const STAGE_TONES: Record<StageTone, { label: string; accent: number; dome: number; ring: number }> = {
  royal: { label: 'Royal Indigo', accent: 0x3b82f6, dome: 0xf59e0b, ring: 0x60a5fa },
  emerald: { label: 'Swat Emerald', accent: 0x10b981, dome: 0xfbbf24, ring: 0x34d399 },
  amber: { label: 'Golden Crest', accent: 0xf59e0b, dome: 0x38bdf8, ring: 0xfde047 },
};

export const Login3DStage: React.FC<Login3DStageProps> = ({ academyName, isProgrammerTab = false }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [tone, setTone] = useState<StageTone>(isProgrammerTab ? 'amber' : 'royal');
  const [webglReady, setWebglReady] = useState(true);
  const pointerRef = useRef({ x: 0, y: 0 });
  const toneRef = useRef<StageTone>(tone);

  useEffect(() => {
    setTone(isProgrammerTab ? 'amber' : 'royal');
  }, [isProgrammerTab]);

  useEffect(() => {
    toneRef.current = tone;
  }, [tone]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglReady(false);
      return;
    }

    const width = Math.max(220, container.clientWidth || 320);
    const height = Math.max(170, container.clientHeight || 220);

    const gl = renderer.getContext();
    let isSoftwareGl = false;
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
      isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererStr);
    } catch {
      isSoftwareGl = false;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1 : 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(6.4, 4.3, 7.6);
    camera.lookAt(0, 1.3, 0);

    // Three-point lighting
    const key = new THREE.DirectionalLight(0xfff5e4, 2.3);
    key.position.set(6, 9, 6);
    scene.add(key);

    const fill = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.85);
    scene.add(fill);

    const rim = new THREE.DirectionalLight(0x60a5fa, 1.15);
    rim.position.set(-6, 4, -5);
    scene.add(rim);

    // Architectural diorama group
    const diorama = new THREE.Group();
    scene.add(diorama);

    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.25 });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65, metalness: 0.06 });
    const slateMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.52, metalness: 0.28 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: STAGE_TONES[toneRef.current].accent,
      roughness: 0.35,
      metalness: 0.35,
      emissive: STAGE_TONES[toneRef.current].accent,
      emissiveIntensity: 0.28,
    });
    const domeMat = new THREE.MeshStandardMaterial({
      color: STAGE_TONES[toneRef.current].dome,
      roughness: 0.28,
      metalness: 0.82,
    });
    const ringMat = new THREE.MeshStandardMaterial({
      color: STAGE_TONES[toneRef.current].ring,
      roughness: 0.22,
      metalness: 0.72,
      emissive: STAGE_TONES[toneRef.current].ring,
      emissiveIntensity: 0.36,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x93c5fd,
      roughness: 0.14,
      metalness: 0.1,
      transmission: 0.45,
      emissive: 0x1d4ed8,
      emissiveIntensity: 0.42,
    });

    // Circular plinth
    const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.65, 0.34, 48), plinthMat);
    baseDisc.position.y = 0.17;
    diorama.add(baseDisc);

    const innerPad = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 2.95, 0.08, 48), slateMat);
    innerPad.position.y = 0.36;
    diorama.add(innerPad);

    // Main Academic Hall body
    const hall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.45, 1.75), stoneMat);
    hall.position.set(0, 1.12, 0);
    diorama.add(hall);

    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(3.38, 0.16, 1.92), accentMat);
    roofTrim.position.set(0, 1.9, 0);
    diorama.add(roofTrim);

    // Symmetrical Side Wings
    [-2.05, 2.05].forEach((x) => {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.05, 1.35), stoneMat);
      wing.position.set(x, 0.92, 0.1);
      diorama.add(wing);

      const wingCap = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.12, 1.46), accentMat);
      wingCap.position.set(x, 1.5, 0.1);
      diorama.add(wingCap);

      const wingWin = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 1.38), glassMat);
      wingWin.position.set(x, 0.94, 0.1);
      diorama.add(wingWin);
    });

    // Front Portico Columns
    [-0.9, -0.3, 0.3, 0.9].forEach((x) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 1.28, 14), stoneMat);
      col.position.set(x, 1.04, 1.02);
      diorama.add(col);
    });
    const pediment = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.42), accentMat);
    pediment.position.set(0, 1.72, 1.02);
    diorama.add(pediment);

    // Facade Illuminated Window Band
    const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.72, 0.06), glassMat);
    frontGlass.position.set(0, 1.15, 0.89);
    diorama.add(frontGlass);

    // Heritage Clock Tower + Brass Dome
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.55, 0.92), stoneMat);
    tower.position.set(0, 2.72, -0.05);
    diorama.add(tower);

    const belfry = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.45, 0.76), accentMat);
    belfry.position.set(0, 3.68, -0.05);
    diorama.add(belfry);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55),
      domeMat
    );
    dome.position.set(0, 3.9, -0.05);
    diorama.add(dome);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.45, 12), domeMat);
    spire.position.set(0, 4.46, -0.05);
    diorama.add(spire);

    // Glowing Clock Dial
    const clockRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.035, 12, 24), domeMat);
    clockRing.position.set(0, 2.86, 0.43);
    diorama.add(clockRing);

    const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.22, 24), glassMat);
    clockFace.position.set(0, 2.86, 0.425);
    diorama.add(clockFace);

    // Orbiting Academy Crest Rings
    const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.025, 12, 72), ringMat);
    orbitRing.position.y = 2.05;
    orbitRing.rotation.x = Math.PI * 0.42;
    orbitRing.rotation.y = 0.25;
    diorama.add(orbitRing);

    const sat = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), domeMat);
    diorama.add(sat);

    let lastApplyTone = toneRef.current;
    let disposed = false;
    let rafId = 0;
    let timerId = 0;
    let angle = 0.45;
    let lastTs = performance.now();

    const applyToneColors = (nextTone: StageTone) => {
      const cfg = STAGE_TONES[nextTone];
      accentMat.color.setHex(cfg.accent);
      accentMat.emissive.setHex(cfg.accent);
      domeMat.color.setHex(cfg.dome);
      ringMat.color.setHex(cfg.ring);
      ringMat.emissive.setHex(cfg.ring);
      lastApplyTone = nextTone;
    };

    const drawFrame = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      if (toneRef.current !== lastApplyTone) {
        applyToneColors(toneRef.current);
      }

      angle += dt * 0.36;
      diorama.rotation.y = angle + pointerRef.current.x * 0.45;
      diorama.rotation.x = THREE.MathUtils.lerp(diorama.rotation.x, pointerRef.current.y * 0.14, 0.08);
      orbitRing.rotation.z += dt * 0.4;
      sat.position.set(Math.cos(angle * 2.1) * 2.55, 2.05 + Math.sin(angle * 2.1) * 0.68, Math.sin(angle * 2.1) * 2.55);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        timerId = window.setTimeout(() => {
          if (!disposed) rafId = window.requestAnimationFrame(drawFrame);
        }, 65);
      } else {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    // Immediate first frame
    renderer.render(scene, camera);
    rafId = window.requestAnimationFrame(drawFrame);

    const onResize = () => {
      if (disposed || !mountRef.current) return;
      const w = Math.max(220, mountRef.current.clientWidth || 320);
      const h = Math.max(170, mountRef.current.clientHeight || 220);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglReady(false);
    };

    window.addEventListener('resize', onResize);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => m?.dispose());
        }
      });
      envTarget.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  const cycleTone = () => {
    setTone((prev) => (prev === 'royal' ? 'emerald' : prev === 'emerald' ? 'amber' : 'royal'));
  };

  return (
    <div
      className="relative w-full overflow-hidden rounded-xl border border-white/15 bg-slate-950/55"
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        pointerRef.current = {
          x: ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2,
          y: ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2,
        };
      }}
      onPointerLeave={() => {
        pointerRef.current = { x: 0, y: 0 };
      }}
      onClick={cycleTone}
      title="Click to cycle 3D architectural finish"
    >
      <div ref={mountRef} className="h-[190px] w-full cursor-pointer sm:h-[215px]">
        {!webglReady && (
          <div className="flex h-full items-center justify-center text-xs text-slate-300">
            {academyName} · 3D Architectural Preview
          </div>
        )}
      </div>
      <div className="pointer-events-none flex items-center justify-between border-t border-white/10 bg-slate-950/75 px-3 py-1.5 text-[10px] font-medium text-slate-300">
        <span>Interactive 3D Campus Model · {STAGE_TONES[tone].label}</span>
        <span className="text-blue-300">Click to switch finish</span>
      </div>
    </div>
  );
};
