import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Box,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Moon,
  Palette,
  Pause,
  Play,
  Sparkles,
  Sun,
  Sunset,
} from 'lucide-react';
import type { AcademyDB, UserAccount } from '../types/academy';
import { getRoleTheme } from '../utils/roleThemes';

type WorldPreset = 'campus' | 'observatory' | 'pavilion';
type CameraPreset = 'overview' | 'front' | 'aerial' | 'detail';
type FinishPreset = 'classic' | 'golden' | 'emerald';
type LightingPreset = 'daylight' | 'sunset' | 'night';

interface InspectInfo {
  partName: string;
  description: string;
  metric?: string;
}

const WORLD_META: Record<WorldPreset, { label: string; subtitle: string; skyHex: number; fogDensity: number }> = {
  campus: {
    label: 'Main Campus',
    subtitle: 'Academic Hall, Digital Library Rotunda, Science Wing, Fountain & Fleet',
    skyHex: 0xdbeafe,
    fogDensity: 0.012,
  },
  observatory: {
    label: 'Cosmic Rocket Lab',
    subtitle: 'Student Aerospace Pad, Launch Gantry & Orbiting Planetary System',
    skyHex: 0x0b1326,
    fogDensity: 0.013,
  },
  pavilion: {
    label: 'STEM Globe Pavilion',
    subtitle: 'Rotating Earth Globe, Brass Meridian Gimbal & Scholar Rotunda',
    skyHex: 0xe6f4ea,
    fogDensity: 0.012,
  },
};

const FINISH_COLORS: Record<FinishPreset, { label: string; primary: number; trim: number; roof: number }> = {
  classic: { label: 'Royal Indigo', primary: 0xf8fafc, trim: 0x1e40af, roof: 0x1e293b },
  golden: { label: 'Sandstone Gold', primary: 0xfef3c7, trim: 0xb45309, roof: 0x78350f },
  emerald: { label: 'Swat Emerald', primary: 0xecfdf5, trim: 0x047857, roof: 0x064e3b },
};

const LIGHTING_PRESETS: Record<
  LightingPreset,
  {
    label: string;
    skyHex: number;
    keyColor: number;
    keyIntensity: number;
    keyPos: [number, number, number];
    hemiSky: number;
    hemiGround: number;
    hemiIntensity: number;
    rimColor: number;
    rimIntensity: number;
    windowEmissive: number;
    lampIntensity: number;
  }
> = {
  daylight: {
    label: 'Daylight',
    skyHex: 0xdbeafe,
    keyColor: 0xfff5e4,
    keyIntensity: 1.9,
    keyPos: [14, 20, 12],
    hemiSky: 0x93c5fd,
    hemiGround: 0x64748b,
    hemiIntensity: 0.9,
    rimColor: 0xbae6fd,
    rimIntensity: 0.65,
    windowEmissive: 0.05,
    lampIntensity: 0,
  },
  sunset: {
    label: 'Sunset',
    skyHex: 0xfed7aa,
    keyColor: 0xfb923c,
    keyIntensity: 2.1,
    keyPos: [-18, 9, 10],
    hemiSky: 0xfdba74,
    hemiGround: 0x475569,
    hemiIntensity: 0.85,
    rimColor: 0xfde68a,
    rimIntensity: 0.95,
    windowEmissive: 0.72,
    lampIntensity: 1.2,
  },
  night: {
    label: 'Night',
    skyHex: 0x0b1326,
    keyColor: 0x93c5fd,
    keyIntensity: 0.95,
    keyPos: [10, 16, -12],
    hemiSky: 0x1e3a8a,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.65,
    rimColor: 0x60a5fa,
    rimIntensity: 0.75,
    windowEmissive: 1.45,
    lampIntensity: 2.4,
  },
};

const CAMERA_PRESETS: Record<CameraPreset, { label: string; pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { label: 'Overview', pos: [14.5, 8.8, 16.5], target: [0, 2.0, 0] },
  front: { label: 'Front Gate', pos: [0, 4.4, 17.5], target: [0, 2.2, 0] },
  aerial: { label: 'Aerial', pos: [11, 17.5, 11], target: [0, 1.0, 0] },
  detail: { label: 'Close-Up', pos: [6.8, 4.2, 8.4], target: [0, 2.4, 0.5] },
};

// Reusable scratch objects (zero allocations inside render loop)
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();
const _tmpMatrix = new THREE.Matrix4();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _yAxis = new THREE.Vector3(0, 1, 0);

function createCourtyardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    for (let i = 0; i < 700; i++) {
      const x = (i * 73) % 512;
      const y = (i * 137) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.25)' : 'rgba(51,65,85,0.08)';
      ctx.fillRect(x, y, 3, 3);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  return tex;
}

function createFacadeWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 512, 256);
    const cols = 8;
    const rows = 2;
    const padX = 10;
    const padY = 16;
    const cellW = 512 / cols;
    const cellH = 256 / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cellW + padX;
        const y = r * cellH + padY;
        const w = cellW - padX * 2;
        const h = cellH - padY * 2;
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, '#bae6fd');
        grad.addColorStop(0.55, '#38bdf8');
        grad.addColorStop(1, '#1d4ed8');
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
        // Window mullion crosshair
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 3;
        ctx.strokeRect(x, y, w, h);
        ctx.beginPath();
        ctx.moveTo(x + w / 2, y);
        ctx.lineTo(x + w / 2, y + h);
        ctx.moveTo(x, y + h * 0.55);
        ctx.lineTo(x + w, y + h * 0.55);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createSportsCourtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = '#115e59';
    ctx.fillRect(16, 16, 480, 224);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 476, 220);
    ctx.beginPath();
    ctx.moveTo(256, 18);
    ctx.lineTo(256, 238);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(256, 128, 38, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(18, 74, 72, 108);
    ctx.strokeRect(422, 74, 72, 108);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createArchSignTexture(title: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e3a8a');
    grad.addColorStop(1, '#0f172a');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.fillStyle = '#fef3c7';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const clipped = title.length > 26 ? `${title.slice(0, 25)}…` : title;
    ctx.fillText(clipped.toUpperCase(), 256, 52);
    ctx.fillStyle = '#93c5fd';
    ctx.font = '600 18px sans-serif';
    ctx.fillText('EXCELLENCE · INNOVATION · CHARACTER', 256, 92);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createGlobeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#0369a1');
    grad.addColorStop(0.5, '#0284c7');
    grad.addColorStop(1, '#075985');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = '#34d399';
    const blobs = [
      [110, 85, 52, 34],
      [145, 155, 34, 48],
      [275, 78, 66, 36],
      [290, 145, 40, 44],
      [385, 92, 62, 38],
      [410, 175, 34, 24],
    ];
    for (const [cx, cy, rx, ry] of blobs) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }
    // Polar caps
    ctx.fillStyle = 'rgba(248,250,252,0.8)';
    ctx.fillRect(0, 0, 512, 16);
    ctx.fillRect(0, 240, 512, 16);

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.45)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.16)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

function tagInspectable(
  obj: THREE.Object3D,
  partName: string,
  description: string,
  list: THREE.Object3D[],
  metricKey?: string
) {
  obj.layers.enable(1);
  obj.userData.inspect = { partName, description, metricKey };
  list.push(obj);
}

interface Campus3DSectionProps {
  user: UserAccount;
  academyName?: string;
  db?: AcademyDB;
}

