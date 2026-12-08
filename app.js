import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ============================================================================
// Escala física real: 1 mm = 0.015 unidades Three.js
// ============================================================================
const MM = 0.015;
const BOOK_TILT_DEG = 11;
const BOOK_TILT_RAD = THREE.MathUtils.degToRad(BOOK_TILT_DEG);

const SPECS = {
  hardcover: {
    subtitle: 'A5 153×215 mm · Lomo 20 mm · Bolígrafo Dorado 50×7 mm · CMYK 300 PPI',
    W: 153 * MM, // 2.295
    H: 215 * MM, // 3.225
    D: 22 * MM,  // 0.330
    coverT: 2.5 * MM,
    pageW: 148 * MM,
    pageH: 210 * MM,
    pageD: 17.0 * MM
  },
  wireo: {
    subtitle: 'A5 153×215 mm · Doble Anillo Wire-O · Bolígrafo Dorado 50×7 mm · CMYK 300 PPI',
    W: 153 * MM,
    H: 215 * MM,
    D: 20 * MM,  // 0.300
    coverT: 2.2 * MM,
    pageW: 142 * MM,
    pageH: 210 * MM,
    pageD: 15.0 * MM
  },
  pen: {
    subtitle: 'Bolígrafo Ejecutivo 142×10.8 mm · Grabado Dorado 50×7 mm · Clip 25×4 mm',
    L: 142 * MM, // 2.130
    R: 5.4 * MM  // 0.081 (diámetro 10.8 mm)
  }
};

// ============================================================================
// Estado global de la aplicación
// ============================================================================
const state = {
  product: 'hardcover', // 'hardcover' | 'wireo' | 'pen'
  view: 'studio',       // 'studio' | 'front' | 'interior' | 'back' | 'spine' | 'pen'
  lighting: 'studio',   // 'studio' | 'dramatic' | 'soft'
  openAngleDeg: 0,      // 0 .. 145
  penClicked: false,
  autoRotate: true,
  uiHidden: false
};

// ============================================================================
// Referencias DOM
// ============================================================================
const canvas = document.getElementById('webgl-canvas');
const loadingScreen = document.getElementById('loading-screen');
const loadingStatus = document.getElementById('loading-status');
const loadingBarFill = document.getElementById('loading-bar-fill');
const loadingError = document.getElementById('loading-error');
const uiLayer = document.getElementById('ui-layer');
const btnShowUI = document.getElementById('btn-show-ui');
const btnHideUI = document.getElementById('btn-hide-ui');
const btnCapture = document.getElementById('btn-capture');
const productSubtitle = document.getElementById('product-subtitle');
const controlDock = document.getElementById('control-dock');
const btnMobileControls = document.getElementById('btn-mobile-controls');
const mobileControlsLabel = document.getElementById('mobile-controls-label');
const interactionHint = document.getElementById('interaction-hint');
const sliderOpen = document.getElementById('slider-open');
const openValue = document.getElementById('open-value');
const openControlWrap = document.getElementById('open-control-wrap');
const btnPenClick = document.getElementById('btn-pen-click');
const penClickLabel = document.getElementById('pen-click-label');
const btnAutoRotate = document.getElementById('btn-autorotate');

const productButtons = Array.from(document.querySelectorAll('[data-product]'));
const viewButtons = Array.from(document.querySelectorAll('[data-view]'));
const lightButtons = Array.from(document.querySelectorAll('[data-light]'));

// ============================================================================
// Renderer, Escena y Cámara
// ============================================================================
function isMobileViewport() {
  return window.innerWidth <= 768;
}

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobileViewport() ? 1.75 : 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  38,
  window.innerWidth / Math.max(window.innerHeight, 1),
  0.05,
  60
);
camera.position.set(1.65, 2.35, 5.45);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.065;
controls.rotateSpeed = 0.78;
controls.zoomSpeed = 0.9;
controls.enablePan = false;
controls.touches = {
  ONE: THREE.TOUCH.ROTATE,
  TWO: THREE.TOUCH.DOLLY_ROTATE
};
controls.minDistance = 1.05;
controls.maxDistance = 16;
controls.maxPolarAngle = Math.PI * 0.492; // Evita sumergirse bajo el suelo de estudio
controls.autoRotate = true;
controls.autoRotateSpeed = 0.55;
controls.target.set(0.12, 1.48, 0.05);

// ============================================================================
// Environment Map sintético HDR con PMREMGenerator (6 softboxes de estudio)
// ============================================================================
function buildStudioEnvironment(targetRenderer) {
  const pmrem = new THREE.PMREMGenerator(targetRenderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x041020);

  const addSoftbox = (color, intensity, position, scale, lookAt = [0, 0, 0]) => {
    const geo = new THREE.PlaneGeometry(scale[0], scale[1]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(position[0], position[1], position[2]);
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    envScene.add(mesh);
    return { geo, mat };
  };

  const disposables = [
    // 1. Difusor frontal-superior amplio blanco cálido
    addSoftbox('#fff6e5', 3.8, [0, 7.2, 1.8], [13, 9.5]),
    // 2. Key light cálido (izquierda-arriba-frente)
    addSoftbox('#fff3e2', 4.8, [-5.8, 4.4, 5.8], [5.6, 5.2]),
    // 3. Rim light cian/teal para perfilar lomo y metal
    addSoftbox('#7cd6ea', 3.6, [6.2, 3.0, -5.2], [3.6, 5.4]),
    // 4. Panel lateral dorado suave para reflejos cálidos continuos en el bolígrafo
    addSoftbox('#ffe8be', 3.2, [6.4, 3.0, 4.6], [7.0, 5.2]),
    // 5. Kicker trasero cálido para contraportada y clip dorado
    addSoftbox('#ffeed4', 2.5, [-2.8, 2.8, -6.4], [6.2, 4.2]),
    // 6. Rebote inferior azul marino corporativo
    addSoftbox('#0a2240', 1.5, [0, -5.5, 0], [14, 14])
  ];

  const envRT = pmrem.fromScene(envScene, 0.04);
  disposables.forEach(({ geo, mat }) => {
    geo.dispose();
    mat.dispose();
  });
  pmrem.dispose();
  return envRT.texture;
}

scene.environment = buildStudioEnvironment(renderer);

// ============================================================================
// Luces reales del estudio + Presets de iluminación
// ============================================================================
const hemiLight = new THREE.HemisphereLight(0xc8dcf8, 0x07192f, 0.55);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.45);
keyLight.position.set(-4.2, 6.4, 5.2);
keyLight.castShadow = true;
const initialShadowSize = isMobileViewport() ? 1024 : 2048;
keyLight.shadow.mapSize.set(initialShadowSize, initialShadowSize);
keyLight.shadow.camera.near = 1.0;
keyLight.shadow.camera.far = 18.0;
keyLight.shadow.camera.left = -4.2;
keyLight.shadow.camera.right = 4.2;
keyLight.shadow.camera.top = 4.2;
keyLight.shadow.camera.bottom = -4.2;
keyLight.shadow.bias = -0.0003;
keyLight.shadow.normalBias = 0.015;
keyLight.shadow.radius = 4;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x7ed4e6, 1.55);
rimLight.position.set(4.8, 3.6, -4.4);
scene.add(rimLight);

const fillLight = new THREE.DirectionalLight(0xb5d3f6, 0.95);
fillLight.position.set(3.2, 1.2, 4.8);
scene.add(fillLight);

const backFillLight = new THREE.DirectionalLight(0x9dc0ea, 0.85);
backFillLight.position.set(-2.5, 2.2, -5.0);
scene.add(backFillLight);

const penSpotLight = new THREE.SpotLight(0xffe7ba, 2.2, 9.5, Math.PI / 4, 0.85, 1.2);
penSpotLight.position.set(1.9, 2.35, 2.6);
scene.add(penSpotLight);

const LIGHTING_PRESETS = {
  studio: {
    exposure: 1.15,
    hemiIntensity: 0.55,
    keyColor: 0xfff4e6,
    keyIntensity: 2.45,
    keyPos: [-4.2, 6.4, 5.2],
    rimColor: 0x7ed4e6,
    rimIntensity: 1.55,
    fillIntensity: 0.95,
    backFillIntensity: 0.85,
    penSpotIntensity: 2.2
  },
  dramatic: {
    exposure: 1.06,
    hemiIntensity: 0.28,
    keyColor: 0xffebd6,
    keyIntensity: 3.35,
    keyPos: [-5.4, 5.8, 3.4],
    rimColor: 0x58d8f5,
    rimIntensity: 2.35,
    fillIntensity: 0.42,
    backFillIntensity: 0.58,
    penSpotIntensity: 3.0
  },
  soft: {
    exposure: 1.24,
    hemiIntensity: 0.88,
    keyColor: 0xffffff,
    keyIntensity: 1.75,
    keyPos: [-2.8, 7.2, 6.0],
    rimColor: 0x9de0ee,
    rimIntensity: 1.05,
    fillIntensity: 1.35,
    backFillIntensity: 1.15,
    penSpotIntensity: 1.55
  }
};

function applyLightingPreset(presetKey) {
  const p = LIGHTING_PRESETS[presetKey] || LIGHTING_PRESETS.studio;
  renderer.toneMappingExposure = p.exposure;
  hemiLight.intensity = p.hemiIntensity;
  keyLight.color.setHex(p.keyColor);
  keyLight.intensity = p.keyIntensity;
  keyLight.position.set(...p.keyPos);
  rimLight.color.setHex(p.rimColor);
  rimLight.intensity = p.rimIntensity;
  fillLight.intensity = p.fillIntensity;
  backFillLight.intensity = p.backFillIntensity;
  penSpotLight.intensity = p.penSpotIntensity;
}

// ============================================================================
// Texturas PBR Procedimentales generadas por <canvas>
// ============================================================================
function createCanvas(width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/**
 * 1. Micro-textura de papel/cartoné laminado mate (bump + roughness)
 */
function createPaperGrainTextures() {
  const size = 512;
  const bumpCanvas = createCanvas(size, size);
  const roughCanvas = createCanvas(size, size);
  const bCtx = bumpCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');

  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const grain = (rand() - 0.5) * 26;
      const weave = Math.sin(x * 0.45) * Math.cos(y * 0.45) * 8;
      const bVal = THREE.MathUtils.clamp(128 + grain + weave, 0, 255);
      const rVal = THREE.MathUtils.clamp(122 + grain * 0.7 - weave * 0.4, 80, 175);

      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2.2, 3.0);
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.2, 3.0);
  roughnessMap.anisotropy = maxAnisotropy;

  return { bumpMap, roughnessMap };
}

