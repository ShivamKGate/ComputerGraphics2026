#version 300 es
// wire.frag - level 3 effect: neon edges from barycentric proximity.
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;
in vec3 vWorldPosition;
in vec3 vBarycentric;

uniform sampler2D uTexture;
uniform bool uHasTexture;
uniform vec3 uFallbackColor;
uniform vec3 uDirLightDir;
uniform vec3 uDirLightColor;
uniform float uDirLightIntensity;
uniform float uAmbientIntensity;

uniform float uEdgeWidth;   // how thick the edge band is
uniform vec3 uEdgeColor;
uniform float uEdgeBright;  // brightness of the edge glow

out vec4 fragColor;

void main() {
  vec3 tex = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;

  // closest distance to a triangle edge in barycentric space
  float edgeDist = min(min(vBarycentric.x, vBarycentric.y), vBarycentric.z);
  float edge = 1.0 - smoothstep(0.0, max(uEdgeWidth, 0.001), edgeDist);

  vec3 N = normalize(vWorldNormal);
  float diff = max(dot(N, normalize(uDirLightDir)), 0.0);
  vec3 interior = tex * uAmbientIntensity
    + tex * uDirLightColor * uDirLightIntensity * diff * 0.55;
  vec3 color = mix(interior, uEdgeColor * uEdgeBright, edge);

  fragColor = vec4(color, 1.0);
}
