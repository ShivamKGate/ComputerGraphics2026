#version 300 es
// basic.frag — STUDENT FILE. samples the texture and optionally applies blinn-phong lighting.
precision highp float;

in vec2 vTexCoord;
in vec3 vWorldNormal;   // interpolated normals aren't unit length anymore, so normalizing later
in vec3 vWorldPosition;

uniform sampler2D uTexture;
uniform sampler2D uTextureAlt;
uniform float uTextureBlend;
uniform bool uHasTexture;
uniform vec3 uFallbackColor;
uniform float uTime;

// lighting uniforms
uniform bool uUseLighting;
uniform vec3 uCameraPos;
uniform vec3 uAmbientColor;
uniform float uAmbientIntensity;
uniform vec3 uDirLightDir; // direction pointing toward the light in world space
uniform vec3 uDirLightColor;
uniform float uDirLightIntensity;
uniform vec3 uPointLightPos; // pointing light position in world space
uniform vec3 uPointLightColor;
uniform float uPointLightIntensity;
uniform float uShininess; // how tight the specular highlight is
uniform float uSpecularScale; // material preset: matte vs shiny

// spot light for level 2
uniform vec3 uSpotLightPos;
uniform vec3 uSpotLightDir; // direction the cone points
uniform vec3 uSpotLightColor;
uniform float uSpotLightIntensity;
uniform float uSpotCosInner;
uniform float uSpotCosOuter;

out vec4 fragColor;

// diffuse and blinn specular for one light, L and V should already be unit vectors
vec3 shadeLight(vec3 N, vec3 V, vec3 L, vec3 lightColor, float intensity, vec3 baseColor) {
  float NdotL = max(dot(N, L), 0.0);
  vec3 diffuse = baseColor * lightColor * intensity * NdotL;

  vec3 specular = vec3(0.0);
  if (NdotL > 0.0) {
    vec3 H = normalize(L + V);
    specular = lightColor * intensity * uSpecularScale * pow(max(dot(N, H), 0.0), uShininess);
  }
  return diffuse + specular;
}

void main() {
  // blending between the model texture and the custom stripe texture
  vec3 texA = uHasTexture ? texture(uTexture, vTexCoord).rgb : uFallbackColor;
  vec3 texB = uHasTexture ? texture(uTextureAlt, vTexCoord).rgb : uFallbackColor;
  vec3 baseColor = mix(texA, texB, clamp(uTextureBlend, 0.0, 1.0));

  // level 0 just showing the texture color
  if (!uUseLighting) {
    fragColor = vec4(baseColor, 1.0);
    return;
  }

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCameraPos - vWorldPosition);

  // ambient so the dark side isn't completely black
  vec3 color = baseColor * uAmbientColor * uAmbientIntensity;

  // directional light
  color += shadeLight(N, V, normalize(uDirLightDir), uDirLightColor, uDirLightIntensity, baseColor);

  // point light, falls off a bit with distance
  vec3 toPoint = uPointLightPos - vWorldPosition;
  float dist = length(toPoint);
  vec3 Lpoint = toPoint / max(dist, 0.0001);
  float atten = 1.0 / (1.0 + 0.15 * dist + 0.08 * dist * dist);
  color += shadeLight(N, V, Lpoint, uPointLightColor, uPointLightIntensity * atten, baseColor);

  // spot light
  vec3 toSpot = uSpotLightPos - vWorldPosition;
  float spotDist = length(toSpot);
  vec3 Lspot = toSpot / max(spotDist, 0.0001);
  float cosAngle = dot(-Lspot, normalize(uSpotLightDir));
  float cone = smoothstep(uSpotCosOuter, uSpotCosInner, cosAngle);
  float spotAtten = 1.0 / (1.0 + 0.15 * spotDist + 0.08 * spotDist * spotDist);
  color += shadeLight(N, V, Lspot, uSpotLightColor, uSpotLightIntensity * cone * spotAtten, baseColor);

  fragColor = vec4(color, 1.0);
}
