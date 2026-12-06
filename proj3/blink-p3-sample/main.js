// main.js - STUDENT FILE. Loads a model and its texture, then draws it every frame.
//
// Read this file top to bottom: main() runs the startup steps in order,
// loadModel() shows how we wait for files, and render() draws one frame.

import { parseOBJ } from './obj-loader.js';
import {
  loadText, loadImage, showError, getWebGL2Context, resizeCanvasToDisplaySize,
  createProgram, getUniforms, createAttributeBuffer, createIndexBuffer, createTexture,
  OrbitCamera,
} from './helpers.js';

const { mat3, mat4 } = glMatrix;

// -----------------------------------------------------------------------------
// Settings
// -----------------------------------------------------------------------------

// Each entry in the model dropdown (index.html) must have a matching key here.
const MODELS = {
  spot:   { obj: 'models/spot.obj',   texture: 'models/spot_texture.png' },
  teapot: { obj: 'models/teapot.obj', texture: 'models/bricks.png' }
};

// Must match the layout(location = N) numbers in shaders/basic.vert / effect.vert.
const ATTRIB = { position: 0, normal: 1, texCoord: 2, barycentric: 3 };

// uniforms shared by the lighting program
const LIGHT_UNIFORM_NAMES = [
  'uModel', 'uView', 'uProjection', 'uNormalMatrix',
  'uTexture', 'uTextureAlt', 'uTextureBlend', 'uHasTexture', 'uFallbackColor', 'uTime',
  'uUseLighting', 'uCameraPos',
  'uAmbientColor', 'uAmbientIntensity',
  'uDirLightDir', 'uDirLightColor', 'uDirLightIntensity',
  'uPointLightPos', 'uPointLightColor', 'uPointLightIntensity',
  'uShininess', 'uSpecularScale',
  'uSpotLightPos', 'uSpotLightDir', 'uSpotLightColor', 'uSpotLightIntensity',
  'uSpotCosInner', 'uSpotCosOuter',
];

// uniforms shared by every level 3 effect program
const EFFECT_COMMON_UNIFORMS = [
  'uModel', 'uView', 'uProjection', 'uNormalMatrix',
  'uTexture', 'uHasTexture', 'uFallbackColor', 'uTime',
  'uCameraPos', 'uDirLightDir', 'uDirLightColor', 'uDirLightIntensity', 'uAmbientIntensity',
];

const BACKGROUND_COLOR = [0.15, 0.15, 0.17, 1.0];
const FALLBACK_COLOR = [1.0, 0.0, 1.0]; // magenta = "no texture coordinates"
const FIELD_OF_VIEW = (45 * Math.PI) / 180;

// A float has about 7 significant digits. If time grew forever, animations in
// the shader would get choppy after a few hours, so we wrap it around instead.
const TIME_WRAP_SECONDS = 1000;

// fixed level 1 lighting preset
const LEVEL1_LIGHTS = {
  ambientColor: [1.0, 1.0, 1.0],
  ambientIntensity: 0.18,
  dirDir: [0.4, 0.85, 0.35], // towards the light
  dirColor: [1.0, 0.96, 0.9],
  dirIntensity: 0.85,
  pointPos: [1.4, 1.1, 1.6],
  pointColor: [0.55, 0.75, 1.0],
  pointIntensity: 1.1,
  shininess: 48.0,
  specularScale: 0.55,
  textureBlend: 1.0,
  // spot off in level 1
  spotPos: [0.0, 2.2, 0.8],
  spotDir: [0.0, -1.0, -0.25],
  spotColor: [1.0, 0.6, 0.3],
  spotIntensity: 0.0,
  spotAngleDeg: 25,
};

// material presets for level 2
const MATERIAL_PRESETS = {
  matte:    { shininess: 10,  specularScale: 0.12 },
  glossy:   { shininess: 48,  specularScale: 0.55 },
  metallic: { shininess: 110, specularScale: 1.15 },
};

// a sort of tiger stripe colorway
const TEXTURE_PALETTES = {
  fiery:  { base: [42, 10, 8],  stripe: [255, 106, 26], soft: [180, 40, 12] },
  neon:   { base: [8, 2, 14],   stripe: [196, 70, 255], soft: [70, 10, 120] },
  coffee: { base: [62, 42, 28], stripe: [214, 188, 150], soft: [120, 78, 48] },
};

// -----------------------------------------------------------------------------
// State shared between the functions below
// -----------------------------------------------------------------------------
let gl;              // the WebGL2 context
let program;         // lighting program for levels 0-2
let uniforms;        // lighting uniform locations
let camera;          // OrbitCamera from helpers.js
let currentModel = null; // what render() draws
let latestLoadId = 0;    // see loadModel()
let currentLevel = 0;    // active level tab
let customTextures = {}; // fiery / neon / coffee textures
let texturePalette = 'fiery';
let effectName = 'facets'; // level 3 active effect
let effectPrograms = {}; // { facets, wire, waves } to { program, uniforms }

// level 4 chromatic light show
const SHOW_LENGTH = 48;
let showPlaying = false;
let showElapsed = 0;
let showLastMs = null;
let showPulse = 0; // decaying after a click
let showMouse = [0, 0]; // canvas-normalized
let showLastPhaseName = '';
let showAudio = null; // lazy Web Audio graph
let showMuted = false;
let showBeatGate = 0; // preventing double kicking

const LEVEL_NOTES = {
  0: 'Level 0: textured model viewer with orbit camera.',
  1: 'Level 1: Blinn-Phong lighting (ambient, directional, point) with a custom texture.',
  2: 'Level 2: studio controls for lights, material, and texture blend.',
  3: 'Level 3: swap separate artistic fragment shaders (facets, wire, waves).',
  4: 'Level 4: PRISM concert mode. Timed lights, textures, shader acts, with a cool beat and sound.',
};

// -----------------------------------------------------------------------------
// Startup
// -----------------------------------------------------------------------------

// main() is async, so any error inside it becomes a rejected Promise.
// .catch(showError) puts that error on the page instead of failing silently.
main().catch(showError);