/**
 * 2. Cantos de cientos de hojas apiladas color crema marfil
 */
function createPageEdgesTexture(horizontal = false) {
  const size = 512;
  const c = createCanvas(size, size);
  const bumpC = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const bCtx = bumpC.getContext('2d');

  ctx.fillStyle = '#f6f1e7';
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#888888';
  bCtx.fillRect(0, 0, size, size);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const lines = 180;
  for (let i = 0; i < lines; i++) {
    const pos = (i / lines) * size + (rand() - 0.5) * 1.4;
    const tone = rand();
    ctx.strokeStyle = tone > 0.65 ? '#d8ccb7' : tone > 0.3 ? '#e5dccb' : '#fbf8f2';
    ctx.lineWidth = 0.8 + rand() * 1.2;

    bCtx.strokeStyle = tone > 0.5 ? '#5c5c5c' : '#b2b2b2';
    bCtx.lineWidth = ctx.lineWidth;

    ctx.beginPath();
    bCtx.beginPath();
    if (horizontal) {
      ctx.moveTo(0, pos);
      ctx.lineTo(size, pos);
      bCtx.moveTo(0, pos);
      bCtx.lineTo(size, pos);
    } else {
      ctx.moveTo(pos, 0);
      ctx.lineTo(pos, size);
      bCtx.moveTo(pos, 0);
      bCtx.lineTo(pos, size);
    }
    ctx.stroke();
    bCtx.stroke();
  }

  // Sombreado sutil en los bordes cerca de las tapas
  const grad = horizontal
    ? ctx.createLinearGradient(0, 0, 0, size)
    : ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, 'rgba(8, 25, 48, 0.14)');
  grad.addColorStop(0.08, 'rgba(8, 25, 48, 0.0)');
  grad.addColorStop(0.92, 'rgba(8, 25, 48, 0.0)');
  grad.addColorStop(1, 'rgba(8, 25, 48, 0.14)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpC);
  bumpMap.anisotropy = maxAnisotropy;

  return { map, bumpMap };
}

/**
 * 3. Página interior corporativa de agenda ("CORO · 500 AÑOS")
 */
function createInnerPageTexture() {
  const w = 1024;
  const h = 1440;
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');

  // Papel crema suave
  const paperGrad = ctx.createLinearGradient(0, 0, w, 0);
  paperGrad.addColorStop(0, '#eee7d9');
  paperGrad.addColorStop(0.06, '#f9f5ec');
  paperGrad.addColorStop(0.96, '#faf7f0');
  paperGrad.addColorStop(1, '#f1eadc');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, w, h);

  // Marca de agua muy sutil al centro
  ctx.save();
  ctx.translate(w * 0.52, h * 0.53);
  ctx.fillStyle = 'rgba(8, 35, 63, 0.04)';
  ctx.font = '700 132px Unbounded, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CORO', 0, 0);
  ctx.font = '600 42px Figtree, sans-serif';
  ctx.fillText('500 AÑOS', 0, 56);
  ctx.restore();

  // Encabezado minimalista
  ctx.fillStyle = '#08233f';
  ctx.font = '700 26px Figtree, sans-serif';
  ctx.fillText('CORO · 500 AÑOS', 104, 118);

  ctx.fillStyle = '#e88b2e';
  ctx.fillRect(104, 134, 72, 4);

  ctx.fillStyle = 'rgba(8, 35, 63, 0.45)';
  ctx.font = '500 20px Figtree, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('FECHA:  ____ / ____ / ______', w - 92, 118);
  ctx.textAlign = 'left';

  // Línea horizontal superior
  ctx.strokeStyle = 'rgba(8, 35, 63, 0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, 166);
  ctx.lineTo(w - 86, 166);
  ctx.stroke();

  // Margen vertical
  ctx.strokeStyle = 'rgba(45, 159, 184, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(156, 166);
  ctx.lineTo(156, h - 104);
  ctx.stroke();

  // Renglones finos gris cálido
  ctx.strokeStyle = 'rgba(120, 110, 95, 0.24)';
  ctx.lineWidth = 1.2;
  for (let y = 228; y <= h - 120; y += 52) {
    ctx.beginPath();
    ctx.moveTo(96, y);
    ctx.lineTo(w - 86, y);
    ctx.stroke();
  }

  // Pie de página discreto
  ctx.fillStyle = 'rgba(8, 35, 63, 0.36)';
  ctx.font = '500 17px Figtree, sans-serif';
  ctx.fillText('QUINTO CENTENARIO DE LA CIUDAD · SANTA ANA DE CORO', 104, h - 56);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * 4. Micro-grano metálico anodizado satinado para cuerpo del bolígrafo
 */
function createAnodizedMetalTexture() {
  const size = 512;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);

  let seed = 8899;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    const streak = (rand() - 0.5) * 14;
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const micro = (rand() - 0.5) * 18;
      const v = THREE.MathUtils.clamp(128 + streak + micro, 0, 255);
      img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = v;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * 5. Micro-textura táctil de agarre (grip suave) para zona inferior del bolígrafo
 */
