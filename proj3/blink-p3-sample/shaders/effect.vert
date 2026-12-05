#version 300 es
// effect.vert - shared vertex shader for level 3 artistic effects.
// same as basic.vert, plus a barycentric attribute for per-triangle tricks.

layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aTexCoord;
layout(location = 3) in vec3 aBarycentric;

uniform mat4 uModel;
uniform mat4 uView;
uniform mat4 uProjection;
uniform mat3 uNormalMatrix;

out vec2 vTexCoord;
out vec3 vWorldNormal;
out vec3 vWorldPosition;
out vec3 vBarycentric;

void main() {
  vec4 worldPosition = uModel * vec4(aPosition, 1.0);

  vTexCoord = aTexCoord;
  vWorldNormal = uNormalMatrix * aNormal;
  vWorldPosition = worldPosition.xyz;
  vBarycentric = aBarycentric;

  gl_Position = uProjection * uView * worldPosition;
}