async function main() {
  const canvas = document.getElementById('canvas');
  gl = getWebGL2Context(canvas);
  gl.enable(gl.DEPTH_TEST);
  // Back-face culling stays OFF: the teapot has open edges (around the lid and
  // spout), and culling would make the inside of those openings disappear.

  // Step 1: load lighting shaders, then the three level 3 effect programs.
  const [
    vertexSource, fragmentSource,
    effectVert, facetsFrag, wireFrag, wavesFrag,
  ] = await Promise.all([
    loadText('shaders/basic.vert'),
    loadText('shaders/basic.frag'),
    loadText('shaders/effect.vert'),
    loadText('shaders/facets.frag'),
    loadText('shaders/wire.frag'),
    loadText('shaders/waves.frag'),
  ]);
  program = createProgram(gl, vertexSource, fragmentSource);
  uniforms = getUniforms(gl, program, LIGHT_UNIFORM_NAMES);

  // each effect is its own compiled program; we swap with useProgram later
  effectPrograms.facets = {
    program: createProgram(gl, effectVert, facetsFrag),
    uniforms: null,
  };
  effectPrograms.facets.uniforms = getUniforms(gl, effectPrograms.facets.program, [
    ...EFFECT_COMMON_UNIFORMS, 'uColor0', 'uColor1', 'uColor2', 'uHardness', 'uIntensity',
  ]);

  effectPrograms.wire = {
    program: createProgram(gl, effectVert, wireFrag),
    uniforms: null,
  };
  effectPrograms.wire.uniforms = getUniforms(gl, effectPrograms.wire.program, [
    ...EFFECT_COMMON_UNIFORMS, 'uEdgeWidth', 'uEdgeColor', 'uEdgeBright',
  ]);

  effectPrograms.waves = {
    program: createProgram(gl, effectVert, wavesFrag),
    uniforms: null,
  };
  effectPrograms.waves.uniforms = getUniforms(gl, effectPrograms.waves.program, [
    ...EFFECT_COMMON_UNIFORMS, 'uWaveFreq', 'uWaveSpeed', 'uWaveIntensity', 'uWaveColorA', 'uWaveColorB',
  ]);

  // building the three stripe textures
  for (const name of Object.keys(TEXTURE_PALETTES)) {
    customTextures[name] = createTexture(gl, makeTigerTextureImage(TEXTURE_PALETTES[name]));
  }
  camera = new OrbitCamera(canvas);

  // Step 2: load the first model. `await` pauses main() here until the OBJ
  // file AND its texture image have both arrived, so render() never runs
  // with a missing texture (the classic "black model" bug).
  const modelSelect = document.getElementById('model-select');
  await loadModel(modelSelect.value);

  // Step 3: hook up the page controls.
  modelSelect.addEventListener('change', () => {
    loadModel(modelSelect.value).catch(showError);
  });
  document.getElementById('reset-view').addEventListener('click', () => camera.reset());

  setupLevelTabs();
  setupStudioControls();
  setupEffectControls();
  setupShowControls();

  // Step 4: everything is ready, so start drawing.
  requestAnimationFrame(render);
}

function setupLevelTabs() {
  const tabs = document.querySelectorAll('#level-tabs button[data-level]');
  tabs.forEach((button) => {
    button.addEventListener('click', () => {
      const level = Number(button.dataset.level);
      if (Number.isNaN(level)) return;
      currentLevel = level;
      tabs.forEach((tab) => tab.classList.toggle('active', tab === button));
      const note = document.getElementById('level-note');
      if (note) note.textContent = LEVEL_NOTES[level] ?? '';
      // studio on 2, effects on 3, show on 4!!
      const studio = document.getElementById('studio');
      const effects = document.getElementById('effects');
      const show = document.getElementById('show');
      const overlay = document.getElementById('show-overlay');
      if (studio) studio.hidden = level !== 2;
      if (effects) effects.hidden = level !== 3;
      if (show) show.hidden = level !== 4;
      if (overlay) overlay.hidden = level !== 4;
      if (level === 4) restartShow(true);
      else showPlaying = false;
    });
  });
}

function setupShowControls() {
  document.getElementById('show-play').addEventListener('click', () => {
    showPlaying = !showPlaying;
    showLastMs = null;
    if (showPlaying) ensureShowAudio();
  });
  document.getElementById('show-restart').addEventListener('click', () => restartShow(true));
  document.getElementById('show-mute').addEventListener('click', () => {
    showMuted = !showMuted;
    document.getElementById('show-mute').textContent = showMuted ? 'Sound: Off' : 'Sound: On';
    if (showAudio) showAudio.master.gain.value = showMuted ? 0 : 0.22;
  });

  const canvas = document.getElementById('canvas');
  canvas.addEventListener('mousemove', (e) => {
    if (currentLevel !== 4) return;
    const rect = canvas.getBoundingClientRect();
    showMouse[0] = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    showMouse[1] = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
  });
  canvas.addEventListener('click', () => {
    if (currentLevel !== 4) return;
    showPulse = 1.0;
    playShowClick();
  });

  window.addEventListener('keydown', (e) => {
    if (currentLevel !== 4) return;
    if (e.code === 'Space') {
      e.preventDefault();
      showPlaying = !showPlaying;
      showLastMs = null;
      if (showPlaying) ensureShowAudio();
    }
  });
}

function restartShow(autoPlay) {
  showElapsed = 0;
  showLastMs = null;
  showPulse = 0;
  showLastPhaseName = '';
  showBeatGate = 0;
  showPlaying = !!autoPlay;
  if (autoPlay) ensureShowAudio();
  updateShowHud('Awakening', 'lights + texture rising');
  const overlay = document.getElementById('show-overlay');
  if (overlay) overlay.hidden = false;
}