export const Campus3DSection: React.FC<Campus3DSectionProps> = ({
  user,
  academyName = 'SmartCampus',
  db,
}) => {
  const roleTheme = getRoleTheme(user.role);
  const [world, setWorld] = useState<WorldPreset>(roleTheme.default3dWorld);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [finish, setFinish] = useState<FinishPreset>(
    user.role === 'teacher' ? 'emerald' : user.role === 'student' ? 'classic' : 'golden'
  );
  const [lighting, setLighting] = useState<LightingPreset>('daylight');
  const [autoOrbit, setAutoOrbit] = useState<boolean>(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [inspected, setInspected] = useState<InspectInfo | null>(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const mountRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<WorldPreset>(world);
  const finishRef = useRef<FinishPreset>(finish);
  const lightingRef = useRef<LightingPreset>(lighting);
  const autoOrbitRef = useRef<boolean>(autoOrbit);
  const dbRef = useRef<AcademyDB | undefined>(db);
  dbRef.current = db;

  const sceneCtrlRef = useRef<{
    applyWorld: (w: WorldPreset) => void;
    applyFinish: (f: FinishPreset) => void;
    applyLighting: (l: LightingPreset) => void;
    setAutoOrbitMode: (enabled: boolean) => void;
    moveCamera: (c: CameraPreset) => void;
  } | null>(null);

  useEffect(() => {
    const defaultW = getRoleTheme(user.role).default3dWorld;
    setWorld(defaultW);
    worldRef.current = defaultW;
    sceneCtrlRef.current?.applyWorld(defaultW);
  }, [user.role]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let hasWebgl = true;
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) {
          hasWebgl = false;
          return true;
        }
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        hasWebgl = false;
        return true;
      }
    })();

    if (!hasWebgl) {
      setWebglUnavailable(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 960, container.clientHeight || 560);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      46,
      (container.clientWidth || 960) / (container.clientHeight || 560),
      0.1,
      160
    );
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 5;
    controls.maxDistance = 38;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.autoRotate = autoOrbitRef.current;
    controls.autoRotateSpeed = 0.75;
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.update();

    // Lighting rig (warm/cool contrast + campus lamp lights within GPU/Software budget)
    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.9);
    keyLight.position.set(14, 20, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 52;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x64748b, 0.9);
    hemiLight.position.set(0, 24, 0);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.65);
    rimLight.position.set(-12, 10, -14);
    scene.add(rimLight);

    const lampLightA = new THREE.PointLight(0xfbbf24, 0, 16, 1.8);
    lampLightA.position.set(-4.5, 3.6, 5.5);
    scene.add(lampLightA);

    const lampLightB = new THREE.PointLight(0xfbbf24, 0, 16, 1.8);
    lampLightB.position.set(4.5, 3.6, 5.5);
    scene.add(lampLightB);

    // Textures
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const courtyardTex = createCourtyardTexture();
    courtyardTex.anisotropy = maxAniso;
    const facadeWinTex = createFacadeWindowTexture();
    facadeWinTex.anisotropy = maxAniso;
    const courtTex = createSportsCourtTexture();
    courtTex.anisotropy = maxAniso;
    const archSignTex = createArchSignTexture(academyName);
    archSignTex.anisotropy = maxAniso;
    const globeTex = createGlobeTexture();
    globeTex.anisotropy = maxAniso;
    const shadowTex = createContactShadowTexture();

    // Outdoor Terrain & Horizon Perimeter (never a floating room)
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: courtyardTex,
      roughness: 0.88,
      metalness: 0.04,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(56, 48), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const lawnMat = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      roughness: 0.92,
      metalness: 0.0,
    });
    const lawnRing = new THREE.Mesh(new THREE.RingGeometry(13.5, 54, 48), lawnMat);
    lawnRing.rotation.x = -Math.PI / 2;
    lawnRing.position.y = 0.02;
    lawnRing.receiveShadow = true;
    scene.add(lawnRing);

    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.85,
      metalness: 0.06,
    });
    const driveLane = new THREE.Mesh(new THREE.RingGeometry(10.8, 13.4, 48, 1, 0.12, Math.PI - 0.24), roadMat);
    driveLane.rotation.x = -Math.PI / 2;
    driveLane.position.y = 0.04;
    driveLane.receiveShadow = true;
    scene.add(driveLane);

    const contactShadow = new THREE.Mesh(
      new THREE.CircleGeometry(9.5, 32),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.05;
    scene.add(contactShadow);

    // Instanced Campus Trees (28 multi-tier trees)
    const treeCount = 28;
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.22, 1.45, 8);
    trunkGeo.translate(0, 0.72, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9, metalness: 0.02 });
    const foliageGeo = new THREE.ConeGeometry(1.05, 2.7, 10);
    foliageGeo.translate(0, 2.35, 0);
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.78, metalness: 0.05 });

    const trunksMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const foliageMesh = new THREE.InstancedMesh(foliageGeo, foliageMat, treeCount);
    trunksMesh.castShadow = !isSoftwareGl;
    foliageMesh.castShadow = !isSoftwareGl;

    for (let i = 0; i < treeCount; i++) {
      const angle = (i / treeCount) * Math.PI * 2 + (i % 2) * 0.07;
      const radius = 15.8 + (i % 3) * 3.8;
      const s = 0.85 + (i % 5) * 0.08;
      _tmpPos.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
      _tmpQuat.setFromAxisAngle(_yAxis, angle);
      _tmpScale.set(s, s, s);
      _tmpMatrix.compose(_tmpPos, _tmpQuat, _tmpScale);
      trunksMesh.setMatrixAt(i, _tmpMatrix);
      foliageMesh.setMatrixAt(i, _tmpMatrix);
      _tmpColor.setHSL(0.36 + (i % 4) * 0.015, 0.58, 0.34 + (i % 3) * 0.04);
      foliageMesh.setColorAt(i, _tmpColor);
    }
    trunksMesh.instanceMatrix.needsUpdate = true;
    foliageMesh.instanceMatrix.needsUpdate = true;
    if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
    trunksMesh.computeBoundingSphere();
    foliageMesh.computeBoundingSphere();
    scene.add(trunksMesh, foliageMesh);

    // Shared Materials
    const wallMat = new THREE.MeshStandardMaterial({
      color: FINISH_COLORS[finishRef.current].primary,
      roughness: 0.78,
      metalness: 0.05,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: FINISH_COLORS[finishRef.current].trim,
      roughness: 0.28,
      metalness: 0.65,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: FINISH_COLORS[finishRef.current].roof,
      roughness: 0.52,
      metalness: 0.28,
    });
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85, metalness: 0.05 });
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: facadeWinTex,
      emissive: new THREE.Color(0xfef08a),
      emissiveMap: facadeWinTex,
      emissiveIntensity: 0.05,
      roughness: 0.16,
      metalness: 0.35,
    });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      roughness: 0.1,
      metalness: 0.1,
      transmission: isSoftwareGl ? 0 : 0.65,
      transparent: true,
      opacity: isSoftwareGl ? 0.55 : 1,
      ior: 1.5,
      clearcoat: 1.0,
    });
    const brassMat = new THREE.MeshPhysicalMaterial({
      color: 0xf59e0b,
      roughness: 0.18,
      metalness: 0.92,
      clearcoat: 0.6,
    });
    const lampBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: new THREE.Color(0xfbbf24),
      emissiveIntensity: 0.2,
      roughness: 0.2,
    });

    const interactables: THREE.Object3D[] = [];

    // =========================================================================
    // WORLD 1: MAIN ARCHITECTURAL CAMPUS (Academic Hall, Library, Science Wing,
    // Sports Court, Courtyard Fountain, Entrance Gate Arch & School Bus)
    // =========================================================================
    const campusGroup = new THREE.Group();

    // Central Plinth + Main Academic Hall
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.4, 0.48, 6.8), stoneMat);
    plinth.position.y = 0.24;
    plinth.receiveShadow = true;
    campusGroup.add(plinth);

    const mainHall = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.1, 4.9), wallMat);
    mainHall.position.y = 2.02;
    mainHall.castShadow = !isSoftwareGl;
    mainHall.receiveShadow = true;
    tagInspectable(
      mainHall,
      'Main Academic Hall',
      'Primary classrooms, smart attendance registry & faculty chambers.',
      interactables,
      'students'
    );
    campusGroup.add(mainHall);

    // Textured Window Ribbon Bands
    const frontWindows = new THREE.Mesh(new THREE.BoxGeometry(8.0, 1.85, 4.98), windowMat);
    frontWindows.position.set(0, 2.1, 0);
    campusGroup.add(frontWindows);

    // Beveled Gable Roof
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-4.65, 0);
    roofShape.lineTo(0, 1.65);
    roofShape.lineTo(4.65, 0);
    roofShape.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(roofShape, {
      depth: 5.3,
      bevelEnabled: true,
      bevelThickness: 0.12,
      bevelSize: 0.12,
      bevelSegments: 2,
    });
    roofGeo.translate(0, 0, -2.65);
    const roofMesh = new THREE.Mesh(roofGeo, roofMat);
    roofMesh.position.y = 3.56;
    roofMesh.castShadow = !isSoftwareGl;
    campusGroup.add(roofMesh);

    // 6-Column Front Portico
    const colGeo = new THREE.CylinderGeometry(0.16, 0.21, 2.85, 12);
    for (let i = -2.5; i <= 2.5; i += 1) {
      const col = new THREE.Mesh(colGeo, stoneMat);
      col.position.set(i * 1.15, 1.9, 2.88);
      col.castShadow = !isSoftwareGl;
      campusGroup.add(col);
    }
    const porticoHeader = new THREE.Mesh(new THREE.BoxGeometry(6.9, 0.38, 1.15), trimMat);
    porticoHeader.position.set(0, 3.45, 2.88);
    campusGroup.add(porticoHeader);

    // Heritage Clock Tower + Live Rotating Hands
    const towerBase = new THREE.Mesh(new THREE.BoxGeometry(1.85, 2.35, 1.85), wallMat);
    towerBase.position.set(0, 5.25, 0);
    towerBase.castShadow = !isSoftwareGl;
    tagInspectable(
      towerBase,
      'Heritage Clock Tower',
      'Central campus landmark overlooking the courtyard & main archway.',
      interactables,
      'exams'
    );
    campusGroup.add(towerBase);

    const towerDial = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 1.92, 24), brassMat);
    towerDial.rotation.x = Math.PI / 2;
    towerDial.position.set(0, 5.45, 0);
    campusGroup.add(towerDial);

    const clockFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0xfefce8 })
    );
    clockFace.position.set(0, 5.45, 0.97);
    campusGroup.add(clockFace);

    const minuteHand = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.34, 0.03),
      new THREE.MeshBasicMaterial({ color: 0x0f172a })
    );
    minuteHand.geometry.translate(0, 0.14, 0);
    minuteHand.position.set(0, 5.45, 0.99);
    campusGroup.add(minuteHand);

    const towerDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.84, 24, 16, 0, Math.PI * 2, 0, Math.PI / 2),
      brassMat
    );
    towerDome.position.set(0, 6.42, 0);
    campusGroup.add(towerDome);

    // West Wing: Digital Library Rotunda (Composite Group)
    const libraryWing = new THREE.Group();
    libraryWing.position.set(-7.1, 0, -0.4);
    const libBase = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.65, 0.42, 24), stoneMat);
    libBase.position.y = 0.21;
    libBase.receiveShadow = true;
    const libCylinder = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.2, 2.45, 24), wallMat);
    libCylinder.position.y = 1.64;
    libCylinder.castShadow = !isSoftwareGl;
    tagInspectable(
      libCylinder,
      'Digital Library Rotunda',
      'Cataloged academic books, ISBN circulation & quiet study dome.',
      interactables,
      'library'
    );
    const libGlassBand = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.85, 24, 1, true), glassMat);
    libGlassBand.position.y = 1.85;
    const libDome = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2),
      roofMat
    );
    libDome.position.y = 2.86;
    const libFinial = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.65, 12), brassMat);
    libFinial.position.y = 5.15;
    libraryWing.add(libBase, libCylinder, libGlassBand, libDome, libFinial);
    campusGroup.add(libraryWing);

    // East Wing: Science & Robotics Lab + Outdoor Sports Court
    const scienceWing = new THREE.Group();
    scienceWing.position.set(7.2, 0, -0.6);
    const sciPad = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.36, 4.8), stoneMat);
    sciPad.position.y = 0.18;
    const sciHall = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.45, 4.1), wallMat);
    sciHall.position.y = 1.58;
    sciHall.castShadow = !isSoftwareGl;
    tagInspectable(
      sciHall,
      'Science & Exam Wing',
      'Physics, Chemistry, Biology labs & LMS evaluation center.',
      interactables,
      'results'
    );
    const sciWindows = new THREE.Mesh(new THREE.BoxGeometry(3.66, 1.15, 3.6), windowMat);
    sciWindows.position.y = 1.75;
    const sciSkylight = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.25, 0.75, 16), glassMat);
    sciSkylight.position.y = 3.15;
    scienceWing.add(sciPad, sciHall, sciWindows, sciSkylight);
    campusGroup.add(scienceWing);

    // Sports Court (East Front Lawn)
    const courtMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.08, 2.6),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: courtTex, roughness: 0.8, metalness: 0.05 })
    );
    courtMesh.position.set(7.4, 0.07, 4.2);
    courtMesh.receiveShadow = true;
    tagInspectable(
      courtMesh,
      'Campus Sports Court',
      'Athletics, inter-house tournaments & annual sports day arena.',
      interactables,
      'events'
    );
    campusGroup.add(courtMesh);

    // Courtyard Marble Fountain with Animated Water Ripples
    const fountainGroup = new THREE.Group();
    fountainGroup.position.set(-4.6, 0, 5.4);
    const fPoolRim = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.18, 12, 28), stoneMat);
    fPoolRim.rotation.x = Math.PI / 2;
    fPoolRim.position.y = 0.2;
    const fWater = new THREE.Mesh(
      new THREE.CircleGeometry(1.38, 28),
      new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, roughness: 0.08, metalness: 0.1, clearcoat: 1 })
    );
    fWater.rotation.x = -Math.PI / 2;
    fWater.position.y = 0.24;
    const fSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 1.1, 14), stoneMat);
    fSpire.position.y = 0.6;
    const fRippleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.35, 0.46, 24),
      new THREE.MeshBasicMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    fRippleRing.rotation.x = -Math.PI / 2;
    fRippleRing.position.y = 0.26;
    fountainGroup.add(fPoolRim, fWater, fSpire, fRippleRing);
    campusGroup.add(fountainGroup);

    // Campus Main Gate Archway with Custom Academy Signboard
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, 8.8);
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.1, 0.65), stoneMat);
    pillarL.position.set(-2.9, 1.55, 0);
    const pillarR = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.1, 0.65), stoneMat);
    pillarR.position.set(2.9, 1.55, 0);
    const gateBeam = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.72, 0.55), trimMat);
    gateBeam.position.set(0, 3.25, 0);
    const gateSign = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.25),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: archSignTex, roughness: 0.35, metalness: 0.2 })
    );
    gateSign.position.set(0, 3.25, 0.3);
    gateGroup.add(pillarL, pillarR, gateBeam, gateSign);
    campusGroup.add(gateGroup);

    // Campus School Bus (8-Part Composite Vehicle)
    const busGroup = new THREE.Group();
    busGroup.position.set(3.8, 0, 11.4);
    busGroup.rotation.y = -0.32;
    const busBodyMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.22 });
    const busBody = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.05, 1.25), busBodyMat);
    busBody.position.y = 0.8;
    busBody.castShadow = !isSoftwareGl;
    tagInspectable(
      busBody,
      'Campus Fleet Bus',
      'GPS-tracked student transport & route dispatch.',
      interactables,
      'transport'
    );
    const busCabin = new THREE.Mesh(new THREE.BoxGeometry(2.75, 0.38, 1.18), glassMat);
    busCabin.position.set(-0.08, 1.02, 0);
    const busRoof = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.14, 1.22), wallMat);
    busRoof.position.y = 1.38;
    const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.18, 14);
    wheelGeo.rotateX(Math.PI / 2);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
    for (const wx of [-0.95, 0.95]) {
      for (const wz of [-0.62, 0.62]) {
        const wMesh = new THREE.Mesh(wheelGeo, wheelMat);
        wMesh.position.set(wx, 0.28, wz);
        busGroup.add(wMesh);
      }
    }
    const headlightL = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), lampBulbMat);
    headlightL.position.set(-1.62, 0.58, -0.38);
    const headlightR = headlightL.clone();
    headlightR.position.set(-1.62, 0.58, 0.38);
    busGroup.add(busBody, busCabin, busRoof, headlightL, headlightR);
    campusGroup.add(busGroup);

    // Plaza Lampposts (4 composite poles with warm evening globes)
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 2.7, 8);
    for (const [lx, lz] of [
      [-4.5, 3.2],
      [4.5, 3.2],
      [-4.2, 7.6],
      [4.2, 7.6],
    ]) {
      const pole = new THREE.Mesh(poleGeo, roofMat);
      pole.position.set(lx, 1.35, lz);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), lampBulbMat);
      bulb.position.set(lx, 2.78, lz);
      campusGroup.add(pole, bulb);
    }

    scene.add(campusGroup);

    // =========================================================================
    // WORLD 2: COSMIC ROCKET & PLANETARY LAB (8+ Part Composite Model)
    // =========================================================================
    const observatoryGroup = new THREE.Group();
    const launchPad = new THREE.Mesh(new THREE.CylinderGeometry(4.8, 5.4, 0.52, 8), stoneMat);
    launchPad.position.y = 0.26;
    launchPad.receiveShadow = true;
    observatoryGroup.add(launchPad);

    // Gantry Launch Tower
    const gantryTower = new THREE.Mesh(new THREE.BoxGeometry(0.75, 5.2, 0.75), roofMat);
    gantryTower.position.set(-1.85, 3.0, 0);
    gantryTower.castShadow = !isSoftwareGl;
    const gantryBridge = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.18, 0.32), trimMat);
    gantryBridge.position.set(-1.05, 3.7, 0);
    observatoryGroup.add(gantryTower, gantryBridge);

    const rocketBodyPoints = [
      new THREE.Vector2(0.01, 0),
      new THREE.Vector2(0.72, 0.2),
      new THREE.Vector2(0.86, 1.85),
      new THREE.Vector2(0.76, 3.7),
      new THREE.Vector2(0.01, 5.15),
    ];
    const rocketGeo = new THREE.LatheGeometry(rocketBodyPoints, 28);
    const rocketHull = new THREE.Mesh(rocketGeo, wallMat);
    rocketHull.position.y = 0.82;
    rocketHull.castShadow = !isSoftwareGl;
    tagInspectable(
      rocketHull,
      'Explorer Aerospace Rocket',
      'Student STEM aerospace fuselage, telemetry stage & orbital lab.',
      interactables,
      'homework'
    );
    observatoryGroup.add(rocketHull);

    const rocketNose = new THREE.Mesh(new THREE.ConeGeometry(0.64, 1.35, 24), trimMat);
    rocketNose.position.y = 5.28;
    observatoryGroup.add(rocketNose);

    const thrusterGlow = new THREE.Mesh(
      new THREE.ConeGeometry(0.55, 1.1, 18),
      new THREE.MeshBasicMaterial({ color: 0xfb923c, transparent: true, opacity: 0.78 })
    );
    thrusterGlow.rotation.x = Math.PI;
    thrusterGlow.position.y = 0.62;
    observatoryGroup.add(thrusterGlow);

    const viewportFrame = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.07, 12, 24), brassMat);
    viewportFrame.position.set(0, 3.2, 0.8);
    const viewportGlass = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 16), glassMat);
    viewportGlass.position.set(0, 3.2, 0.72);
    observatoryGroup.add(viewportFrame, viewportGlass);

    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(0.88, -0.35);
    finShape.lineTo(0.88, 0.75);
    finShape.lineTo(0, 1.35);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
    });
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(finGeo, trimMat);
      const ang = (i * Math.PI * 2) / 3;
      fin.position.set(Math.cos(ang) * 0.72, 1.05, Math.sin(ang) * 0.72);
      fin.rotation.y = -ang;
      observatoryGroup.add(fin);
    }

    const orbitPivot = new THREE.Group();
    orbitPivot.position.y = 3.35;
    const orbitRing = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.04, 10, 64), brassMat);
    orbitRing.rotation.x = Math.PI / 2 - 0.16;
    orbitPivot.add(orbitRing);

    const planetA = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 24, 24),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.15 })
    );
    planetA.position.set(3.6, 0.56, 0);
    const saturnRing = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.07, 8, 32), brassMat);
    saturnRing.rotation.x = Math.PI / 2 - 0.35;
    planetA.add(saturnRing);
    tagInspectable(
      planetA,
      'Orbital Science Planet',
      'Interactive astrophysics planetary ring demonstrator.',
      interactables
    );
    orbitPivot.add(planetA);

    const planetB = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 20, 20),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.2 })
    );
    planetB.position.set(-3.3, -0.5, 1.1);
    orbitPivot.add(planetB);
    observatoryGroup.add(orbitPivot);
    scene.add(observatoryGroup);

    // =========================================================================
    // WORLD 3: STEM GLOBE & SCHOLAR ROTUNDA (8-Part Composite Model)
    // =========================================================================
    const pavilionGroup = new THREE.Group();
    const rotundaBase = new THREE.Mesh(new THREE.CylinderGeometry(4.9, 5.4, 0.48, 28), stoneMat);
    rotundaBase.position.y = 0.24;
    rotundaBase.receiveShadow = true;
    pavilionGroup.add(rotundaBase);

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.98, 1.45, 20), trimMat);
    pedestal.position.y = 1.18;
    pavilionGroup.add(pedestal);

    const globeStand = new THREE.Mesh(new THREE.TorusGeometry(2.12, 0.09, 14, 48), brassMat);
    globeStand.position.y = 3.7;
    globeStand.rotation.z = 0.32;
    pavilionGroup.add(globeStand);

    const earthGlobe = new THREE.Mesh(
      new THREE.SphereGeometry(1.82, 36, 28),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: globeTex, roughness: 0.42, metalness: 0.08 })
    );
    earthGlobe.position.y = 3.7;
    earthGlobe.castShadow = !isSoftwareGl;
    tagInspectable(
      earthGlobe,
      'Interactive Earth Globe',
      'World geography, global academic curriculum & climate lab.',
      interactables,
      'library'
    );
    pavilionGroup.add(earthGlobe);

    const moonPivot = new THREE.Group();
    moonPivot.position.y = 3.7;
    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.75, metalness: 0.05 })
    );
    moonMesh.position.set(2.8, 0.35, 0);
    moonPivot.add(moonMesh);
    pavilionGroup.add(moonPivot);

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 4.5, 12), wallMat);
      pillar.position.set(Math.cos(ang) * 4.0, 2.7, Math.sin(ang) * 4.0);
      pillar.castShadow = !isSoftwareGl;
      pavilionGroup.add(pillar);
    }

    const pavilionCrown = new THREE.Mesh(new THREE.TorusGeometry(4.0, 0.24, 14, 48), roofMat);
    pavilionCrown.rotation.x = Math.PI / 2;
    pavilionCrown.position.y = 5.05;
    pavilionGroup.add(pavilionCrown);
    scene.add(pavilionGroup);

    // ---- Rendering, Smooth Animations & Software-WebGL Pacing ----
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let cameraAnimating = false;
    let lastTickMs = performance.now();

    function syncSceneBackdrop() {
      const w = worldRef.current;
      const l = lightingRef.current;
      const lCfg = LIGHTING_PRESETS[l];
      const wCfg = WORLD_META[w];

      // Observatory uses deep space backdrop unless daylight overrides gently
      const skyHex = w === 'observatory' ? 0x0b1326 : lCfg.skyHex;
      scene.background = new THREE.Color(skyHex);
      scene.fog = new THREE.FogExp2(skyHex, wCfg.fogDensity);
      groundMat.color.setHex(w === 'observatory' ? 0x334155 : 0xffffff);
      lawnMat.color.setHex(l === 'night' || w === 'observatory' ? 0x14532d : l === 'sunset' ? 0x22c55e : 0x4ade80);

      keyLight.color.setHex(lCfg.keyColor);
      keyLight.intensity = lCfg.keyIntensity;
      keyLight.position.set(...lCfg.keyPos);
      hemiLight.color.setHex(lCfg.hemiSky);
      hemiLight.groundColor.setHex(lCfg.hemiGround);
      hemiLight.intensity = lCfg.hemiIntensity;
      rimLight.color.setHex(lCfg.rimColor);
      rimLight.intensity = lCfg.rimIntensity;

      windowMat.emissiveIntensity = lCfg.windowEmissive;
      lampBulbMat.emissiveIntensity = lCfg.lampIntensity > 0 ? 1.5 : 0.2;
      lampLightA.intensity = w === 'campus' ? lCfg.lampIntensity : 0;
      lampLightB.intensity = w === 'campus' ? lCfg.lampIntensity : 0;
    }

    function applyWorldState(w: WorldPreset) {
      worldRef.current = w;
      campusGroup.visible = w === 'campus';
      observatoryGroup.visible = w === 'observatory';
      pavilionGroup.visible = w === 'pavilion';
      syncSceneBackdrop();
      requestRender();
    }

    function applyFinishState(f: FinishPreset) {
      finishRef.current = f;
      const palette = FINISH_COLORS[f];
      wallMat.color.setHex(palette.primary);
      trimMat.color.setHex(palette.trim);
      roofMat.color.setHex(palette.roof);
      requestRender();
    }

    function applyLightingState(l: LightingPreset) {
      lightingRef.current = l;
      syncSceneBackdrop();
      requestRender();
    }

    function setAutoOrbitMode(enabled: boolean) {
      autoOrbitRef.current = enabled;
      controls.autoRotate = enabled;
      if (enabled) requestRender();
    }

    function triggerCameraPreset(c: CameraPreset) {
      const preset = CAMERA_PRESETS[c];
      _camGoalPos.set(...preset.pos);
      _camGoalTarget.set(...preset.target);
      cameraAnimating = true;
      requestRender();
    }

    sceneCtrlRef.current = {
      applyWorld: applyWorldState,
      applyFinish: applyFinishState,
      applyLighting: applyLightingState,
      setAutoOrbitMode,
      moveCamera: triggerCameraPreset,
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 90);
          }
        };
        frameId = window.setTimeout(poll, 8);
      } else {
        frameId = window.setTimeout(cb, 90);
      }
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const now = performance.now();
        const dt = Math.min((now - lastTickMs) / 1000, 0.1);
        lastTickMs = now;
        const elapsed = now * 0.001;

        if (cameraAnimating) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoalPos.x, 5.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoalPos.y, 5.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoalPos.z, 5.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, _camGoalTarget.x, 5.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, _camGoalTarget.y, 5.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, _camGoalTarget.z, 5.5, dt);
          if (
            camera.position.distanceTo(_camGoalPos) < 0.05 &&
            controls.target.distanceTo(_camGoalTarget) < 0.05
          ) {
            cameraAnimating = false;
          } else {
            renderDirty = true;
          }
        }

        // Subtle live mechanical motion when auto-orbit / live motion is active
        if (autoOrbitRef.current) {
          minuteHand.rotation.z = -elapsed * 0.25;
          const rippleScale = 1 + ((elapsed * 0.65) % 1.4);
          fRippleRing.scale.set(rippleScale, rippleScale, 1);
          (fRippleRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0.08, 0.85 - ((elapsed * 0.65) % 1.4) * 0.55);

          orbitPivot.rotation.y = elapsed * 0.45;
          thrusterGlow.scale.y = 0.88 + Math.sin(elapsed * 8) * 0.14;
          earthGlobe.rotation.y = elapsed * 0.28;
          moonPivot.rotation.y = elapsed * 0.62;
          renderDirty = true;
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || autoOrbitRef.current || cameraAnimating)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlStart = () => {
      cameraAnimating = false;
    };
    const onControlChange = () => {
      if (!renderBusy) requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    // Raycaster for interactive building inspection + real DB stats
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const buildMetric = (key?: string): string | undefined => {
      const snap = dbRef.current;
      if (!snap || !key) return undefined;
      if (key === 'students') {
        const activeCount = snap.students.filter((s) => s.status === 'Active').length;
        return `${activeCount} Active Students · ${snap.classes.length} Classes`;
      }
      if (key === 'library') {
        const titles = (snap.libraryBooks || []).length;
        const issued = (snap.libraryIssues || []).filter((i) => i.status === 'Issued').length;
        return `${titles} Catalog Books · ${issued} Currently Issued`;
      }
      if (key === 'exams') {
        return `${snap.exams.length} Scheduled Exams · ${snap.classes.length} Programs`;
      }
      if (key === 'results') {
        return `${snap.results.length} Result Records · ${(snap.homeworkAssignments || []).length} LMS Tasks`;
      }
      if (key === 'transport') {
        const routes = (snap.transportRoutes || []).length;
        return `${routes} Fleet Routes Configured`;
      }
      if (key === 'events') {
        return `${(snap.academicEvents || []).length} Scheduled Campus Events`;
      }
      if (key === 'homework') {
        return `${(snap.homeworkAssignments || []).length} Active STEM/LMS Assignments`;
      }
      return undefined;
    };

    const onCanvasClick = (ev: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _rayMouse.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      _rayMouse.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_rayMouse, camera);
      const hits = raycaster.intersectObjects(interactables, false);
      if (hits.length > 0 && hits[0].object.userData.inspect) {
        const info = hits[0].object.userData.inspect as { partName: string; description: string; metricKey?: string };
        setInspected({
          partName: info.partName,
          description: info.description,
          metric: buildMetric(info.metricKey),
        });
      } else {
        setInspected(null);
      }
    };
    renderer.domElement.addEventListener('click', onCanvasClick);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 560;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    applyWorldState(worldRef.current);
    applyFinishState(finishRef.current);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      renderer.domElement.removeEventListener('click', onCanvasClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      controls.dispose();
      courtyardTex.dispose();
      facadeWinTex.dispose();
      courtTex.dispose();
      archSignTex.dispose();
      globeTex.dispose();
      shadowTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [academyName]);

  const currentWorldMeta = WORLD_META[world];
  const worldLabel = (w: WorldPreset) => (w === 'campus' ? `${academyName} Main Campus` : WORLD_META[w].label);

  return (
    <div className="space-y-4">
      <div className="relative h-[calc(100vh-11.5rem)] min-h-[540px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 shadow-lg">
        {/* Isolated WebGL canvas mount point */}
        <div
          ref={mountRef}
          data-testid="campus-3d-canvas-container"
          data-world={world}
          data-lighting={lighting}
          className="h-full w-full"
        />

        {webglUnavailable && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 px-6 text-center text-white">
            <Box className="h-10 w-10 text-sky-400" />
            <h2 className="mt-3 text-base font-bold">3D WebGL Renderer Unavailable</h2>
            <p className="mt-1 max-w-md text-xs text-slate-300">
              Hardware or software WebGL acceleration is disabled in this browser window. Enable WebGL to explore the 3D Campus.
            </p>
          </div>
        )}

        {/* Top-Left Minimal Static Title Overlay (No backdrop-blur over WebGL) */}
        <div className="pointer-events-none absolute top-4 left-4 z-10 max-w-sm rounded-xl border border-sky-300/30 bg-slate-900/95 px-4 py-2.5 text-white shadow-xl">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Sparkles className="h-3.5 w-3.5 text-amber-300 shrink-0" />
            <span>{worldLabel(world)}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-200">{currentWorldMeta.subtitle}</p>
          <p className="mt-1 text-[10px] font-medium text-sky-200">
            Drag to orbit · Scroll to zoom · Click any building to inspect live campus metrics
          </p>
        </div>

        {/* Inspected 3D Part Readout (only appears on click) */}
        {inspected && (
          <div className="pointer-events-auto absolute top-4 right-4 z-10 max-w-xs rounded-xl border border-amber-300/40 bg-slate-900/95 px-4 py-3 text-white shadow-lg">
            <div className="text-xs font-bold text-amber-300">{inspected.partName}</div>
            <p className="mt-1 text-[11px] text-slate-200">{inspected.description}</p>
            {inspected.metric && (
              <div className="mt-2 rounded-lg border border-sky-400/30 bg-sky-950/60 px-2.5 py-1.5 font-mono-num text-[11px] font-semibold text-sky-200">
                {inspected.metric}
              </div>
            )}
            <button
              type="button"
              onClick={() => setInspected(null)}
              className="mt-2 text-[11px] font-semibold text-sky-300 hover:underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Collapsible Unified Bottom Control Dock (Zero Viewport Center Occlusion, No backdrop-blur) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex flex-col items-center px-3">
          <button
            type="button"
            onClick={() => setDockOpen((v) => !v)}
            className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-slate-900/92 px-3 py-1 text-[11px] font-semibold text-slate-100 shadow-md hover:bg-slate-800 whitespace-nowrap"
          >
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
            {dockOpen ? 'Hide Controls' : 'Show Controls'}
          </button>

          {dockOpen && (
            <div className="pointer-events-auto flex w-full max-w-[1040px] flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-white/15 bg-slate-900/92 px-4 py-2.5 text-white shadow-xl">
              {/* 3D World Selector */}
              <div className="flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-0.5">
                  {(Object.keys(WORLD_META) as WorldPreset[]).map((wKey) => (
                    <button
                      key={wKey}
                      type="button"
                      data-testid={`world-btn-${wKey}`}
                      onClick={() => {
                        setWorld(wKey);
                        setInspected(null);
                        sceneCtrlRef.current?.applyWorld(wKey);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        world === wKey ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {worldLabel(wKey)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Camera Presets */}
              <div className="flex items-center gap-1.5">
                <Eye className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-0.5">
                  {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((cKey) => (
                    <button
                      key={cKey}
                      type="button"
                      onClick={() => {
                        setCameraPreset(cKey);
                        sceneCtrlRef.current?.moveCamera(cKey);
                      }}
                      className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        cameraPreset === cKey ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {CAMERA_PRESETS[cKey].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Time of Day Lighting */}
              <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-0.5">
                {(Object.keys(LIGHTING_PRESETS) as LightingPreset[]).map((lKey) => (
                  <button
                    key={lKey}
                    type="button"
                    data-testid={`lighting-btn-${lKey}`}
                    onClick={() => {
                      setLighting(lKey);
                      sceneCtrlRef.current?.applyLighting(lKey);
                    }}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      lighting === lKey ? 'bg-indigo-600 text-white' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {lKey === 'daylight' ? (
                      <Sun className="h-3 w-3" />
                    ) : lKey === 'sunset' ? (
                      <Sunset className="h-3 w-3" />
                    ) : (
                      <Moon className="h-3 w-3" />
                    )}
                    {LIGHTING_PRESETS[lKey].label}
                  </button>
                ))}
              </div>

              {/* Architectural Finish + Auto-Orbit */}
              <div className="flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                <div className="flex items-center gap-1">
                  {(Object.keys(FINISH_COLORS) as FinishPreset[]).map((fKey) => (
                    <button
                      key={fKey}
                      type="button"
                      onClick={() => {
                        setFinish(fKey);
                        sceneCtrlRef.current?.applyFinish(fKey);
                      }}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        finish === fKey
                          ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                          : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      {FINISH_COLORS[fKey].label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="auto-orbit-toggle"
                  onClick={() => {
                    const next = !autoOrbit;
                    setAutoOrbit(next);
                    sceneCtrlRef.current?.setAutoOrbitMode(next);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                    autoOrbit
                      ? 'border-sky-400 bg-sky-600/30 text-sky-100'
                      : 'border-slate-700 bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {autoOrbit ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {autoOrbit ? 'Tour On' : 'Tour Off'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