function createGripTexture() {
  const size = 256;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');

  ctx.fillStyle = '#787878';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#b4b4b4';
  const step = 8;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const offset = ((y / step) % 2) * (step * 0.5);
      ctx.beginPath();
      ctx.arc((x + offset) % size, y + step * 0.5, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 5);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

/**
 * 6. Texturas procedurales PBR de oro champán cepillado (map + roughnessMap + bumpMap)
 */
function createBrushedGoldTextures() {
  const size = 512;
  const mapCanvas = createCanvas(size, size);
  const roughCanvas = createCanvas(size, size);
  const bumpCanvas = createCanvas(size, size);

  const mCtx = mapCanvas.getContext('2d');
  const rCtx = roughCanvas.getContext('2d');
  const bCtx = bumpCanvas.getContext('2d');

  const mImg = mCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  let seed = 7751;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Paleta oro cálido brillante de alto contraste: #d9a441 -> #f2c964 -> #fff0b5
  const darkGold = [217, 164, 65];
  const midGold = [242, 201, 100];
  const brightGold = [255, 240, 181];

  const rowBase = new Float32Array(size);
  const rowPhase = new Float32Array(size);
  const rowFreq = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    rowBase[y] = rand();
    rowPhase[y] = rand() * Math.PI * 2;
    rowFreq[y] = 0.025 + rand() * 0.055;
  }

  for (let y = 0; y < size; y++) {
    const base = rowBase[y];
    const phase = rowPhase[y];
    const freq = rowFreq[y];
    const fineBand = Math.sin(y * 0.72) * 0.08 + Math.sin(y * 1.93) * 0.05;

    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const streakWave = Math.sin(x * freq + phase) * 0.16 + Math.sin(x * freq * 0.37 - phase) * 0.09;
      const micro = (rand() - 0.5) * 0.14;
      const t = THREE.MathUtils.clamp(base * 0.72 + 0.14 + fineBand + streakWave + micro, 0, 1);

      let r, g, b;
      if (t < 0.5) {
        const k = t * 2;
        r = THREE.MathUtils.lerp(darkGold[0], midGold[0], k);
        g = THREE.MathUtils.lerp(darkGold[1], midGold[1], k);
        b = THREE.MathUtils.lerp(darkGold[2], midGold[2], k);
      } else {
        const k = (t - 0.5) * 2;
        r = THREE.MathUtils.lerp(midGold[0], brightGold[0], k);
        g = THREE.MathUtils.lerp(midGold[1], brightGold[1], k);
        b = THREE.MathUtils.lerp(midGold[2], brightGold[2], k);
      }

      const grain = (rand() - 0.5) * 8;
      mImg.data[idx] = THREE.MathUtils.clamp(Math.round(r + grain), 0, 255);
      mImg.data[idx + 1] = THREE.MathUtils.clamp(Math.round(g + grain * 0.85), 0, 255);
      mImg.data[idx + 2] = THREE.MathUtils.clamp(Math.round(b + grain * 0.65), 0, 255);
      mImg.data[idx + 3] = 255;

      // Roughness en rango 0.14..0.30 (estrías más pulidas en 0.14, micro-surcos en 0.30)
      const roughNorm = THREE.MathUtils.clamp(0.14 + (1 - t) * 0.16 + (rand() - 0.5) * 0.02, 0.14, 0.30);
      const roughVal = Math.round(roughNorm * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      // Bump de grano metálico cepillado fino
      const bumpVal = THREE.MathUtils.clamp(Math.round(128 + (t - 0.5) * 96 + (rand() - 0.5) * 20), 0, 255);
      bImg.data[idx] = bImg.data[idx + 1] = bImg.data[idx + 2] = bumpVal;
      bImg.data[idx + 3] = 255;
    }
  }

  mCtx.putImageData(mImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { map, roughnessMap, bumpMap };
}

/**
 * 7. Extractor de alphaMap, heightMap biselado y normalMap tangente Sobel desde máscara RGBA
 */
function createGoldFoilMapsFromMask(rgbaTexture) {
  const img = rgbaTexture.image;
  const w = img.width;
  const h = img.height;

  const srcCanvas = createCanvas(w, h);
  const srcCtx = srcCanvas.getContext('2d');
  srcCtx.drawImage(img, 0, 0, w, h);
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  // CRÍTICO en Three.js: alphaMap lee canal G -> blanco puro (255,255,255) * alpha sobre negro (0,0,0)
  const alphaCanvas = createCanvas(w, h);
  const alphaCtx = alphaCanvas.getContext('2d');
  const alphaImg = alphaCtx.createImageData(w, h);

  for (let i = 0; i < w * h; i++) {
    const a = srcData[i * 4 + 3];
    const idx = i * 4;
    alphaImg.data[idx] = a;
    alphaImg.data[idx + 1] = a;
    alphaImg.data[idx + 2] = a;
    alphaImg.data[idx + 3] = 255;
  }
  alphaCtx.putImageData(alphaImg, 0, 0);

  // Resolución optimizada para cálculo rápido de campo de altura biselado y normalMap Sobel
  const nw = w > 1200 ? 1024 : 768;
  const nh = Math.max(32, Math.round((h * nw) / w));

  const sharpCanvas = createCanvas(nw, nh);
  const sharpCtx = sharpCanvas.getContext('2d');
  sharpCtx.drawImage(alphaCanvas, 0, 0, nw, nh);
  const sharpData = sharpCtx.getImageData(0, 0, nw, nh).data;

  const blurCanvas = createCanvas(nw, nh);
  const blurCtx = blurCanvas.getContext('2d');
  blurCtx.fillStyle = '#000000';
  blurCtx.fillRect(0, 0, nw, nh);
  blurCtx.filter = 'blur(3px)';
  blurCtx.drawImage(alphaCanvas, 0, 0, nw, nh);
  blurCtx.filter = 'none';
  const blurData = blurCtx.getImageData(0, 0, nw, nh).data;

  // Alpha suave expandido para sombra de contacto / hendidura bajo el relieve
  const shadowCanvas = createCanvas(nw, nh);
  const shadowCtx = shadowCanvas.getContext('2d');
  shadowCtx.fillStyle = '#000000';
  shadowCtx.fillRect(0, 0, nw, nh);
  shadowCtx.filter = 'blur(2.5px)';
  shadowCtx.drawImage(alphaCanvas, 0, 0, nw, nh);
  shadowCtx.filter = 'none';
  const shadowImg = shadowCtx.getImageData(0, 0, nw, nh);
  for (let i = 0; i < nw * nh; i++) {
    const idx = i * 4;
    const boosted = THREE.MathUtils.clamp(Math.round(shadowImg.data[idx] * 1.45), 0, 255);
    shadowImg.data[idx] = boosted;
    shadowImg.data[idx + 1] = boosted;
    shadowImg.data[idx + 2] = boosted;
    shadowImg.data[idx + 3] = 255;
  }
  shadowCtx.putImageData(shadowImg, 0, 0);

  // Campo de altura biselado: blur(3px) * máscara nítida + micro-grano cepillado horizontal
  const height = new Float32Array(nw * nh);
  const heightCanvas = createCanvas(nw, nh);
  const heightCtx = heightCanvas.getContext('2d');
  const heightImg = heightCtx.createImageData(nw, nh);

  let seed = 9317;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < nh; y++) {
    const rowStreak = (rand() - 0.5) * 0.055;
    for (let x = 0; x < nw; x++) {
      const p = y * nw + x;
      const idx = p * 4;
      const sharpNorm = sharpData[idx] / 255;
      const blurNorm = blurData[idx] / 255;
      const bevel = Math.pow(blurNorm, 0.85) * sharpNorm;
      const micro = (rowStreak + (rand() - 0.5) * 0.03) * bevel;
      const hVal = THREE.MathUtils.clamp(bevel + micro, 0, 1);

      height[p] = hVal;
      const g = Math.round(hVal * 255);
      heightImg.data[idx] = g;
      heightImg.data[idx + 1] = g;
      heightImg.data[idx + 2] = g;
      heightImg.data[idx + 3] = 255;
    }
  }
  heightCtx.putImageData(heightImg, 0, 0);

  // Normal map RGB tangente (operador Sobel dx, dy con strength = 5.5)
  const normalCanvas = createCanvas(nw, nh);
  const normalCtx = normalCanvas.getContext('2d');
  const normalImg = normalCtx.createImageData(nw, nh);
  const strength = 5.5;

  for (let y = 0; y < nh; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(nh - 1, y + 1);
    for (let x = 0; x < nw; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(nw - 1, x + 1);

      const tl = height[ym * nw + xm];
      const t = height[ym * nw + x];
      const tr = height[ym * nw + xp];
      const l = height[y * nw + xm];
      const r = height[y * nw + xp];
      const bl = height[yp * nw + xm];
      const b = height[yp * nw + x];
      const br = height[yp * nw + xp];

      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * nw + x) * 4;
      normalImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalImg.data[idx + 3] = 255;
    }
  }
  normalCtx.putImageData(normalImg, 0, 0);

  const alphaMap = new THREE.CanvasTexture(alphaCanvas);
  alphaMap.anisotropy = maxAnisotropy;
  alphaMap.generateMipmaps = true;
  alphaMap.minFilter = THREE.LinearMipmapLinearFilter;
  alphaMap.magFilter = THREE.LinearFilter;

  const shadowAlphaMap = new THREE.CanvasTexture(shadowCanvas);
  shadowAlphaMap.anisotropy = maxAnisotropy;
  shadowAlphaMap.generateMipmaps = true;
  shadowAlphaMap.minFilter = THREE.LinearMipmapLinearFilter;
  shadowAlphaMap.magFilter = THREE.LinearFilter;

  const heightMap = new THREE.CanvasTexture(heightCanvas);
  heightMap.colorSpace = THREE.NoColorSpace;
  heightMap.anisotropy = maxAnisotropy;
  heightMap.generateMipmaps = true;
  heightMap.minFilter = THREE.LinearMipmapLinearFilter;
  heightMap.magFilter = THREE.LinearFilter;

  const normalMap = new THREE.CanvasTexture(normalCanvas);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.anisotropy = maxAnisotropy;
  normalMap.generateMipmaps = true;
  normalMap.minFilter = THREE.LinearMipmapLinearFilter;
  normalMap.magFilter = THREE.LinearFilter;

  return { alphaMap, normalMap, heightMap, shadowAlphaMap };
}

/**
 * Cabezada tejida (headband azul/dorado) para extremos del lomo
 */
function createHeadbandTexture() {
  const c = createCanvas(256, 64);
  const ctx = c.getContext('2d');
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = (x / 16) % 2 === 0 ? '#0c2d52' : '#e0862b';
    ctx.fillRect(x, 0, 16, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  return tex;
}

/**
 * Máscara radial del suelo de estudio para fundirse sin borde duro
 */
function createFloorAlphaTexture() {
  const size = 512;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.08, size / 2, size / 2, size * 0.49);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.55, '#dcdcdc');
  g.addColorStop(0.82, '#555555');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/**
 * Textura de Contact AO (sombra de contacto suave bajo objetos)
 */
function createContactShadowTexture() {
  const size = 256;
  const c = createCanvas(size, size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.5);
  g.addColorStop(0, 'rgba(1, 5, 14, 0.72)');
  g.addColorStop(0.45, 'rgba(1, 6, 16, 0.36)');
  g.addColorStop(0.8, 'rgba(1, 6, 16, 0.08)');
  g.addColorStop(1, 'rgba(1, 6, 16, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

// ============================================================================
// Piso de estudio azul marino oscuro satinado
// ============================================================================
const floorAlphaTex = createFloorAlphaTexture();
const studioFloor = new THREE.Mesh(
  new THREE.CircleGeometry(14, 96),
  new THREE.MeshPhysicalMaterial({
    color: 0x051326,
    roughness: 0.36,
    metalness: 0.18,
    clearcoat: 0.3,
    clearcoatRoughness: 0.45,
    alphaMap: floorAlphaTex,
    transparent: true,
    depthWrite: true
  })
);
studioFloor.rotation.x = -Math.PI / 2;
studioFloor.position.y = 0;
studioFloor.receiveShadow = true;
scene.add(studioFloor);

const contactShadowTex = createContactShadowTexture();
function createContactPlane(width, depth, opacity = 0.85) {
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity,
      depthWrite: false
    })
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.0015;
  plane.renderOrder = 2;
  return plane;
}

// ============================================================================
// Helpers de Geometría 3D de alta precisión
// ============================================================================

/**
 * Lomo curvo sólido con espesor real y UVs exactos en la cara exterior:
 * u=0 en -Z (contraportada azul), u=1 en +Z (portada blanca)
 */
function createCurvedSpineGeometry(depthD, heightH, thickness, bulge, zSegments = 24, ySegments = 6) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const addGrid = (isOuter) => {
    const startIdx = positions.length / 3;
    for (let iy = 0; iy <= ySegments; iy++) {
      const v = iy / ySegments;
      const y = v * heightH;
      for (let iz = 0; iz <= zSegments; iz++) {
        const t = iz / zSegments;
        const z = -depthD / 2 + t * depthD;
        const curve = bulge * Math.sin(Math.PI * t);
        const x = isOuter ? -curve : -curve + thickness;
        positions.push(x, y, z);
        uvs.push(t, v);
      }
    }
    const stride = zSegments + 1;
    for (let iy = 0; iy < ySegments; iy++) {
      for (let iz = 0; iz < zSegments; iz++) {
        const a = startIdx + iy * stride + iz;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        if (isOuter) {
          indices.push(a, b, c, b, d, c);
        } else {
          indices.push(a, c, b, b, c, d);
        }
      }
    }
    return startIdx;
  };

  const outerStart = addGrid(true);
  const innerStart = addGrid(false);
  const stride = zSegments + 1;

  // Tapas superior e inferior (y = 0 y y = heightH)
  for (let iz = 0; iz < zSegments; iz++) {
    // Inferior (iy = 0, normal -Y)
    const o0 = outerStart + iz;
    const o1 = o0 + 1;
    const i0 = innerStart + iz;
    const i1 = i0 + 1;
    indices.push(o0, i0, o1, o1, i0, i1);

    // Superior (iy = ySegments, normal +Y)
    const ot0 = outerStart + ySegments * stride + iz;
    const ot1 = ot0 + 1;
    const it0 = innerStart + ySegments * stride + iz;
    const it1 = it0 + 1;
    indices.push(ot0, ot1, it0, ot1, it1, it0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Hoja flexible con curvatura suave parametrizable al abrir la agenda
 */
function createFlexibleLeafMesh(width, height, material) {
  const geo = new THREE.PlaneGeometry(width, height, 20, 4);
  // Desplazar pivote al borde izquierdo x = 0
  geo.translate(width / 2, 0, 0);
  const basePos = Float32Array.from(geo.attributes.position.array);
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  mesh.userData.updateCurl = (progress) => {
    const posAttr = geo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      const bx = basePos[i * 3];
      const by = basePos[i * 3 + 1];
      const t = bx / width; // 0 en lomo, 1 en borde exterior
      const arch = Math.sin(t * Math.PI) * 0.085 * progress;
      const tipLift = Math.pow(t, 1.8) * 0.045 * progress;
      posAttr.setXYZ(i, bx, by, arch + tipLift);
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
  };

  return mesh;
}

/**
 * Parche cilíndrico curvo exacto para impresión UV en el cuerpo del bolígrafo (50 × 7 mm)
 * Orientado en cara +Z; al rotar penPoseGroup.rotation.z = -PI/2 (punta a -X, pulsador a +X):
 *   -Y (abajo/punta, izquierda en pantalla) -> u = 0 ("500 AÑOS")
 *   +Y (arriba/clicker, derecha en pantalla) -> u = 1 ("CORO")
 *   -X (arriba en pantalla) -> v = 1 (parte superior de las letras)
 *   +X (abajo en pantalla)  -> v = 0 (base de las letras)
 */
function createPenBarrelPatchGeometry(radius, lengthY, arcAngle, segTheta = 28, segY = 4) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iy = 0; iy <= segY; iy++) {
    const yNorm = iy / segY; // 0 = abajo (-lengthY/2), 1 = arriba (+lengthY/2)
    const y = (yNorm - 0.5) * lengthY;
    const u = yNorm;
    for (let it = 0; it <= segTheta; it++) {
      const tNorm = it / segTheta; // 0 = -arc/2 (-X), 1 = +arc/2 (+X)
      const theta = (tNorm - 0.5) * arcAngle;
      const x = radius * Math.sin(theta);
      const z = radius * Math.cos(theta);
      positions.push(x, y, z);
      uvs.push(u, 1 - tNorm);
    }
  }

  const stride = segTheta + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let it = 0; it < segTheta; it++) {
      const a = iy * stride + it;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Placa frontal plana del clip (25 × 4 mm) orientada hacia -Z
 * UVs alineados con el barril: +Y (pulsador) -> u=1 ("CORO"), -Y (punta) -> u=0 ("500")
 * Mirando desde -Z con +Y arriba: izquierda es +X -> v=1, derecha es -X -> v=0
 */
function createPenClipPlaqueGeometry(widthX, heightY) {
  const geo = new THREE.PlaneGeometry(widthX, heightY);
  // PlaneGeometry mira hacia +Z por defecto; rotamos PI en Y para mirar hacia -Z
  geo.rotateY(Math.PI);

  const posAttr = geo.attributes.position;
  const uvAttr = geo.attributes.uv;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const u = y > 0 ? 1 : 0;
    const v = x > 0 ? 1 : 0;
    uvAttr.setXY(i, u, v);
  }
  uvAttr.needsUpdate = true;
  return geo;
}