function updateShowHud(phaseName, blurb) {
  const phaseEl = document.getElementById('show-phase');
  const timeEl = document.getElementById('show-time');
  if (phaseEl) phaseEl.textContent = `Act: ${phaseName}`;
  if (timeEl) timeEl.textContent = `${showElapsed.toFixed(1)} / ${SHOW_LENGTH.toFixed(1)} s`;

  const title = document.getElementById('overlay-phase');
  const meta = document.getElementById('overlay-meta');
  const bar = document.getElementById('overlay-progress');
  if (title) title.textContent = phaseName.toUpperCase();
  if (meta) meta.textContent = `${showElapsed.toFixed(1)}s · ${blurb || ''}`;
  if (bar) bar.style.width = `${(100 * showElapsed) / SHOW_LENGTH}%`;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(t) {
  return Math.max(0, Math.min(1, t));
}

function rainbow(t) {
  // taking a prism-ish RGB cycle
  const a = t * Math.PI * 2;
  return [
    0.55 + 0.45 * Math.sin(a),
    0.55 + 0.45 * Math.sin(a + 2.094),
    0.55 + 0.45 * Math.sin(a + 4.189),
  ];
}

/** mapping show time into a phase + local 0 to1 progress */
function getShowPhase(t) {
  if (t < 8) return { name: 'Awakening', mode: 'lit', local: t / 8, blurb: 'directional + point + spot waking up' };
  if (t < 16) return { name: 'Chromatic', mode: 'facets', local: (t - 8) / 8, blurb: 'barycentric facet colors' };
  if (t < 24) return { name: 'Fracture', mode: 'wire', local: (t - 16) / 8, blurb: 'neon triangle edges' };
  if (t < 32) return { name: 'Energy', mode: 'waves', local: (t - 24) / 8, blurb: 'traveling light bands' };
  if (t < 40) return { name: 'Prism Burst', mode: 'prism', local: (t - 32) / 8, blurb: 'rainbow lights + texture party' };
  return { name: 'Finale', mode: 'finale', local: (t - 40) / 8, blurb: 'shader montage then blackout' };
}

// level 4 show audio beat
function ensureShowAudio() {
  if (showAudio) {
    if (showAudio.ctx.state === 'suspended') showAudio.ctx.resume();
    return showAudio;
  }
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const master = ctx.createGain();
  master.gain.value = showMuted ? 0 : 0.22;
  master.connect(ctx.destination);

  // soft evolving pad
  const padGain = ctx.createGain();
  padGain.gain.value = 0.08;
  padGain.connect(master);
  const padA = ctx.createOscillator();
  const padB = ctx.createOscillator();
  padA.type = 'sine';
  padB.type = 'sine';
  padA.frequency.value = 110;
  padB.frequency.value = 164.5;
  padA.connect(padGain);
  padB.connect(padGain);
  padA.start();
  padB.start();

  showAudio = { ctx, master, padA, padB, padGain };
  return showAudio;
}

function playShowKick() {
  if (showMuted) return;
  const a = ensureShowAudio();
  const t0 = a.ctx.currentTime;
  const osc = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(90, t0);
  osc.frequency.exponentialRampToValueAtTime(42, t0 + 0.18);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.55, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
  osc.connect(g);
  g.connect(a.master);
  osc.start(t0);
  osc.stop(t0 + 0.22);
}

function playShowClick() {
  if (showMuted) return;
  const a = ensureShowAudio();
  const t0 = a.ctx.currentTime;
  const osc = a.ctx.createOscillator();
  const g = a.ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 520;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
  osc.connect(g);
  g.connect(a.master);
  osc.start(t0);
  osc.stop(t0 + 0.14);
}

function playPhaseSting() {
  if (showMuted) return;
  const a = ensureShowAudio();
  const t0 = a.ctx.currentTime;
  [330, 415, 523].forEach((freq, i) => {
    const osc = a.ctx.createOscillator();
    const g = a.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02 + i * 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
    osc.connect(g);
    g.connect(a.master);
    osc.start(t0);
    osc.stop(t0 + 0.4);
  });
}

function tickShowAudio(phaseName, beatKick) {
  if (!showPlaying) return;
  const a = ensureShowAudio();
  // pad drones shift a little per act
  const padMap = {
    Awakening: [98, 147],
    Chromatic: [130.8, 196],
    Fracture: [110, 164.5],
    Energy: [123.5, 185],
    'Prism Burst': [146.8, 220],
    Finale: [164.8, 246.9],
  };
  const freqs = padMap[phaseName] || [110, 165];
  a.padA.frequency.setTargetAtTime(freqs[0], a.ctx.currentTime, 0.4);
  a.padB.frequency.setTargetAtTime(freqs[1], a.ctx.currentTime, 0.4);

  if (beatKick > 0.92 && showElapsed - showBeatGate > 0.22) {
    showBeatGate = showElapsed;
    playShowKick();
    const title = document.getElementById('overlay-phase');
    if (title) {
      title.classList.add('kick');
      setTimeout(() => title.classList.remove('kick'), 120);
    }
  }
}

function setupEffectControls() {
  const select = document.getElementById('effect-select');
  select.addEventListener('change', () => {
    effectName = select.value;
    showEffectParams(effectName);
  });

  const labeled = [
    ['facet-hardness', 'facet-hardness-val'],
    ['facet-intensity', 'facet-intensity-val'],
    ['wire-width', 'wire-width-val'],
    ['wire-bright', 'wire-bright-val'],
    ['wave-freq', 'wave-freq-val'],
    ['wave-speed', 'wave-speed-val'],
    ['wave-intensity', 'wave-intensity-val'],
  ];
  for (const [id, labelId] of labeled) {
    const el = document.getElementById(id);
    const label = document.getElementById(labelId);
    el.addEventListener('input', () => {
      label.textContent = Number(el.value).toFixed(2);
    });
  }

  document.getElementById('reset-effects').addEventListener('click', resetEffectDefaults);
  showEffectParams(effectName);
}

function showEffectParams(name) {
  document.getElementById('fx-facets').hidden = name !== 'facets';
  document.getElementById('fx-wire').hidden = name !== 'wire';
  document.getElementById('fx-waves').hidden = name !== 'waves';
}

function resetEffectDefaults() {
  effectName = 'facets';
  document.getElementById('effect-select').value = 'facets';
  showEffectParams('facets');

  document.getElementById('facet-c0').value = '#ff5a5a';
  document.getElementById('facet-c1').value = '#5aff9a';
  document.getElementById('facet-c2').value = '#5aa0ff';
  document.getElementById('facet-hardness').value = '0.35';
  document.getElementById('facet-hardness-val').textContent = '0.35';
  document.getElementById('facet-intensity').value = '0.75';
  document.getElementById('facet-intensity-val').textContent = '0.75';

  document.getElementById('wire-color').value = '#66ffee';
  document.getElementById('wire-width').value = '0.08';
  document.getElementById('wire-width-val').textContent = '0.08';
  document.getElementById('wire-bright').value = '1.60';
  document.getElementById('wire-bright-val').textContent = '1.60';

  document.getElementById('wave-ca').value = '#ff7a1a';
  document.getElementById('wave-cb').value = '#1a7aff';
  document.getElementById('wave-freq').value = '6.0';
  document.getElementById('wave-freq-val').textContent = '6.00';
  document.getElementById('wave-speed').value = '1.5';
  document.getElementById('wave-speed-val').textContent = '1.50';
  document.getElementById('wave-intensity').value = '0.70';
  document.getElementById('wave-intensity-val').textContent = '0.70';
}

// level 2, reading controls from the page
function setupStudioControls() {
  const shininess = document.getElementById('shininess');
  const shininessVal = document.getElementById('shininess-val');
  const blend = document.getElementById('texture-blend');
  const blendVal = document.getElementById('blend-val');

  document.getElementById('mat-preset').addEventListener('change', (e) => {
    const p = MATERIAL_PRESETS[e.target.value];
    if (!p) return;
    shininess.value = String(p.shininess);
    shininessVal.textContent = String(p.shininess);
    // stashing specular on the select element so rendering can read it
    e.target.dataset.specular = String(p.specularScale);
  });
  document.getElementById('mat-preset').dataset.specular = String(MATERIAL_PRESETS.glossy.specularScale);

  shininess.addEventListener('input', () => {
    shininessVal.textContent = String(Math.round(Number(shininess.value)));
  });
  blend.addEventListener('input', () => {
    blendVal.textContent = Number(blend.value).toFixed(2);
  });

  document.getElementById('texture-palette').addEventListener('change', (e) => {
    texturePalette = e.target.value;
  });

  document.getElementById('tex-original').addEventListener('click', () => {
    blend.value = '0';
    blendVal.textContent = '0.00';
  });
  document.getElementById('tex-custom').addEventListener('click', () => {
    blend.value = '1';
    blendVal.textContent = '1.00';
  });

  // updating the little number labels next to sliders
  const labeled = [
    ['ambient-intensity', 'ambient-intensity-val'],
    ['dir-intensity', 'dir-intensity-val'],
    ['point-intensity', 'point-intensity-val'],
    ['spot-intensity', 'spot-intensity-val'],
    ['spot-angle', 'spot-angle-val'],
  ];
  for (const [id, labelId] of labeled) {
    const el = document.getElementById(id);
    const label = document.getElementById(labelId);
    el.addEventListener('input', () => {
      const n = Number(el.value);
      label.textContent = id === 'spot-angle' ? String(Math.round(n)) : n.toFixed(2);
    });
  }

  document.getElementById('reset-studio').addEventListener('click', resetStudioDefaults);
}

function resetStudioDefaults() {
  document.getElementById('mat-preset').value = 'glossy';
  document.getElementById('mat-preset').dataset.specular = String(MATERIAL_PRESETS.glossy.specularScale);
  document.getElementById('shininess').value = '48';
  document.getElementById('shininess-val').textContent = '48';

  texturePalette = 'fiery';
  document.getElementById('texture-palette').value = 'fiery';
  document.getElementById('texture-blend').value = '0.65';
  document.getElementById('blend-val').textContent = '0.65';

  document.getElementById('ambient-intensity').value = '0.18';
  document.getElementById('ambient-intensity-val').textContent = '0.18';
  document.getElementById('ambient-color').value = '#ffffff';

  document.getElementById('dir-enabled').checked = true;
  document.getElementById('dir-intensity').value = '0.85';
  document.getElementById('dir-intensity-val').textContent = '0.85';
  document.getElementById('dir-color').value = '#fff5e6';

  document.getElementById('point-enabled').checked = true;
  document.getElementById('point-intensity').value = '1.10';
  document.getElementById('point-intensity-val').textContent = '1.10';
  document.getElementById('point-color').value = '#8cc0ff';
  document.getElementById('point-x').value = '1.4';
  document.getElementById('point-y').value = '1.1';
  document.getElementById('point-z').value = '1.6';

  document.getElementById('spot-enabled').checked = true;
  document.getElementById('spot-intensity').value = '1.20';
  document.getElementById('spot-intensity-val').textContent = '1.20';
  document.getElementById('spot-color').value = '#ff9a4a';
  document.getElementById('spot-angle').value = '25';
  document.getElementById('spot-angle-val').textContent = '25';
  document.getElementById('spot-x').value = '0.0';
  document.getElementById('spot-y').value = '2.2';
  document.getElementById('spot-z').value = '0.8';
}

function hexToRgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// reading the level 2 panel and turning it into the same shape as LEVEL1_LIGHTS
function readStudioLights() {
  const dirOn = document.getElementById('dir-enabled').checked;
  const pointOn = document.getElementById('point-enabled').checked;
  const spotOn = document.getElementById('spot-enabled').checked;
  const spotPos = [
    Number(document.getElementById('spot-x').value),
    Number(document.getElementById('spot-y').value),
    Number(document.getElementById('spot-z').value),
  ];
  // aiming the spot toward the model center
  const len = Math.hypot(spotPos[0], spotPos[1], spotPos[2]) || 1;

  return {
    ambientColor: hexToRgb(document.getElementById('ambient-color').value),
    ambientIntensity: Number(document.getElementById('ambient-intensity').value),
    dirDir: LEVEL1_LIGHTS.dirDir,
    dirColor: hexToRgb(document.getElementById('dir-color').value),
    dirIntensity: dirOn ? Number(document.getElementById('dir-intensity').value) : 0,
    pointPos: [
      Number(document.getElementById('point-x').value),
      Number(document.getElementById('point-y').value),
      Number(document.getElementById('point-z').value),
    ],
    pointColor: hexToRgb(document.getElementById('point-color').value),
    pointIntensity: pointOn ? Number(document.getElementById('point-intensity').value) : 0,
    shininess: Number(document.getElementById('shininess').value),
    specularScale: Number(document.getElementById('mat-preset').dataset.specular || 0.55),
    textureBlend: Number(document.getElementById('texture-blend').value),
    spotPos,
    spotDir: [-spotPos[0] / len, -spotPos[1] / len, -spotPos[2] / len],
    spotColor: hexToRgb(document.getElementById('spot-color').value),
    spotIntensity: spotOn ? Number(document.getElementById('spot-intensity').value) : 0,
    spotAngleDeg: Number(document.getElementById('spot-angle').value),
  };
}

/** some cool sorta tiger stripey texture */
function makeTigerTextureImage(palette) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const [br, bg, bb] = palette.base;
  const [sr, sg, sb] = palette.stripe;
  const [mr, mg, mb] = palette.soft;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const warp = Math.sin(y * 0.045) * 18 + Math.sin(y * 0.11 + 1.7) * 8;
      const field = (x + warp) * 0.085
        + Math.sin((y + x * 0.35) * 0.07) * 1.4
        + Math.sin(x * 0.02 + y * 0.03) * 0.6;
      const band = Math.abs(Math.sin(field));
      const stripeAmt = band > 0.72 ? 1 : band > 0.55 ? (band - 0.55) / 0.17 : 0;
      const midAmt = band > 0.4 && band <= 0.72 ? (0.72 - band) / 0.32 * 0.45 : 0;

      const i = (y * size + x) * 4;
      data[i] = Math.round(br * (1 - stripeAmt - midAmt) + sr * stripeAmt + mr * midAmt);
      data[i + 1] = Math.round(bg * (1 - stripeAmt - midAmt) + sg * stripeAmt + mg * midAmt);
      data[i + 2] = Math.round(bb * (1 - stripeAmt - midAmt) + sb * stripeAmt + mb * midAmt);
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

// -----------------------------------------------------------------------------
// Loading a model
// -----------------------------------------------------------------------------

async function loadModel(name) {
  const files = MODELS[name];
  if (!files) throw new Error(`No model named "${name}" in MODELS (main.js).`);

  // If the user picks another model before this one finishes loading, the
  // newer request should win. Each call takes a ticket number; when the files
  // arrive we check that our ticket is still the latest.
  const loadId = ++latestLoadId;
  setStatus(`Loading ${name}…`);

  // Start both downloads at once and wait for both to finish.
  const [objText, image] = await Promise.all([
    loadText(files.obj),
    loadImage(files.texture),
  ]);
  if (loadId !== latestLoadId) return; // a newer loadModel() call took over

  const mesh = parseOBJ(objText);
  const newModel = uploadModel(mesh, image);

  // Swap in the new model only now that it is complete. Until this line,
  // render() keeps drawing the previous one.
  if (currentModel) deleteModel(currentModel);
  currentModel = newModel;
  camera.reset();

  const triangles = mesh.indices.length / 3;
  const vertices = mesh.positions.length / 3;
  setStatus(`${name}: ${triangles.toLocaleString()} triangles, ${vertices.toLocaleString()} vertices`);
}

/** Copy mesh data and the texture image into GPU memory. */
function uploadModel(mesh, image) {
  // A vertex array object (VAO) records which buffers feed which attributes,
  // so drawing later only needs gl.bindVertexArray(vao).
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [
    createAttributeBuffer(gl, ATTRIB.position, mesh.positions, 3),
    createAttributeBuffer(gl, ATTRIB.normal, mesh.normals, 3),
    createAttributeBuffer(gl, ATTRIB.texCoord, mesh.uvs, 2),
    createIndexBuffer(gl, mesh.indices),
  ];
  gl.bindVertexArray(null);

  // level 3 needs some unique corners per triangle so that the barycentric coords don't get smeared
  const expanded = expandMeshWithBarycentrics(mesh);
  const effectVao = gl.createVertexArray();
  gl.bindVertexArray(effectVao);
  const effectBuffers = [
    createAttributeBuffer(gl, ATTRIB.position, expanded.positions, 3),
    createAttributeBuffer(gl, ATTRIB.normal, expanded.normals, 3),
    createAttributeBuffer(gl, ATTRIB.texCoord, expanded.uvs, 2),
    createAttributeBuffer(gl, ATTRIB.barycentric, expanded.barycentrics, 3),
  ];
  gl.bindVertexArray(null);

  return {
    vao,
    buffers,
    indexCount: mesh.indices.length,
    effectVao,
    effectBuffers,
    effectVertexCount: expanded.vertexCount,
    texture: createTexture(gl, image),
    hasUVs: mesh.hasUVs,
  };
}

/** expanding indexed triangles into standalone vertices with barycentric coordinates */
function expandMeshWithBarycentrics(mesh) {
  const corners = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const positions = [];
  const normals = [];
  const uvs = [];
  const barycentrics = [];

  for (let i = 0; i < mesh.indices.length; i++) {
    const id = mesh.indices[i];
    const corner = corners[i % 3];
    positions.push(mesh.positions[id * 3], mesh.positions[id * 3 + 1], mesh.positions[id * 3 + 2]);
    normals.push(mesh.normals[id * 3], mesh.normals[id * 3 + 1], mesh.normals[id * 3 + 2]);
    uvs.push(mesh.uvs[id * 2], mesh.uvs[id * 2 + 1]);
    barycentrics.push(corner[0], corner[1], corner[2]);
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    barycentrics: new Float32Array(barycentrics),
    vertexCount: mesh.indices.length,
  };
}

/** Free the GPU memory of a model we no longer draw. */
function deleteModel(model) {
  gl.deleteVertexArray(model.vao);
  model.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
  if (model.effectVao) gl.deleteVertexArray(model.effectVao);
  if (model.effectBuffers) model.effectBuffers.forEach((buffer) => gl.deleteBuffer(buffer));
  gl.deleteTexture(model.texture);
}

function setStatus(text) {
  document.getElementById('status').textContent = text;
}

// -----------------------------------------------------------------------------
// Drawing
// -----------------------------------------------------------------------------

function sendLights(L) {
  const angle = (L.spotAngleDeg * Math.PI) / 180;
  gl.uniform3fv(uniforms.uCameraPos, camera.getPosition());
  gl.uniform3fv(uniforms.uAmbientColor, L.ambientColor);
  gl.uniform1f(uniforms.uAmbientIntensity, L.ambientIntensity);
  gl.uniform3fv(uniforms.uDirLightDir, L.dirDir);
  gl.uniform3fv(uniforms.uDirLightColor, L.dirColor);
  gl.uniform1f(uniforms.uDirLightIntensity, L.dirIntensity);
  gl.uniform3fv(uniforms.uPointLightPos, L.pointPos);
  gl.uniform3fv(uniforms.uPointLightColor, L.pointColor);
  gl.uniform1f(uniforms.uPointLightIntensity, L.pointIntensity);
  gl.uniform1f(uniforms.uShininess, L.shininess);
  gl.uniform1f(uniforms.uSpecularScale, L.specularScale);
  gl.uniform1f(uniforms.uTextureBlend, L.textureBlend);
  gl.uniform3fv(uniforms.uSpotLightPos, L.spotPos);
  gl.uniform3fv(uniforms.uSpotLightDir, L.spotDir);
  gl.uniform3fv(uniforms.uSpotLightColor, L.spotColor);
  gl.uniform1f(uniforms.uSpotLightIntensity, L.spotIntensity);
  gl.uniform1f(uniforms.uSpotCosInner, Math.cos(angle * 0.7));
  gl.uniform1f(uniforms.uSpotCosOuter, Math.cos(angle));
}

function sendEffectCommon(u, model, view, projection, normalMatrix, timeSec) {
  gl.uniformMatrix4fv(u.uModel, false, model);
  gl.uniformMatrix4fv(u.uView, false, view);
  gl.uniformMatrix4fv(u.uProjection, false, projection);
  gl.uniformMatrix3fv(u.uNormalMatrix, false, normalMatrix);
  gl.uniform1f(u.uTime, timeSec);
  gl.uniform3fv(u.uCameraPos, camera.getPosition());
  gl.uniform3fv(u.uDirLightDir, LEVEL1_LIGHTS.dirDir);
  gl.uniform3fv(u.uDirLightColor, LEVEL1_LIGHTS.dirColor);
  gl.uniform1f(u.uDirLightIntensity, LEVEL1_LIGHTS.dirIntensity);
  gl.uniform1f(u.uAmbientIntensity, LEVEL1_LIGHTS.ambientIntensity);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, currentModel.texture);
  gl.uniform1i(u.uTexture, 0);
  gl.uniform1i(u.uHasTexture, currentModel.hasUVs ? 1 : 0);
  gl.uniform3fv(u.uFallbackColor, FALLBACK_COLOR);
}

