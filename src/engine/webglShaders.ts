export const BG_VERT = `#version 300 es
out vec2 vScreenUv;
void main() {
  vec2 pos[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2(3.0, -1.0),
    vec2(-1.0, 3.0)
  );
  vec2 p = pos[gl_VertexID];
  vScreenUv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const BG_FRAG = `#version 300 es
precision highp float;
in vec2 vScreenUv;
out vec4 fragColor;
void main() {
  vec2 d = (vScreenUv - vec2(0.5, 0.46)) / vec2(0.43, 0.40);
  float r = clamp(length(d), 0.0, 1.35);
  vec3 cCenter = vec3(0.9961, 0.9961, 0.9922);
  vec3 cMid    = vec3(0.9843, 0.9804, 0.9686);
  vec3 cEdge   = vec3(0.9569, 0.9451, 0.9176);
  vec3 col = r < 0.56
    ? mix(cCenter, cMid, r / 0.56)
    : mix(cMid, cEdge, clamp((r - 0.56) / 0.44, 0.0, 1.0));
  fragColor = vec4(col, 1.0);
}`;

export const QUAD_VERT = `#version 300 es
uniform vec2 uViewport;

in vec4 aRect;
in vec4 aUv;
in float aLayer;
in vec4 aColor;

out vec2 vUv;
out float vLayer;
out vec4 vColor;

void main() {
  vec2 corners[4] = vec2[4](
    vec2(-1.0, -1.0),
    vec2( 1.0, -1.0),
    vec2(-1.0,  1.0),
    vec2( 1.0,  1.0)
  );
  vec2 c = corners[gl_VertexID];
  vec2 screenPos = aRect.xy + c * aRect.zw;
  vec2 ndc = vec2(
    (screenPos.x / uViewport.x) * 2.0 - 1.0,
    1.0 - (screenPos.y / uViewport.y) * 2.0
  );
  vec2 t = c * 0.5 + 0.5;
  vUv = aUv.xy + t * aUv.zw;
  vLayer = aLayer;
  vColor = aColor;
  gl_Position = vec4(ndc, 0.0, 1.0);
}`;

export const QUAD_FRAG = `#version 300 es
precision highp float;
precision highp sampler2DArray;

uniform sampler2DArray uAtlas;

in vec2 vUv;
in float vLayer;
in vec4 vColor;

out vec4 fragColor;

void main() {
  vec4 tex = texture(uAtlas, vec3(vUv, vLayer));
  float a = clamp(pow(max(tex.a, 0.0), 0.92), 0.0, 1.0) * vColor.a;
  if (a < 0.004) discard;
  fragColor = vec4(vColor.rgb * a, a);
}`;

export function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  src: string,
): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Failed to create shader');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'unknown error';
    gl.deleteShader(sh);
    throw new Error(`Shader compile error: ${log}`);
  }
  return sh;
}

export function linkProgram(
  gl: WebGL2RenderingContext,
  vertSrc: string,
  fragSrc: string,
): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('Failed to create program');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog) || 'unknown link error';
    gl.deleteProgram(prog);
    throw new Error(`Program link error: ${log}`);
  }
  return prog;
}