// ============================================================================
// Carga de texturas PNG con seguimiento de progreso
// ============================================================================
const loadingManager = new THREE.LoadingManager();
loadingManager.onProgress = (_url, loaded, total) => {
  const pct = Math.round((loaded / Math.max(total, 1)) * 100);
  loadingBarFill.style.width = `${Math.max(12, pct)}%`;
  loadingStatus.textContent = `Cargando texturas de estudio (${loaded}/${total})…`;
};
loadingManager.onError = (url) => {
  loadingError.hidden = false;
  loadingError.textContent =
    `No se pudo cargar "${url}". Si abriste el archivo directamente con file://, ` +
    `inicia un servidor local (por ejemplo: npx serve .) o ábrelo en GitHub Pages.`;
};

const texLoader = new THREE.TextureLoader(loadingManager);

function loadColorTexture(path, colorSpace = THREE.SRGBColorSpace) {
  return new Promise((resolve, reject) => {
    texLoader.load(
      path,
      (tex) => {
        tex.colorSpace = colorSpace;
        tex.anisotropy = maxAnisotropy;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        resolve(tex);
      },
      undefined,
      (err) => reject(new Error(`Error cargando ${path}: ${err?.message || err}`))
    );
  });
}

// ============================================================================
// Construcción de modelos 3D
// ============================================================================
const stageGroup = new THREE.Group();
scene.add(stageGroup);

const hardcoverGroup = new THREE.Group();
const wireoGroup = new THREE.Group();
const penPoseGroup = new THREE.Group();
stageGroup.add(hardcoverGroup, wireoGroup, penPoseGroup);
penSpotLight.target = penPoseGroup;

const kitBookShadow = createContactPlane(3.25, 1.65, 0.86);
kitBookShadow.position.x = -0.34;
kitBookShadow.position.z = 0.08;
scene.add(kitBookShadow);

const kitPenShadow = createContactPlane(2.45, 0.55, 0.72);
kitPenShadow.position.set(1.32, 0.0015, 0.68);
kitPenShadow.rotation.z = 0.24;
scene.add(kitPenShadow);

const soloPenShadow = createContactPlane(2.05, 1.15, 0.54);
soloPenShadow.position.set(0, 0.0015, 0);
soloPenShadow.visible = false;
scene.add(soloPenShadow);

// Referencias animables
const animRefs = {
  hardcoverPivot: null,
  hardcoverLeafPivot: null,
  hardcoverLeafMesh: null,
  wireoPivot: null,
  wireoLeafPivot: null,
  wireoLeafMesh: null,
  penInner: null,
  penTipGroup: null,
  penClickerGroup: null
};

function createBookCoverMaterials(textures, pbr, clearcoat = 0.14, roughness = 0.44) {
  const mattePaperBase = {
    roughness,
    metalness: 0.03,
    bumpMap: pbr.paper.bumpMap,
    bumpScale: 0.0025,
    roughnessMap: pbr.paper.roughnessMap,
    clearcoat,
    clearcoatRoughness: 0.50
  };

  const innerPaperBase = {
    roughness,
    metalness: 0.03,
    bumpMap: pbr.paper.bumpMap,
    bumpScale: 0.0025,
    roughnessMap: pbr.paper.roughnessMap,
    clearcoat: 0.25,
    clearcoatRoughness: 0.45
  };

  return {
    mattePaperBase,
    frontMat: new THREE.MeshPhysicalMaterial({ ...mattePaperBase, map: textures.exteriorFront }),
    backMat: new THREE.MeshPhysicalMaterial({ ...mattePaperBase, map: textures.exteriorBack }),
    innerLeftMat: new THREE.MeshPhysicalMaterial({ ...innerPaperBase, map: textures.interiorLeft }),
    innerRightMat: new THREE.MeshPhysicalMaterial({ ...innerPaperBase, map: textures.interiorRight }),
    whiteEdgeMat: new THREE.MeshPhysicalMaterial({
      color: 0xf1f3f6,
      roughness: 0.5,
      metalness: 0.02,
      bumpMap: pbr.paper.bumpMap,
      bumpScale: 0.002
    }),
    navyEdgeMat: new THREE.MeshPhysicalMaterial({
      color: 0x08233f,
      roughness: 0.52,
      metalness: 0.02,
      bumpMap: pbr.paper.bumpMap,
      bumpScale: 0.002
    })
  };
}