/** drawing one level-3-style effect, overrides lets level 4 drive params without the UI */
function renderEffect(modelMat, view, projection, normalMatrix, timeSec, overrides = null) {
  const name = (overrides && overrides.name) || effectName;
  const effect = effectPrograms[name] || effectPrograms.facets;
  const u = effect.uniforms;
  gl.useProgram(effect.program);
  sendEffectCommon(u, modelMat, view, projection, normalMatrix, timeSec);

  // optional show-driven light tweaks?
  if (overrides) {
    if (overrides.dirIntensity != null) gl.uniform1f(u.uDirLightIntensity, overrides.dirIntensity);
    if (overrides.ambientIntensity != null) gl.uniform1f(u.uAmbientIntensity, overrides.ambientIntensity);
    if (overrides.dirDir) gl.uniform3fv(u.uDirLightDir, overrides.dirDir);
    if (overrides.dirColor) gl.uniform3fv(u.uDirLightColor, overrides.dirColor);
  }

  if (name === 'wire') {
    const width = overrides?.edgeWidth ?? Number(document.getElementById('wire-width').value);
    const bright = overrides?.edgeBright ?? Number(document.getElementById('wire-bright').value);
    const color = overrides?.edgeColor ?? hexToRgb(document.getElementById('wire-color').value);
    gl.uniform3fv(u.uEdgeColor, color);
    gl.uniform1f(u.uEdgeWidth, width);
    gl.uniform1f(u.uEdgeBright, bright);
  } else if (name === 'waves') {
    gl.uniform3fv(u.uWaveColorA, overrides?.waveColorA ?? hexToRgb(document.getElementById('wave-ca').value));
    gl.uniform3fv(u.uWaveColorB, overrides?.waveColorB ?? hexToRgb(document.getElementById('wave-cb').value));
    gl.uniform1f(u.uWaveFreq, overrides?.waveFreq ?? Number(document.getElementById('wave-freq').value));
    gl.uniform1f(u.uWaveSpeed, overrides?.waveSpeed ?? Number(document.getElementById('wave-speed').value));
    gl.uniform1f(u.uWaveIntensity, overrides?.waveIntensity ?? Number(document.getElementById('wave-intensity').value));
  } else {
    gl.uniform3fv(u.uColor0, overrides?.color0 ?? hexToRgb(document.getElementById('facet-c0').value));
    gl.uniform3fv(u.uColor1, overrides?.color1 ?? hexToRgb(document.getElementById('facet-c1').value));
    gl.uniform3fv(u.uColor2, overrides?.color2 ?? hexToRgb(document.getElementById('facet-c2').value));
    gl.uniform1f(u.uHardness, overrides?.hardness ?? Number(document.getElementById('facet-hardness').value));
    gl.uniform1f(u.uIntensity, overrides?.intensity ?? Number(document.getElementById('facet-intensity').value));
  }

  gl.bindVertexArray(currentModel.effectVao);
  gl.drawArrays(gl.TRIANGLES, 0, currentModel.effectVertexCount);
  gl.bindVertexArray(null);
}

