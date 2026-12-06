#version 300 es
// facets.frag - level 3 effect: color from barycentric coords (smooth vs discrete).
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;
in vec3 vWorldPosition;
in vec3 vBarycentric;

uniform sampler2D uTexture;
uniform bool uHasTexture;
uniform vec3 uFallbackColor;
uniform vec3 uCameraPos;
uniform vec3 uDirLightDir;
uniform vec3 uDirLightColor;
uniform float uDirLightIntensity;
uniform float uAmbientIntensity;

uniform vec3 uColor0;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform float uHardness;   // 0 = smooth mix, 1 = hard nearest-vertex color
uniform float uIntensity;  // how strong the facet color is vs the texture

out vec4 fragColor;

void main() {
  vec3 tex = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;
  vec3 b = vBarycentric;

  // smooth barycentric blend of three palette colors
  vec3 smoothColor = b.x * uColor0 + b.y * uColor1 + b.z * uColor2;

  // discrete: pick the color of the dominant barycentric corner
  vec3 discreteColor = uColor0;
  if (b.y > b.x && b.y > b.z) discreteColor = uColor1;
  else if (b.z > b.x && b.z > b.y) discreteColor = uColor2;

  vec3 facet = mix(smoothColor, discreteColor, clamp(uHardness, 0.0, 1.0));
  vec3 baseColor = mix(tex, facet, clamp(uIntensity, 0.0, 1.0));

  // colored directional light so level 4 can swing light color around
  vec3 N = normalize(vWorldNormal);
  vec3 L = normalize(uDirLightDir);
  float diff = max(dot(N, L), 0.0);
  vec3 color = baseColor * uAmbientIntensity
    + baseColor * uDirLightColor * uDirLightIntensity * diff;

  fragColor = vec4(color, 1.0);
}