// ============================================================================
// 1. Agenda Tapa Dura A5
// ============================================================================
function buildHardcoverBook(textures, pbr) {
  const { W, H, D, coverT, pageW, pageH, pageD } = SPECS.hardcover;

  const tiltPivot = new THREE.Group();
  // Elevamos exactamente lo necesario para que el canto inferior trasero toque y=0 limpiamente
  tiltPivot.position.set(-0.34, (D / 2) * Math.sin(BOOK_TILT_RAD) + 0.002, 0.06);
  tiltPivot.rotation.x = -BOOK_TILT_RAD;
  hardcoverGroup.add(tiltPivot);

  const {
    mattePaperBase,
    frontMat,
    backMat,
    innerLeftMat,
    innerRightMat,
    whiteEdgeMat,
    navyEdgeMat
  } = createBookCoverMaterials(textures, pbr, 0.14, 0.44);

  // Portada (+Z exterior, -Z interior izquierdo 500 AÑOS CORO)
  const frontCoverMesh = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, coverT),
    [whiteEdgeMat, whiteEdgeMat, whiteEdgeMat, whiteEdgeMat, frontMat, innerLeftMat]
  );
  frontCoverMesh.position.set(W / 2, H / 2, 0);
  frontCoverMesh.castShadow = true;
  frontCoverMesh.receiveShadow = true;

  const frontPivot = new THREE.Group();
  frontPivot.position.set(-W / 2, 0, D / 2 - coverT / 2);
  frontPivot.add(frontCoverMesh);
  tiltPivot.add(frontPivot);
  animRefs.hardcoverPivot = frontPivot;

  // Contraportada (-Z exterior azul marino, +Z interior derecho Cacique Manaure)
  const backCoverMesh = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, coverT),
    [navyEdgeMat, navyEdgeMat, navyEdgeMat, navyEdgeMat, innerRightMat, backMat]
  );
  backCoverMesh.position.set(0, H / 2, -D / 2 + coverT / 2);
  backCoverMesh.castShadow = true;
  backCoverMesh.receiveShadow = true;
  tiltPivot.add(backCoverMesh);

  // Lomo curvo realista (20 x 215 mm) con continuidad perfecta azul -> blanco
  const spineGeo = createCurvedSpineGeometry(D, H, coverT * 0.85, 0.052, 26, 6);
  const spineMat = new THREE.MeshPhysicalMaterial({
    ...mattePaperBase,
    map: textures.hardSpine
  });
  const spineMesh = new THREE.Mesh(spineGeo, spineMat);
  spineMesh.position.set(-W / 2, 0, 0);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  tiltPivot.add(spineMesh);

  // Surcos de hendido (french grooves) en bisagras del lomo
  const grooveMat = new THREE.MeshStandardMaterial({
    color: 0x06192e,
    roughness: 0.65,
    metalness: 0.05
  });
  const grooveWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xdbe1e8,
    roughness: 0.55
  });
  const grooveBack = new THREE.Mesh(new THREE.BoxGeometry(0.012, H - 0.01, 0.014), grooveMat);
  grooveBack.position.set(-W / 2 + 0.012, H / 2, -D / 2 + 0.018);
  const grooveFront = new THREE.Mesh(new THREE.BoxGeometry(0.012, H - 0.01, 0.014), grooveWhiteMat);
  grooveFront.position.set(-W / 2 + 0.012, H / 2, D / 2 - 0.018);
  tiltPivot.add(grooveBack, grooveFront);

  // Cabezadas tejidas (headbands superior e inferior)
  const headbandMat = new THREE.MeshStandardMaterial({
    map: pbr.headband,
    roughness: 0.72,
    metalness: 0.08,
    side: THREE.DoubleSide
  });
  const hbRadius = pageD * 0.48;
  const hbGeo = new THREE.CylinderGeometry(hbRadius, hbRadius, 0.022, 18, 1, true, Math.PI, Math.PI);
  const hbTop = new THREE.Mesh(hbGeo, headbandMat);
  hbTop.position.set(-W / 2 + 0.032, H / 2 + pageH / 2 - 0.004, 0);

  const hbBottom = new THREE.Mesh(hbGeo, headbandMat);
  hbBottom.position.set(-W / 2 + 0.032, H / 2 - pageH / 2 + 0.004, 0);
  tiltPivot.add(hbTop, hbBottom);

  // Bloque de hojas interiores (148 x 210 x 17 mm)
  const blockX = -W / 2 + 0.028 + pageW / 2;
  const edgeVertMat = new THREE.MeshStandardMaterial({
    map: pbr.edgesVert.map,
    bumpMap: pbr.edgesVert.bumpMap,
    bumpScale: 0.003,
    roughness: 0.82
  });
  const edgeHorizMat = new THREE.MeshStandardMaterial({
    map: pbr.edgesHoriz.map,
    bumpMap: pbr.edgesHoriz.bumpMap,
    bumpScale: 0.003,
    roughness: 0.82
  });
  const spineBlockMat = new THREE.MeshStandardMaterial({
    color: 0xe9e1d2,
    roughness: 0.9
  });

  const pageBlock = new THREE.Mesh(
    new THREE.BoxGeometry(pageW, pageH, pageD),
    [edgeVertMat, spineBlockMat, edgeHorizMat, edgeHorizMat, innerRightMat, edgeHorizMat]
  );
  pageBlock.position.set(blockX, H / 2, 0);
  pageBlock.castShadow = true;
  pageBlock.receiveShadow = true;
  tiltPivot.add(pageBlock);

  // Hoja flexible que acompaña la apertura
  const leafMat = new THREE.MeshStandardMaterial({
    map: pbr.innerPage,
    roughness: 0.85,
    side: THREE.DoubleSide
  });
  const leafMesh = createFlexibleLeafMesh(pageW, pageH, leafMat);
  const leafPivot = new THREE.Group();
  leafPivot.position.set(-W / 2 + 0.028, H / 2, pageD / 2 + 0.002);
  leafPivot.add(leafMesh);
  leafPivot.visible = false;
  tiltPivot.add(leafPivot);

  animRefs.hardcoverLeafPivot = leafPivot;
  animRefs.hardcoverLeafMesh = leafMesh;

  // Cinta marcadora de satén ámbar dorado saliendo del lomo inferior hasta apoyar en y=0
  const spineWorldX = -0.34 - W / 2 + 0.06;
  const ribbonCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(spineWorldX, 0.40, 0.04),
    new THREE.Vector3(spineWorldX + 0.02, 0.08, 0.12),
    new THREE.Vector3(spineWorldX + 0.08, 0.034, 0.28),
    new THREE.Vector3(spineWorldX + 0.20, 0.028, 0.56),
    new THREE.Vector3(spineWorldX + 0.36, 0.028, 0.88)
  ]);
  const ribbonGeo = new THREE.TubeGeometry(ribbonCurve, 44, 0.018, 6, false);
  // Aplanamos verticalmente el tubo para aspecto de cinta textil sin desplazar Z
  ribbonGeo.scale(1, 0.25, 1);
  const ribbonMat = new THREE.MeshPhysicalMaterial({
    color: 0xe88b2e,
    roughness: 0.36,
    metalness: 0.05,
    sheen: 0.85,
    sheenRoughness: 0.3,
    sheenColor: new THREE.Color(0xffd29a)
  });
  const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
  ribbonMesh.castShadow = true;
  ribbonMesh.receiveShadow = true;
  hardcoverGroup.add(ribbonMesh);
}

// ============================================================================
// 2. Agenda Anillada Wire-O A5
// ============================================================================
function buildWireOBook(textures, pbr) {
  const { W, H, D, coverT, pageW, pageH, pageD } = SPECS.wireo;

  const tiltPivot = new THREE.Group();
  tiltPivot.position.set(-0.34, (D / 2) * Math.sin(BOOK_TILT_RAD) + 0.002, 0.06);
  tiltPivot.rotation.x = -BOOK_TILT_RAD;
  wireoGroup.add(tiltPivot);

  const {
    frontMat,
    backMat,
    innerLeftMat,
    innerRightMat,
    whiteEdgeMat,
    navyEdgeMat
  } = createBookCoverMaterials(textures, pbr, 0.16, 0.42);

  // Tapa frontal anillada (+Z exterior, -Z interior izquierdo 500 AÑOS CORO)
  const frontCoverMesh = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, coverT),
    [whiteEdgeMat, whiteEdgeMat, whiteEdgeMat, whiteEdgeMat, frontMat, innerLeftMat]
  );
  frontCoverMesh.position.set(W / 2 - 0.04, H / 2, 0);
  frontCoverMesh.castShadow = true;
  frontCoverMesh.receiveShadow = true;

  const frontPivot = new THREE.Group();
  frontPivot.position.set(-W / 2 + 0.04, 0, D / 2 - coverT / 2);
  frontPivot.add(frontCoverMesh);
  tiltPivot.add(frontPivot);
  animRefs.wireoPivot = frontPivot;

  // Contraportada anillada (-Z exterior azul marino, +Z interior derecho Cacique Manaure)
  const backCoverMesh = new THREE.Mesh(
    new THREE.BoxGeometry(W, H, coverT),
    [navyEdgeMat, navyEdgeMat, navyEdgeMat, navyEdgeMat, innerRightMat, backMat]
  );
  backCoverMesh.position.set(0, H / 2, -D / 2 + coverT / 2);
  backCoverMesh.castShadow = true;
  backCoverMesh.receiveShadow = true;
  tiltPivot.add(backCoverMesh);

  // Bloque de hojas interiores
  const blockX = -W / 2 + 0.16 + pageW / 2;
  const edgeVertMat = new THREE.MeshStandardMaterial({
    map: pbr.edgesVert.map,
    bumpMap: pbr.edgesVert.bumpMap,
    bumpScale: 0.003,
    roughness: 0.82
  });
  const edgeHorizMat = new THREE.MeshStandardMaterial({
    map: pbr.edgesHoriz.map,
    bumpMap: pbr.edgesHoriz.bumpMap,
    bumpScale: 0.003,
    roughness: 0.82
  });

  const pageBlock = new THREE.Mesh(
    new THREE.BoxGeometry(pageW, pageH, pageD),
    [edgeVertMat, edgeVertMat, edgeHorizMat, edgeHorizMat, innerRightMat, edgeHorizMat]
  );
  pageBlock.position.set(blockX, H / 2, 0);
  pageBlock.castShadow = true;
  pageBlock.receiveShadow = true;
  tiltPivot.add(pageBlock);

  // Hoja flexible
  const leafMat = new THREE.MeshStandardMaterial({
    map: pbr.innerPage,
    roughness: 0.85,
    side: THREE.DoubleSide
  });
  const leafMesh = createFlexibleLeafMesh(pageW, pageH, leafMat);
  const leafPivot = new THREE.Group();
  leafPivot.position.set(-W / 2 + 0.16, H / 2, pageD / 2 + 0.002);
  leafPivot.add(leafMesh);
  leafPivot.visible = false;
  tiltPivot.add(leafPivot);

  animRefs.wireoLeafPivot = leafPivot;
  animRefs.wireoLeafMesh = leafMesh;

  // Anillado doble Wire-O (16 pares de aros + 16 perforaciones + barra espina)
  const wireMat = new THREE.MeshStandardMaterial({
    color: 0xcfd8e3,
    metalness: 0.94,
    roughness: 0.16
  });
  const holeMat = new THREE.MeshStandardMaterial({
    color: 0x050c16,
    roughness: 0.9,
    metalness: 0.1
  });

  const numPairs = 16;
  const spanY = H - 0.34;
  const wireTube = 0.013;
  const twinOffset = 0.022;
  const holeX = -W / 2 + 0.105;
  const holeZ = D / 2 - coverT / 2;
  const ringCenterX = -W / 2 - 0.030;
  const ringRadius = Math.hypot(holeX - ringCenterX, holeZ);

  // El toroide nace en el plano XY; rotamos PI/2 en X para que quede en el plano XZ
  // y enlace portada (+Z), hojas (z=0) y contraportada (-Z) rodeando el canto izquierdo (-X).
  const ringGeo = new THREE.TorusGeometry(ringRadius, wireTube, 14, 36);
  ringGeo.rotateX(Math.PI / 2);

  const holeGeo = new THREE.CylinderGeometry(0.036, 0.036, coverT + 0.003, 16);
  holeGeo.rotateX(Math.PI / 2);

  for (let i = 0; i < numPairs; i++) {
    const cy = 0.17 + (i / (numPairs - 1)) * spanY;

    // Aro doble (par superior + inferior)
    [-twinOffset, twinOffset].forEach((dy) => {
      const ring = new THREE.Mesh(ringGeo, wireMat);
      ring.position.set(ringCenterX, cy + dy, 0);
      ring.castShadow = true;
      ring.receiveShadow = true;
      tiltPivot.add(ring);
    });

    // Perforaciones visibles en tapa frontal (gira con portada) y contraportada
    const frontHole = new THREE.Mesh(holeGeo, holeMat);
    frontHole.position.set(0.105 - 0.04, cy, 0);
    frontPivot.add(frontHole);

    const backHole = new THREE.Mesh(holeGeo, holeMat);
    backHole.position.set(holeX, cy, -D / 2 + coverT / 2);
    tiltPivot.add(backHole);
  }

  // Varilla espina trasera que enlaza los aros Wire-O
  const spineRod = new THREE.Mesh(
    new THREE.CylinderGeometry(wireTube * 0.95, wireTube * 0.95, spanY + 0.06, 12),
    wireMat
  );
  spineRod.position.set(ringCenterX - ringRadius + 0.01, H / 2, 0);
  spineRod.castShadow = true;
  tiltPivot.add(spineRod);
}