function renderLitShowFrame(modelMat, view, projection, normalMatrix, timeSec, lights) {
  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.uModel, false, modelMat);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, normalMatrix);
  gl.uniform1f(uniforms.uTime, timeSec);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, currentModel.texture);
  gl.uniform1i(uniforms.uTexture, 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, customTextures[lights.palette || 'fiery']);
  gl.uniform1i(uniforms.uTextureAlt, 1);
  gl.uniform1i(uniforms.uHasTexture, currentModel.hasUVs ? 1 : 0);
  gl.uniform3fv(uniforms.uFallbackColor, FALLBACK_COLOR);
  gl.uniform1i(uniforms.uUseLighting, 1);
  sendLights(lights);

  gl.bindVertexArray(currentModel.vao);
  gl.drawElements(gl.TRIANGLES, currentModel.indexCount, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);
}

function orbitDir(timeSec, speed = 1.2) {
  return [
    Math.sin(timeSec * speed),
    0.55 + 0.35 * Math.sin(timeSec * 0.7),
    Math.cos(timeSec * speed),
  ];
}

function warmCool(t) {
  return [
    lerp(1.0, 0.45, t),
    lerp(0.85, 0.7, t),
    lerp(0.55, 1.0, t),
  ];
}

/** the FULL PRISM CONCERT: lights, textures, shader acts, cool beat and sound */
function renderShow(modelMat, view, projection, normalMatrix, timeMs) {
  if (showPlaying) {
    if (showLastMs == null) showLastMs = timeMs;
    showElapsed += (timeMs - showLastMs) / 1000;
    showLastMs = timeMs;
    if (showElapsed >= SHOW_LENGTH) showElapsed -= SHOW_LENGTH;
  } else {
    showLastMs = null;
  }

  showPulse = Math.max(0, showPulse - 0.03);

  const phase = getShowPhase(showElapsed);
  if (phase.name !== showLastPhaseName) {
    if (showLastPhaseName) playPhaseSting();
    showLastPhaseName = phase.name;
  }
  updateShowHud(phase.name, phase.blurb);

  const t = phase.local;
  const pulse = showPulse;
  const beat = 0.5 + 0.5 * Math.sin(showElapsed * Math.PI * 4);
  const beatKick = beat * beat;
  tickShowAudio(phase.name, beatKick);

  mat4.rotateY(modelMat, modelMat, showElapsed * 0.85);
  mat4.rotateX(modelMat, modelMat, Math.sin(showElapsed * 0.45) * 0.18);

  if (phase.mode === 'lit') gl.clearColor(0.08, 0.05, 0.04, 1);
  else if (phase.mode === 'facets') gl.clearColor(0.04, 0.06, 0.12, 1);
  else if (phase.mode === 'wire') gl.clearColor(0.02, 0.05, 0.06, 1);
  else if (phase.mode === 'waves') gl.clearColor(0.06, 0.03, 0.1, 1);
  else if (phase.mode === 'prism') gl.clearColor(0.05, 0.02, 0.08, 1);
  else gl.clearColor(0.1, 0.02, 0.08, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  if (phase.mode === 'lit') {
    const ang = showElapsed * 2.1;
    renderLitShowFrame(modelMat, view, projection, normalMatrix, showElapsed, {
      ...LEVEL1_LIGHTS,
      ambientColor: warmCool(t),
      ambientIntensity: lerp(0.04, 0.22, t) + beatKick * 0.06 + pulse * 0.15,
      dirDir: orbitDir(showElapsed, 1.5),
      dirColor: warmCool(1 - t),
      dirIntensity: lerp(0.4, 1.2, t) + beatKick * 0.3,
      pointColor: rainbow(showElapsed * 0.15),
      pointIntensity: lerp(0.7, 2.0, t) + pulse * 0.9,
      pointPos: [
        Math.cos(ang) * 2.0 + showMouse[0] * 1.0,
        0.5 + Math.sin(ang * 0.7) * 0.8 + showMouse[1] * 0.55,
        Math.sin(ang) * 2.0,
      ],
      spotColor: [0.45, 0.8, 1.0],
      spotIntensity: lerp(0.2, 1.8, t) + beatKick * 0.5,
      spotPos: [Math.sin(ang * 0.9) * 0.6, 2.5, Math.cos(ang * 0.9) * 0.6],
      spotDir: [0, -1, 0],
      spotAngleDeg: lerp(32, 14, t),
      textureBlend: lerp(0.0, 1.0, t),
      palette: t < 0.45 ? 'fiery' : (t < 0.75 ? 'neon' : 'coffee'),
      shininess: lerp(18, 100, t),
      specularScale: lerp(0.2, 1.1, t),
    });
    return;
  }

  if (phase.mode === 'facets') {
    renderEffect(modelMat, view, projection, normalMatrix, showElapsed, {
      name: 'facets',
      color0: rainbow(showElapsed * 0.2),
      color1: rainbow(showElapsed * 0.2 + 0.33),
      color2: rainbow(showElapsed * 0.2 + 0.66),
      hardness: lerp(0.05, 1.0, t),
      intensity: lerp(0.6, 0.98, t) + pulse * 0.35 + beatKick * 0.12,
      dirDir: orbitDir(showElapsed, 2.1),
      dirColor: rainbow(showElapsed * 0.35),
      dirIntensity: 1.05 + beatKick * 0.55 + pulse * 0.45,
      ambientIntensity: 0.12 + beatKick * 0.1,
    });
    return;
  }

  if (phase.mode === 'wire') {
    renderEffect(modelMat, view, projection, normalMatrix, showElapsed, {
      name: 'wire',
      edgeColor: rainbow(showElapsed * 0.4 + t),
      edgeWidth: lerp(0.02, 0.13, beatKick) + pulse * 0.09,
      edgeBright: 1.5 + beatKick * 1.6 + pulse * 1.3,
      dirDir: orbitDir(showElapsed, 2.5),
      dirColor: [0.55, 0.95, 1.0],
      dirIntensity: 0.5 + beatKick * 0.4,
      ambientIntensity: 0.04 + pulse * 0.12,
    });
    return;
  }

  if (phase.mode === 'waves') {
    renderEffect(modelMat, view, projection, normalMatrix, showElapsed, {
      name: 'waves',
      waveColorA: rainbow(showElapsed * 0.25),
      waveColorB: rainbow(showElapsed * 0.25 + 0.5),
      waveFreq: lerp(5, 13, t),
      waveSpeed: lerp(1.5, 3.4, t) + pulse * 1.6,
      waveIntensity: lerp(0.6, 0.98, t) + pulse * 0.28 + beatKick * 0.12,
      dirDir: orbitDir(showElapsed, 1.7),
      dirColor: warmCool(beat),
      dirIntensity: 1.0 + beatKick * 0.55,
      ambientIntensity: 0.1 + beatKick * 0.12,
    });
    return;
  }

  if (phase.mode === 'prism') {
    // lighting program again, rainbow concert lights and cycling tiger palettes
    const ang = showElapsed * 2.6;
    const palettes = ['fiery', 'neon', 'coffee'];
    renderLitShowFrame(modelMat, view, projection, normalMatrix, showElapsed, {
      ...LEVEL1_LIGHTS,
      ambientColor: rainbow(showElapsed * 0.5),
      ambientIntensity: 0.12 + beatKick * 0.12 + pulse * 0.2,
      dirDir: orbitDir(showElapsed, 2.2),
      dirColor: rainbow(showElapsed * 0.7),
      dirIntensity: 1.0 + beatKick * 0.7 + pulse * 0.5,
      pointColor: rainbow(showElapsed * 0.9 + 0.2),
      pointIntensity: 1.6 + beatKick * 0.8 + pulse,
      pointPos: [
        Math.cos(ang) * 2.1 + showMouse[0],
        0.4 + Math.sin(showElapsed * 2.0) * 0.9 + showMouse[1] * 0.5,
        Math.sin(ang) * 2.1,
      ],
      spotColor: rainbow(showElapsed * 1.1 + 0.4),
      spotIntensity: 1.5 + beatKick * 0.9,
      spotPos: [Math.sin(ang * 1.1) * 0.8, 2.3, Math.cos(ang * 1.1) * 0.8],
      spotDir: [
        -Math.sin(ang * 1.1) * 0.4,
        -1,
        -Math.cos(ang * 1.1) * 0.4,
      ],
      spotAngleDeg: 12 + 10 * beatKick,
      textureBlend: 0.55 + 0.45 * beat,
      palette: palettes[Math.floor(showElapsed * 2) % 3],
      shininess: 40 + 80 * beatKick,
      specularScale: 0.7 + 0.5 * beat,
    });
    return;
  }

  // finale montage through the three artistic shaders, then blackout!
  const fade = t > 0.78 ? 1 - (t - 0.78) / 0.22 : 1;
  const slot = Math.floor(t * 12) % 3;
  if (slot === 0) {
    renderEffect(modelMat, view, projection, normalMatrix, showElapsed, {
      name: 'facets',
      color0: rainbow(showElapsed),
      color1: rainbow(showElapsed + 0.33),
      color2: rainbow(showElapsed + 0.66),
      hardness: 0.75 + 0.25 * beat,
      intensity: (0.95 + pulse * 0.3) * fade,
      dirDir: orbitDir(showElapsed, 3.2),
      dirColor: rainbow(showElapsed * 1.3),
      dirIntensity: (1.3 + beatKick) * fade,
      ambientIntensity: 0.14 * fade,
    });
  } else if (slot === 1) {
    renderEffect(modelMat, view, projection, normalMatrix, showElapsed, {
      name: 'wire',
      edgeColor: rainbow(showElapsed * 1.5),
      edgeWidth: 0.04 + beatKick * 0.12 + pulse * 0.08,
      edgeBright: (2.2 + beatKick + pulse) * fade,
      dirDir: orbitDir(showElapsed, 3.0),
      dirColor: [0.5, 1, 0.95],
      dirIntensity: 0.55 * fade,
      ambientIntensity: 0.03 * fade,
    });
  } else {
    renderEffect(modelMat, view, projection, normalMatrix, showElapsed, {
      name: 'waves',
      waveColorA: rainbow(showElapsed * 0.8),
      waveColorB: rainbow(showElapsed * 0.8 + 0.5),
      waveFreq: 11 + beatKick * 7,
      waveSpeed: 3.2 + pulse * 2.2,
      waveIntensity: (0.98 + pulse * 0.2) * fade,
      dirDir: orbitDir(showElapsed, 2.4),
      dirColor: [1, 0.75, 1],
      dirIntensity: (1.2 + beatKick) * fade,
      ambientIntensity: 0.12 * fade,
    });
  }
}

// The browser calls render() once per screen refresh (usually 60 times a
// second) and passes the time in milliseconds since the page loaded.
function render(timeMs) {
  if (!currentModel) {
    requestAnimationFrame(render);
    return;
  }
  resizeCanvasToDisplaySize(gl.canvas);
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(...BACKGROUND_COLOR);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  // --- Matrices ---
  // The loader already centered the model and scaled it to fit in [-1, 1],
  // so the model matrix starts as the identity.
  const model = mat4.create();
  const view = camera.getViewMatrix();
  const aspect = gl.canvas.width / gl.canvas.height;
  const projection = mat4.perspective(mat4.create(), FIELD_OF_VIEW, aspect, 0.05, 100);
  // Normals need the inverse transpose of the model matrix so they stay
  // perpendicular to the surface under non-uniform scaling.
  const normalMatrix = mat3.normalFromMat4(mat3.create(), model);
  const timeSec = (timeMs / 1000) % TIME_WRAP_SECONDS;

  // level 3: switching to a separate artistic program
  if (currentLevel === 3) {
    renderEffect(model, view, projection, normalMatrix, timeSec);
    requestAnimationFrame(render);
    return;
  }

  // level 4: timed show reusing lighting and effect programs
  if (currentLevel === 4) {
    renderShow(model, view, projection, normalMatrix, timeMs);
    requestAnimationFrame(render);
    return;
  }

  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.uModel, false, model);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, normalMatrix);
  gl.uniform1f(uniforms.uTime, timeSec);

  // always binding both textures; blend chooses how much of each we see
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, currentModel.texture);
  gl.uniform1i(uniforms.uTexture, 0);

  const stripeName = currentLevel === 1 ? 'fiery' : texturePalette;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, customTextures[stripeName]);
  gl.uniform1i(uniforms.uTextureAlt, 1);
  gl.uniform1i(uniforms.uHasTexture, currentModel.hasUVs ? 1 : 0);
  gl.uniform3fv(uniforms.uFallbackColor, FALLBACK_COLOR);

  const useLighting = currentLevel >= 1;
  gl.uniform1i(uniforms.uUseLighting, useLighting ? 1 : 0);

  if (currentLevel === 0) {
    gl.uniform1f(uniforms.uTextureBlend, 0.0);
  } else if (currentLevel === 1) {
    sendLights(LEVEL1_LIGHTS);
  } else {
    sendLights(readStudioLights());
  }

  // --- Draw ---
  gl.bindVertexArray(currentModel.vao);
  gl.drawElements(gl.TRIANGLES, currentModel.indexCount, gl.UNSIGNED_INT, 0);
  gl.bindVertexArray(null);

  requestAnimationFrame(render);
}
