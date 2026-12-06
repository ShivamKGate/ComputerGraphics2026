#version 300 es
// waves.frag - level 3 effect: traveling color bands on the model.
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;
in vec3 vWorldPosition;
in vec3 vBarycentric;

uniform sampler2D uTexture;
uniform bool uHasTexture;
uniform vec3 uFallbackColor;
uniform float uTime;
uniform vec3 uDirLightDir;
uniform vec3 uDirLightColor;
uniform float uDirLightIntensity;
uniform float uAmbientIntensity;

uniform float uWaveFreq;
uniform float uWaveSpeed;
uniform float uWaveIntensity;
uniform vec3 uWaveColorA;
uniform vec3 uWaveColorB;

out vec4 fragColor;

void main() {
  vec3 tex = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;

  // bands travel along object-space y so they stick to the model as it orbits
  float phase = uWaveFreq * vWorldPosition.y - uWaveSpeed * uTime;
  float band = 0.5 + 0.5 * sin(phase);
  band = smoothstep(0.35, 0.65, band);

  vec3 wave = mix(uWaveColorA, uWaveColorB, band);
  vec3 baseColor = mix(tex, wave, clamp(uWaveIntensity, 0.0, 1.0));

  vec3 N = normalize(vWorldNormal);
  float diff = max(dot(N, normalize(uDirLightDir)), 0.0);
  vec3 color = baseColor * uAmbientIntensity
    + baseColor * uDirLightColor * uDirLightIntensity * diff;

  fragColor = vec4(color, 1.0);
}