// ============================================================================
// 3. Bolígrafo Ejecutivo Corporativo (142 mm × 10.8 mm) con Relieve Dorado 3D
// ============================================================================
function createEmbossedGoldMaterial(pbr, foilMaps) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffe494,
    map: pbr.brushedGold.map,
    alphaMap: foilMaps.alphaMap,
    transparent: true,
    alphaTest: 0.12,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    normalMap: foilMaps.normalMap,
    normalScale: new THREE.Vector2(2.2, 2.2),
    metalness: 0.72,
    roughness: 0.22,
    roughnessMap: pbr.brushedGold.roughnessMap,
    clearcoat: 0.9,
    clearcoatRoughness: 0.12,
    emissive: 0x6e4d12,
    emissiveIntensity: 0.34,
    envMapIntensity: 2.6
  });
}

function createEmbossedFlankMaterial(alphaMap) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xc99335,
    metalness: 0.80,
    roughness: 0.30,
    emissive: 0x3b2706,
    emissiveIntensity: 0.25,
    alphaMap,
    transparent: true,
    alphaTest: 0.18,
    depthWrite: true
  });
}

function createEmbossedShadowMaterial(shadowAlphaMap) {
  return new THREE.MeshBasicMaterial({
    color: 0x020912,
    alphaMap: shadowAlphaMap,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
}

function buildExecutivePen(textures, pbr) {
  const R = SPECS.pen.R; // 0.081 (5.4 mm)
  const barrelR = R;

  const penInner = new THREE.Group();
  penPoseGroup.add(penInner);
  animRefs.penInner = penInner;

  const goldHardwareMat = new THREE.MeshPhysicalMaterial({
    color: 0xf2cf7e,
    metalness: 0.82,
    roughness: 0.20,
    emissive: 0x332206,
    emissiveIntensity: 0.18,
    bumpMap: pbr.brushedGold.bumpMap,
    bumpScale: 0.0025,
    clearcoat: 0.45,
    envMapIntensity: 2.3
  });

  const steelTipMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.96,
    roughness: 0.12
  });

  const anodizedMat = new THREE.MeshPhysicalMaterial({
    color: 0x08233f,
    metalness: 0.42,
    roughness: 0.28,
    clearcoat: 0.7,
    clearcoatRoughness: 0.16,
    bumpMap: pbr.anodized,
    bumpScale: 0.0014
  });

  const gripMat = new THREE.MeshPhysicalMaterial({
    color: 0x071d36,
    metalness: 0.12,
    roughness: 0.64,
    bumpMap: pbr.grip,
    bumpScale: 0.0042
  });

  // Cuerpo superior anodizado (LatheGeometry 64 segs, uniforme en zona de impresión)
  // y: -0.345 .. +0.855 (80 mm)
  const barrelPoints = [
    new THREE.Vector2(R * 0.96, -0.345),
    new THREE.Vector2(R, -0.335),
    new THREE.Vector2(R, 0.58),
    new THREE.Vector2(R * 0.985, 0.74),
    new THREE.Vector2(R * 0.94, 0.855),
    new THREE.Vector2(0, 0.855)
  ];
  const barrelMesh = new THREE.Mesh(new THREE.LatheGeometry(barrelPoints, 64), anodizedMat);
  barrelMesh.castShadow = true;
  barrelMesh.receiveShadow = true;
  penInner.add(barrelMesh);

  // Relieve 3D físico multicapa dorado cepillado PBR sobre cuerpo (+Z) — 54 × 8.2 mm
  const bodyFoilMaps = createGoldFoilMapsFromMask(textures.penBodyGoldMask);
  const patchLengthY = 54 * MM; // 0.81 (proporción visual fiel a 1701:238 sobre cilindro)
  const arcAngle = 8.2 / 5.4;   // ~1.5185 rad (8.2 mm de arco sobre D=10.8 mm)

  const bodyShadowGeo = createPenBarrelPatchGeometry(
    barrelR + 0.0005,
    patchLengthY * 1.012,
    arcAngle * 1.028,
    30,
    4
  );
  const bodyShadowMesh = new THREE.Mesh(
    bodyShadowGeo,
    createEmbossedShadowMaterial(bodyFoilMaps.shadowAlphaMap)
  );
  bodyShadowMesh.position.y = 0.16 - 0.0012;
  penInner.add(bodyShadowMesh);

  const bodyFlankMat = createEmbossedFlankMaterial(bodyFoilMaps.alphaMap);
  const bodyTopMat = createEmbossedGoldMaterial(pbr, bodyFoilMaps);
  const bodyLayers = 5;
  for (let i = 0; i < bodyLayers; i++) {
    const t = i / (bodyLayers - 1);
    const layerR = barrelR + THREE.MathUtils.lerp(0.0014, 0.0068, t);
    const layerGeo = createPenBarrelPatchGeometry(layerR, patchLengthY, arcAngle, 30, 4);
    const layerMesh = new THREE.Mesh(
      layerGeo,
      i === bodyLayers - 1 ? bodyTopMat : bodyFlankMat
    );
    layerMesh.position.y = 0.16; // Centrado en cuerpo superior
    penInner.add(layerMesh);
  }

  // Anillo central oro champán cepillado (y: -0.390 .. -0.345)
  const centerRingPoints = [
    new THREE.Vector2(R * 0.99, -0.392),
    new THREE.Vector2(R * 1.028, -0.382),
    new THREE.Vector2(R * 1.028, -0.355),
    new THREE.Vector2(R * 0.99, -0.345)
  ];
  const centerRing = new THREE.Mesh(new THREE.LatheGeometry(centerRingPoints, 64), goldHardwareMat);
  centerRing.castShadow = true;
  penInner.add(centerRing);

  // Grip ergonómico inferior (y: -0.825 .. -0.392, 29 mm)
  const gripPoints = [
    new THREE.Vector2(R * 0.86, -0.825),
    new THREE.Vector2(R * 0.96, -0.78),
    new THREE.Vector2(R * 1.005, -0.60),
    new THREE.Vector2(R * 0.995, -0.392)
  ];
  const gripMesh = new THREE.Mesh(new THREE.LatheGeometry(gripPoints, 64), gripMat);
  gripMesh.castShadow = true;
  gripMesh.receiveShadow = true;
  penInner.add(gripMesh);

  // Dos aros metálicos finos decorativos oro champán en el grip
  [-0.74, -0.46].forEach((ringY) => {
    const rAt = ringY < -0.6 ? R * 0.975 : R * 1.006;
    const accent = new THREE.Mesh(
      new THREE.TorusGeometry(rAt, 0.0045, 10, 48),
      goldHardwareMat
    );
    accent.rotation.x = Math.PI / 2;
    accent.position.y = ringY;
    penInner.add(accent);
  });

  // Cono metálico oro champán de la punta (y: -1.065 .. -0.825, 16 mm)
  const conePoints = [
    new THREE.Vector2(0.015, -1.065),
    new THREE.Vector2(0.023, -1.055),
    new THREE.Vector2(R * 0.86, -0.825),
    new THREE.Vector2(0, -0.825)
  ];
  const coneMesh = new THREE.Mesh(new THREE.LatheGeometry(conePoints, 64), goldHardwareMat);
  coneMesh.castShadow = true;
  penInner.add(coneMesh);

  // Punta metálica retráctil con bolilla (sale -4 mm al accionar)
  const tipGroup = new THREE.Group();
  const nibBody = new THREE.Mesh(
    new THREE.CylinderGeometry(0.007, 0.014, 0.075, 24),
    steelTipMat
  );
  nibBody.position.y = -1.04;
  const ballTip = new THREE.Mesh(
    new THREE.SphereGeometry(0.0075, 16, 16),
    new THREE.MeshStandardMaterial({ color: 0xbfc8d4, metalness: 0.98, roughness: 0.08 })
  );
  ballTip.position.y = -1.078;
  tipGroup.add(nibBody, ballTip);
  penInner.add(tipGroup);
  animRefs.penTipGroup = tipGroup;

  // Corona superior oro champán + botón pulsador (clicker)
  const crownPoints = [
    new THREE.Vector2(R * 0.94, 0.855),
    new THREE.Vector2(R * 0.955, 0.875),
    new THREE.Vector2(R * 0.91, 0.955),
    new THREE.Vector2(0.044, 0.955)
  ];
  const crownMesh = new THREE.Mesh(new THREE.LatheGeometry(crownPoints, 64), goldHardwareMat);
  crownMesh.castShadow = true;
  penInner.add(crownMesh);

  const clickerGroup = new THREE.Group();
  const clickerPoints = [
    new THREE.Vector2(0.042, 0.93),
    new THREE.Vector2(0.046, 1.048),
    new THREE.Vector2(0.040, 1.065),
    new THREE.Vector2(0, 1.068)
  ];
  const clickerMesh = new THREE.Mesh(new THREE.LatheGeometry(clickerPoints, 48), goldHardwareMat);
  clickerMesh.castShadow = true;
  clickerGroup.add(clickerMesh);
  penInner.add(clickerGroup);
  animRefs.penClickerGroup = clickerGroup;

  // Clip ejecutivo oro champán en cara opuesta (-Z) + inserto azul marino + lámina dorada 25 × 4 mm
  const clipGroup = new THREE.Group();
  // Anillo base de sujeción bajo la corona
  const clipCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(R * 0.975, R * 0.975, 0.036, 48),
    goldHardwareMat
  );
  clipCollar.position.y = 0.872;
  clipGroup.add(clipCollar);

  // Brazo curvo desde collar hasta marco del clip
  const armCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.872, -R * 0.93),
    new THREE.Vector3(0, 0.855, -R - 0.042),
    new THREE.Vector3(0, 0.78, -R - 0.048),
    new THREE.Vector3(0, 0.25, -R - 0.038),
    new THREE.Vector3(0, 0.20, -R - 0.015)
  ]);
  const armGeo = new THREE.TubeGeometry(armCurve, 32, 0.012, 8, false);
  armGeo.scale(2.6, 1, 0.62);
  const armMesh = new THREE.Mesh(armGeo, goldHardwareMat);
  armMesh.castShadow = true;
  clipGroup.add(armMesh);

  // Marco metálico oro champán del clip
  const clipBarW = 4.5 * MM;
  const clipBarH = 26.2 * MM;
  const clipBar = new THREE.Mesh(
    new THREE.BoxGeometry(clipBarW, clipBarH, 0.016),
    goldHardwareMat
  );
  clipBar.position.set(0, 0.535, -R - 0.040);
  clipBar.castShadow = true;
  clipGroup.add(clipBar);

  // Cara azul marino anodizado satinado (#08233f) debajo del logo dorado en el clip
  const clipInlayGeo = new THREE.PlaneGeometry(4.08 * MM, 25.2 * MM);
  clipInlayGeo.rotateY(Math.PI);
  const clipInlayMesh = new THREE.Mesh(clipInlayGeo, anodizedMat);
  clipInlayMesh.position.set(0, 0.535, -R - 0.0484);
  clipGroup.add(clipInlayMesh);

  // Relieve 3D físico multicapa dorado cepillado PBR sobre clip (25 × 4 mm, +0.0055 de altura)
  const clipInlayZ = -R - 0.0484;
  const clipFoilMaps = createGoldFoilMapsFromMask(textures.penClipGoldMask);

  const clipShadowGeo = createPenClipPlaqueGeometry(4.12 * MM, 25.3 * MM);
  const clipShadowMesh = new THREE.Mesh(
    clipShadowGeo,
    createEmbossedShadowMaterial(clipFoilMaps.shadowAlphaMap)
  );
  clipShadowMesh.position.set(0, 0.535 - 0.0008, clipInlayZ - 0.0004);
  clipGroup.add(clipShadowMesh);

  const plaqueGeo = createPenClipPlaqueGeometry(4 * MM, 25 * MM);
  const clipFlankMat = createEmbossedFlankMaterial(clipFoilMaps.alphaMap);
  const clipTopMat = createEmbossedGoldMaterial(pbr, clipFoilMaps);
  const clipLayers = 5;
  for (let i = 0; i < clipLayers; i++) {
    const t = i / (clipLayers - 1);
    const zOffset = THREE.MathUtils.lerp(0.0012, 0.0055, t);
    const layerMesh = new THREE.Mesh(
      plaqueGeo,
      i === clipLayers - 1 ? clipTopMat : clipFlankMat
    );
    layerMesh.position.set(0, 0.535, clipInlayZ - zOffset);
    clipGroup.add(layerMesh);
  }

  penInner.add(clipGroup);
}

