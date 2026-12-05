const canvas = document.getElementById("glcanvas");
const gl = canvas.getContext("webgl2");

if (!gl) {
  alert("WebGL2 is required for this demo.");
  throw new Error("WebGL2 not supported");
}

const vertexSource = `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const fragmentSource = `#version 300 es
precision highp float;

out vec4 outColor;

uniform vec2 uResolution;
uniform float uTime;

const float FAR_T = 200.0;

struct Hit {
  float t;
  vec3 p;
  vec3 n;
  vec3 color;
  float refl;
};

vec3 skyColor(vec3 rd) {
  float t = clamp(0.5 + 0.5 * rd.y, 0.0, 1.0);
  return mix(vec3(0.07, 0.10, 0.16), vec3(0.35, 0.55, 0.90), t);
}

bool hitSphere(vec3 ro, vec3 rd, vec3 center, float radius, out float tHit) {
  vec3 oc = ro - center;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - radius * radius;
  float h = b * b - c;
  if (h < 0.0) return false;
  h = sqrt(h);
  float t0 = -b - h;
  float t1 = -b + h;
  float t = t0 > 0.001 ? t0 : t1;
  if (t <= 0.001) return false;
  tHit = t;
  return true;
}

bool hitPlaneY(vec3 ro, vec3 rd, float y, out float tHit) {
  float denom = rd.y;
  if (abs(denom) < 1e-4) return false;
  float t = (y - ro.y) / denom;
  if (t <= 0.001) return false;
  tHit = t;
  return true;
}

bool sceneHit(vec3 ro, vec3 rd, out Hit hit) {
  hit.t = FAR_T;
  bool any = false;

  float tS;
  vec3 c1 = vec3(-1.05, 0.0, -3.5);
  if (hitSphere(ro, rd, c1, 1.0, tS) && tS < hit.t) {
    any = true;
    hit.t = tS;
    hit.p = ro + rd * tS;
    hit.n = normalize(hit.p - c1);
    hit.color = vec3(0.96, 0.36, 0.12); // orangish
    hit.refl = 0.20;
  }

  vec3 c2 = vec3(1.15, 0.25, -4.2);
  if (hitSphere(ro, rd, c2, 1.25, tS) && tS < hit.t) {
    any = true;
    hit.t = tS;
    hit.p = ro + rd * tS;
    hit.n = normalize(hit.p - c2);
    hit.color = vec3(0.62, 0.30, 0.92); // a sorta purple
    hit.refl = 0.45;
  }

  float tP;
  if (hitPlaneY(ro, rd, -1.0, tP) && tP < hit.t) {
    any = true;
    hit.t = tP;
    hit.p = ro + rd * tP;
    hit.n = vec3(0.0, 1.0, 0.0);
    vec2 grid = floor(hit.p.xz);
    float checker = mod(grid.x + grid.y, 2.0);
    hit.color = mix(vec3(0.88), vec3(0.12), checker);
    hit.refl = 0.06;
  }

  return any;
}

float shadowTrace(vec3 p, vec3 lDir) {
  Hit sHit;
  if (sceneHit(p + lDir * 0.01, lDir, sHit)) {
    return 0.0;
  }
  return 1.0;
}

vec3 shade(vec3 ro, vec3 rd) {
  Hit hit;
  if (!sceneHit(ro, rd, hit)) return skyColor(rd);

  vec3 lightPos = vec3(2.7 * cos(uTime * 0.4), 3.5, -2.4 + 1.2 * sin(uTime * 0.4));
  vec3 toL = normalize(lightPos - hit.p);
  vec3 toV = normalize(ro - hit.p);
  vec3 h = normalize(toL + toV);

  float shadow = shadowTrace(hit.p, toL);
  float diff = max(dot(hit.n, toL), 0.0) * shadow;
  float spec = pow(max(dot(hit.n, h), 0.0), 48.0) * shadow;

  vec3 amb = 0.12 * hit.color;
  vec3 lit = amb + diff * hit.color + 0.55 * spec * vec3(1.0);

  if (hit.refl > 0.0) {
    vec3 rDir = reflect(rd, hit.n);
    vec3 env = skyColor(rDir);
    lit = mix(lit, env, hit.refl);
  }
  return lit;
}

void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - uResolution.xy) / min(uResolution.x, uResolution.y);

  vec3 ro = vec3(0.0, 0.2, 2.0);
  vec3 target = vec3(0.0, -0.1, -3.6);
  vec3 ww = normalize(target - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  float focal = 1.3;

  vec3 rd = normalize(uv.x * uu + uv.y * vv + focal * ww);
  vec3 col = shade(ro, rd);

  col = pow(col, vec3(1.0 / 2.2));
  outColor = vec4(col, 1.0);
}
`;

function compileShader(type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(log || "Shader compile error");
  }
  return shader;
}

function createProgram(vsSource, fsSource) {
  const vs = compileShader(gl.VERTEX_SHADER, vsSource);
  const fs = compileShader(gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program);
    gl.deleteProgram(program);
    throw new Error(log || "Program link error");
  }
  return program;
}

const program = createProgram(vertexSource, fragmentSource);
const aPos = gl.getAttribLocation(program, "aPos");
const uResolution = gl.getUniformLocation(program, "uResolution");
const uTime = gl.getUniformLocation(program, "uTime");

const quadBuffer = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
gl.bufferData(
  gl.ARRAY_BUFFER,
  new Float32Array([
    -1, -1,
     1, -1,
    -1,  1,
    -1,  1,
     1, -1,
     1,  1
  ]),
  gl.STATIC_DRAW
);

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function render(timeMs) {
  resizeCanvas();
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

  gl.uniform2f(uResolution, canvas.width, canvas.height);
  gl.uniform1f(uTime, timeMs * 0.001);

  gl.drawArrays(gl.TRIANGLES, 0, 6);
  requestAnimationFrame(render);
}

requestAnimationFrame(render);
