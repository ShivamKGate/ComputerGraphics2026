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

// Must match the layout(location = N) numbers in shaders/basic.vert.
const ATTRIB = { position: 0, normal: 1, texCoord: 2 };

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
let program;         // the compiled shader program
let uniforms;        // uniform locations, by name
let camera;          // OrbitCamera from helpers.js
let currentModel = null; // what render() draws: { vao, indexCount, texture, hasUVs, buffers }
let latestLoadId = 0;    // see loadModel()
let currentLevel = 0;    // active level tab
let customTextures = {}; // fiery / neon / coffee textures
let texturePalette = 'fiery';

const LEVEL_NOTES = {
  0: 'Level 0: textured model viewer with orbit camera.',
  1: 'Level 1: Blinn-Phong lighting (ambient, directional, point) with a custom texture.',
  2: 'Level 2: studio controls for lights, material, and texture blend.',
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

  // Step 1: load both shader files *at the same time*, then wait for both.
  // Promise.all resolves when every promise in the list has resolved.
  const [vertexSource, fragmentSource] = await Promise.all([
    loadText('shaders/basic.vert'),
    loadText('shaders/basic.frag'),
  ]);
  program = createProgram(gl, vertexSource, fragmentSource);
  uniforms = getUniforms(gl, program, [
    'uModel', 'uView', 'uProjection', 'uNormalMatrix',
    'uTexture', 'uTextureAlt', 'uTextureBlend', 'uHasTexture', 'uFallbackColor', 'uTime',
    'uUseLighting', 'uCameraPos',
    'uAmbientColor', 'uAmbientIntensity',
    'uDirLightDir', 'uDirLightColor', 'uDirLightIntensity',
    'uPointLightPos', 'uPointLightColor', 'uPointLightIntensity',
    'uShininess', 'uSpecularScale',
    'uSpotLightPos', 'uSpotLightDir', 'uSpotLightColor', 'uSpotLightIntensity',
    'uSpotCosInner', 'uSpotCosOuter',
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
      // lighting studio only on level 2
      const studio = document.getElementById('studio');
      if (studio) studio.hidden = level !== 2;
    });
  });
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

  return {
    vao,
    buffers,
    indexCount: mesh.indices.length,
    texture: createTexture(gl, image),
    hasUVs: mesh.hasUVs,
  };
}

/** Free the GPU memory of a model we no longer draw. */
function deleteModel(model) {
  gl.deleteVertexArray(model.vao);
  model.buffers.forEach((buffer) => gl.deleteBuffer(buffer));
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

  gl.useProgram(program);
  gl.uniformMatrix4fv(uniforms.uModel, false, model);
  gl.uniformMatrix4fv(uniforms.uView, false, view);
  gl.uniformMatrix4fv(uniforms.uProjection, false, projection);
  gl.uniformMatrix3fv(uniforms.uNormalMatrix, false, normalMatrix);
  gl.uniform1f(uniforms.uTime, (timeMs / 1000) % TIME_WRAP_SECONDS);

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