// ============================================================================
// Transiciones de cámara, producto, apertura y bolígrafo
// ============================================================================
const cameraAnim = {
  active: false,
  startPos: new THREE.Vector3(),
  endPos: new THREE.Vector3(),
  startTarget: new THREE.Vector3(),
  endTarget: new THREE.Vector3(),
  progress: 1,
  duration: 0.82
};

const poseAnim = {
  openRad: 0,
  targetOpenRad: 0,
  penClickT: 0,
  penModeT: 0 // 0 = pose junto a agenda, 1 = pose macro centrado
};

function getBaseCameraPreset(product, view) {
  if (product === 'pen') {
    if (view === 'back' || view === 'spine') {
      // Inspección directa del clip trasero en pose diagonal (-32°)
      return { pos: [0.10, 1.56, -1.88], target: [0.24, 1.50, 0] };
    }
    if (view === 'front') {
      // Primer plano macro del relieve dorado en pose diagonal (-32°)
      return { pos: [0.14, 1.30, 1.98], target: [0.08, 1.28, 0] };
    }
    // Pose hero diagonal (-32°) macro de catálogo con lectura vertical directa de C-O-R-O / — / 5-0-0
    return { pos: [0.64, 1.40, 3.22], target: [0.02, 1.15, 0] };
  }

  switch (view) {
    case 'front':
      return { pos: [-0.28, 1.82, 4.75], target: [-0.32, 1.56, 0.1] };
    case 'interior':
      return product === 'wireo'
        ? { pos: [-1.24, 2.32, 6.05], target: [-1.24, 1.60, 0.32] }
        : { pos: [-1.28, 2.32, 6.05], target: [-1.28, 1.60, 0.32] };
    case 'back':
      return { pos: [-0.34, 1.72, -4.65], target: [-0.34, 1.54, 0.0] };
    case 'spine':
      return product === 'wireo'
        ? { pos: [-3.85, 1.85, 1.95], target: [-1.35, 1.54, 0.05] }
        : { pos: [-3.95, 1.82, 1.65], target: [-1.42, 1.54, 0.05] };
    case 'pen':
      return { pos: [2.05, 1.05, 2.38], target: [1.32, 0.12, 0.66] };
    case 'studio':
    default:
      return { pos: [1.65, 2.35, 5.45], target: [0.12, 1.48, 0.05] };
  }
}

function adaptCameraForViewport(preset, product, view) {
  const w = window.innerWidth;
  const h = Math.max(window.innerHeight, 1);
  const aspect = w / h;
  const isMobile = w <= 768;

  const baseTarget = new THREE.Vector3(...preset.target);
  const target = baseTarget.clone();
  const pos = new THREE.Vector3(...preset.pos);

  if (isMobile && aspect < 1.0) {
    target.y -= product === 'pen' ? 0.16 : 0.34;
  }

  if (aspect < 1.0) {
    let distScale = 1.0;
    if (product === 'pen') {
      distScale = THREE.MathUtils.clamp(0.84 / aspect, 1.05, 1.52);
    } else if (view === 'pen') {
      distScale = THREE.MathUtils.clamp(0.98 / aspect, 1.05, 1.78);
    } else if (view === 'interior') {
      distScale = THREE.MathUtils.clamp(1.12 / aspect, 1.15, 2.05);
    } else {
      distScale = THREE.MathUtils.clamp(0.95 / aspect, 1.05, 1.72);
    }

    const offset = pos.clone().sub(baseTarget).multiplyScalar(distScale);
    pos.copy(target).add(offset);
  }

  return {
    pos: [pos.x, pos.y, pos.z],
    target: [target.x, target.y, target.z]
  };
}

function getCameraPreset(product, view) {
  return adaptCameraForViewport(getBaseCameraPreset(product, view), product, view);
}

function transitionCameraTo(product, view, immediate = false) {
  const preset = getCameraPreset(product, view);
  if (immediate) {
    camera.position.set(...preset.pos);
    controls.target.set(...preset.target);
    controls.update();
    cameraAnim.active = false;
    return;
  }
  cameraAnim.startPos.copy(camera.position);
  cameraAnim.startTarget.copy(controls.target);
  cameraAnim.endPos.set(...preset.pos);
  cameraAnim.endTarget.set(...preset.target);
  cameraAnim.progress = 0;
  cameraAnim.active = true;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

// ============================================================================
// Actualización de UI y Estado
// ============================================================================
function setProduct(nextProduct) {
  state.product = nextProduct;

  productButtons.forEach((btn) => {
    const active = btn.dataset.product === nextProduct;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });

  productSubtitle.textContent = SPECS[nextProduct].subtitle;

  const isPenOnly = nextProduct === 'pen';
  hardcoverGroup.visible = nextProduct === 'hardcover';
  wireoGroup.visible = nextProduct === 'wireo';
  kitBookShadow.visible = !isPenOnly;
  kitPenShadow.visible = !isPenOnly;
  soloPenShadow.visible = isPenOnly;

  openControlWrap.classList.toggle('is-disabled', isPenOnly);
  sliderOpen.disabled = isPenOnly;

  if (isPenOnly) {
    state.view = 'pen';
    updateViewButtons('pen');
    transitionCameraTo('pen', 'pen');
  } else {
    if (state.view === 'pen') {
      state.view = 'studio';
    }
    updateViewButtons(state.view);
    transitionCameraTo(nextProduct, state.view);
  }
}

function updateViewButtons(activeView) {
  viewButtons.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === activeView);
  });

  if (isMobileViewport()) {
    const activeBtn = viewButtons.find((btn) => btn.dataset.view === activeView);
    const container = activeBtn?.parentElement;
    if (activeBtn && container) {
      const scrollLeft =
        activeBtn.offsetLeft - container.clientWidth / 2 + activeBtn.clientWidth / 2;
      container.scrollTo({ left: Math.max(0, scrollLeft), behavior: 'smooth' });
    }
  }
}

function setOpenAngle(deg) {
  const clamped = THREE.MathUtils.clamp(Math.round(deg), 0, 145);
  state.openAngleDeg = clamped;
  sliderOpen.value = String(clamped);
  openValue.textContent = `${clamped}°`;
  poseAnim.targetOpenRad = THREE.MathUtils.degToRad(clamped);
}

function setView(nextView) {
  state.view = nextView;
  updateViewButtons(nextView);

  if (state.product !== 'pen') {
    if (nextView === 'interior') {
      setOpenAngle(138);
    } else if (nextView === 'front' || nextView === 'back' || nextView === 'spine') {
      if (state.openAngleDeg !== 0) {
        setOpenAngle(0);
      }
    }
  }

  transitionCameraTo(state.product, nextView);
}

function setAutoRotate(enabled) {
  state.autoRotate = enabled;
  controls.autoRotate = enabled;
  btnAutoRotate.classList.toggle('is-active', enabled);
  btnAutoRotate.setAttribute('aria-pressed', String(enabled));
}

function captureHighResPNG() {
  renderer.render(scene, camera);
  const w = canvas.width;
  const h = canvas.height;
  const exportCanvas = createCanvas(w, h);
  const ctx = exportCanvas.getContext('2d');

  // Reproducir gradiente de estudio azul profundo corporativo detrás del render WebGL
  const cx = w * 0.5;
  const cy = h * 0.42;
  const maxR = Math.max(w, h) * 0.78;
  const bgGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, maxR);
  bgGrad.addColorStop(0, '#0d2647');
  bgGrad.addColorStop(0.56, '#061529');
  bgGrad.addColorStop(1, '#020813');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const glowGrad = ctx.createRadialGradient(w * 0.5, h * 0.34, 0, w * 0.5, h * 0.34, maxR * 0.65);
  glowGrad.addColorStop(0, 'rgba(28, 86, 150, 0.22)');
  glowGrad.addColorStop(1, 'rgba(28, 86, 150, 0)');
  ctx.fillStyle = glowGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.drawImage(canvas, 0, 0, w, h);

  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  link.download = `coro-500-anos-${state.product}-${stamp}.png`;
  link.href = exportCanvas.toDataURL('image/png', 1.0);
  link.click();
}

// ============================================================================
// Eventos de Interfaz
// ============================================================================
productButtons.forEach((btn) => {
  btn.addEventListener('click', () => setProduct(btn.dataset.product));
});

viewButtons.forEach((btn) => {
  btn.addEventListener('click', () => setView(btn.dataset.view));
});

lightButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    state.lighting = btn.dataset.light;
    lightButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
    applyLightingPreset(state.lighting);
  });
});

sliderOpen.addEventListener('input', (e) => {
  setOpenAngle(Number(e.target.value));
});

btnPenClick.addEventListener('click', () => {
  state.penClicked = !state.penClicked;
  btnPenClick.classList.toggle('is-active', state.penClicked);
  btnPenClick.setAttribute('aria-pressed', String(state.penClicked));
  penClickLabel.textContent = state.penClicked ? 'Retraer punta' : 'Accionar bolígrafo';
});

btnAutoRotate.addEventListener('click', () => {
  setAutoRotate(!state.autoRotate);
});

btnHideUI.addEventListener('click', () => {
  state.uiHidden = true;
  uiLayer.classList.add('is-hidden');
  btnShowUI.hidden = false;
});

btnShowUI.addEventListener('click', () => {
  state.uiHidden = false;
  uiLayer.classList.remove('is-hidden');
  btnShowUI.hidden = true;
});

btnCapture.addEventListener('click', captureHighResPNG);

if (btnMobileControls && controlDock) {
  btnMobileControls.addEventListener('click', () => {
    const isOpen = controlDock.classList.toggle('controls-open');
    btnMobileControls.setAttribute('aria-expanded', String(isOpen));
    if (mobileControlsLabel) {
      mobileControlsLabel.textContent = isOpen ? 'Controles ▾' : 'Controles ▴';
    }
  });
}

function dismissTouchHint() {
  if (interactionHint && !interactionHint.classList.contains('is-dismissed')) {
    interactionHint.classList.add('is-dismissed');
  }
}
canvas.addEventListener('touchstart', dismissTouchHint, { once: true, passive: true });
canvas.addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType === 'touch') {
      dismissTouchHint();
    }
  },
  { passive: true }
);

// Pausar giro automático al arrastrar manualmente y cancelar transición de cámara
controls.addEventListener('start', () => {
  cameraAnim.active = false;
  if (state.autoRotate) {
    setAutoRotate(false);
  }
});

// Doble clic para restablecer vista Estudio
canvas.addEventListener('dblclick', () => {
  const targetView = state.product === 'pen' ? 'pen' : 'studio';
  setView(targetView);
});

let resizeTimer = null;
let lastViewportIsPortrait = window.innerWidth < window.innerHeight;
let lastViewportIsMobile = isMobileViewport();

function handleViewportChange(forceReframe = false) {
  const w = window.innerWidth;
  const h = Math.max(window.innerHeight, 1);
  const isMobile = isMobileViewport();
  const isPortrait = w < h;

  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.75 : 2));
  renderer.setSize(w, h, false);

  const targetShadowSize = isMobile ? 1024 : 2048;
  if (keyLight.shadow.mapSize.width !== targetShadowSize) {
    keyLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
    if (keyLight.shadow.map) {
      keyLight.shadow.map.dispose();
      keyLight.shadow.map = null;
    }
  }

  if (
    forceReframe ||
    isPortrait !== lastViewportIsPortrait ||
    isMobile !== lastViewportIsMobile
  ) {
    lastViewportIsPortrait = isPortrait;
    lastViewportIsMobile = isMobile;
    const adapted = adaptCameraForViewport(
      getBaseCameraPreset(state.product, state.view),
      state.product,
      state.view
    );
    cameraAnim.startPos.copy(camera.position);
    cameraAnim.startTarget.copy(controls.target);
    cameraAnim.endPos.set(...adapted.pos);
    cameraAnim.endTarget.set(...adapted.target);
    cameraAnim.progress = 0;
    cameraAnim.active = true;
  }
}

function scheduleViewportChange(forceReframe = false) {
  if (resizeTimer !== null) {
    clearTimeout(resizeTimer);
  }
  resizeTimer = setTimeout(() => {
    resizeTimer = null;
    handleViewportChange(forceReframe);
  }, 120);
}

window.addEventListener('resize', () => scheduleViewportChange(false));
window.addEventListener('orientationchange', () => scheduleViewportChange(true));

// ============================================================================
// Inicialización y Loop de Renderizado
// ============================================================================
async function init() {
  try {
    const [
      exteriorFront,
      hardSpine,
      exteriorBack,
      interiorLeft,
      interiorRight,
      penBody,
      penClip,
      penBodyGoldMask,
      penClipGoldMask
    ] = await Promise.all([
      loadColorTexture('textures/tapa_frontal_anillada.png?v=2'),
      loadColorTexture('textures/tapa_dura_lomo.png?v=2'),
      loadColorTexture('textures/contraportada_anillada.png?v=2'),
      loadColorTexture('textures/tapa_dura_contraportada.png?v=2'),
      loadColorTexture('textures/tapa_dura_portada.png?v=2'),
      loadColorTexture('textures/boligrafo_cuerpo.png?v=4'),
      loadColorTexture('textures/boligrafo_clip.png?v=4'),
      loadColorTexture('textures/boligrafo_cuerpo_gold_mask.png?v=4', THREE.NoColorSpace),
      loadColorTexture('textures/boligrafo_clip_gold_mask.png?v=4', THREE.NoColorSpace)
    ]);

    const textures = {
      exteriorFront,
      hardSpine,
      exteriorBack,
      interiorLeft,
      interiorRight,
      penBody,
      penClip,
      penBodyGoldMask,
      penClipGoldMask
    };

    const pbr = {
      paper: createPaperGrainTextures(),
      edgesVert: createPageEdgesTexture(false),
      edgesHoriz: createPageEdgesTexture(true),
      innerPage: createInnerPageTexture(),
      anodized: createAnodizedMetalTexture(),
      grip: createGripTexture(),
      headband: createHeadbandTexture(),
      brushedGold: createBrushedGoldTextures()
    };

    buildHardcoverBook(textures, pbr);
    buildWireOBook(textures, pbr);
    buildExecutivePen(textures, pbr);

    applyLightingPreset('studio');
    setProduct('hardcover');
    transitionCameraTo('hardcover', 'studio', true);

    loadingBarFill.style.width = '100%';
    loadingStatus.textContent = 'Estudio listo';
    setTimeout(() => {
      loadingScreen.classList.add('is-hidden');
    }, 220);

    const clock = new THREE.Clock();

    function animate() {
      requestAnimationFrame(animate);
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      // 1. Transición suave de cámara
      if (cameraAnim.active) {
        cameraAnim.progress = Math.min(1, cameraAnim.progress + dt / cameraAnim.duration);
        const eased = easeOutCubic(cameraAnim.progress);
        camera.position.lerpVectors(cameraAnim.startPos, cameraAnim.endPos, eased);
        controls.target.lerpVectors(cameraAnim.startTarget, cameraAnim.endTarget, eased);
        if (cameraAnim.progress >= 1) {
          cameraAnim.active = false;
        }
      }

      // 2. Apertura suave de tapas (hojas curvas ocultas para despejar 100% la guarda interior)
      poseAnim.openRad = THREE.MathUtils.lerp(
        poseAnim.openRad,
        poseAnim.targetOpenRad,
        1 - Math.exp(-10 * dt)
      );

      if (animRefs.hardcoverPivot) {
        animRefs.hardcoverPivot.rotation.y = -poseAnim.openRad;
      }
      if (animRefs.hardcoverLeafPivot) {
        animRefs.hardcoverLeafPivot.visible = false;
      }

      if (animRefs.wireoPivot) {
        animRefs.wireoPivot.rotation.y = -poseAnim.openRad;
      }
      if (animRefs.wireoLeafPivot) {
        animRefs.wireoLeafPivot.visible = false;
      }

      // 3. Animación de accionamiento del bolígrafo (punta 4 mm + pulsador 3 mm)
      const targetClick = state.penClicked ? 1 : 0;
      poseAnim.penClickT = THREE.MathUtils.lerp(
        poseAnim.penClickT,
        targetClick,
        1 - Math.exp(-16 * dt)
      );
      if (animRefs.penTipGroup && animRefs.penClickerGroup) {
        animRefs.penTipGroup.position.y = -poseAnim.penClickT * (4 * MM);
        animRefs.penClickerGroup.position.y = -poseAnim.penClickT * (3 * MM);
      }

      // 4. Interpolación entre Pose Kit (en suelo) y Pose Macro Solo Bolígrafo (-32° vertical elegante)
      const targetPenMode = state.product === 'pen' ? 1 : 0;
      poseAnim.penModeT = THREE.MathUtils.lerp(
        poseAnim.penModeT,
        targetPenMode,
        1 - Math.exp(-7 * dt)
      );
      const m = poseAnim.penModeT;

      const hoverOffset = m * Math.sin(elapsed * 1.45) * 0.028;
      penPoseGroup.position.set(
        THREE.MathUtils.lerp(1.32, 0.0, m),
        THREE.MathUtils.lerp(0.092, 1.15 + hoverOffset, m),
        THREE.MathUtils.lerp(0.68, 0.0, m)
      );
      penPoseGroup.rotation.set(
        THREE.MathUtils.lerp(0.0, 0.06, m),
        THREE.MathUtils.lerp(0.24, 0.05, m),
        THREE.MathUtils.lerp(-Math.PI / 2, THREE.MathUtils.degToRad(-32), m)
      );
      if (animRefs.penInner) {
        // Ángulo negativo inclina la cara +Z hacia +Y/cámara para lucir el relieve dorado en vista Estudio
        animRefs.penInner.rotation.y = THREE.MathUtils.lerp(-0.44, 0.0, m);
      }

      penSpotLight.position.set(
        penPoseGroup.position.x + THREE.MathUtils.lerp(0.55, 0.65, m),
        penPoseGroup.position.y + THREE.MathUtils.lerp(2.25, 1.85, m),
        penPoseGroup.position.z + THREE.MathUtils.lerp(1.95, 2.25, m)
      );
      penPoseGroup.updateMatrixWorld();

      controls.update();
      renderer.render(scene, camera);
    }

    animate();
  } catch (err) {
    console.error(err);
    loadingError.hidden = false;
    loadingError.textContent =
      err?.message || 'Error inesperado inicializando el visor 3D.';
  }
}

init();
