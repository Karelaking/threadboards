export const VERTEX_SHADER = `#version 300 es
precision highp float;

void main() {
  vec2 position = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(position - 1.0, 0.0, 1.0);
}
`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform float u_active;
uniform int u_rect_count;
uniform vec4 u_rects[3];
uniform int u_action_count;
uniform vec4 u_action_rects[2];
uniform float u_merge_progress;
uniform float u_merge_active;
uniform vec2 u_pointer;
out vec4 outColor;

float roundedBoxDistance(vec2 point, vec2 center, vec2 halfSize, float radius) {
  vec2 q = abs(point - center) - (halfSize - vec2(radius));
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

void main() {
  vec2 pixel = gl_FragCoord.xy;
  vec2 uv = pixel / u_resolution;
  vec3 glassTint = vec3(0.0);
  float glassAlpha = 0.0;

  for (int i = 0; i < 3; i++) {
    if (i >= u_rect_count) break;

    vec4 rect = u_rects[i];
    vec2 size = rect.zw * u_resolution;
    vec2 center = (rect.xy + rect.zw * 0.5) * u_resolution;
    float radius = min(size.x, size.y) * 0.5;
    float distanceToEdge = roundedBoxDistance(pixel, center, size * 0.5, radius);
    float inside = 1.0 - smoothstep(-0.4, 1.2, distanceToEdge);
    if (inside <= 0.001) continue;

    vec2 local = (uv - rect.xy) / max(rect.zw, vec2(0.0001));
    float phase = local.x * 17.0 + sin(local.y * 8.0 + u_time * 0.42) * 1.35 - u_time * 0.62;
    float flow = 0.5 + 0.5 * sin(phase);
    float caustic = pow(max(flow - 0.94, 0.0) * 16.0, 2.0);
    float topSheen = exp(-pow((local.y - 0.86) / 0.11, 2.0));
    float rim = exp(-abs(distanceToEdge) * 0.42);
    vec2 pointerDelta = (pixel - u_pointer * u_resolution) / vec2(118.0, 46.0);
    float pointerGlow = exp(-dot(pointerDelta, pointerDelta)) * u_active;
    float spectrum = 0.5 + 0.5 * sin(phase * 0.24 + local.y * 3.4);
    vec3 tint = mix(vec3(0.68, 0.86, 1.0), vec3(0.95, 0.76, 1.0), spectrum);
    float sheen = topSheen * (0.035 + 0.035 * flow);
    float alpha = inside * (0.018 + rim * 0.075 + sheen + caustic * 0.045 + pointerGlow * 0.055);

    if (alpha > glassAlpha) {
      glassTint = tint;
      glassAlpha = alpha;
    }
  }

  if (u_action_count == 2) {
    vec4 themeAction = u_action_rects[0];
    vec4 githubAction = u_action_rects[1];
    vec2 themeSize = themeAction.zw * u_resolution;
    float bubbleRadius = min(themeSize.x, themeSize.y) * 0.5;
    vec2 bubbleStart = (themeAction.xy + themeAction.zw * 0.5) * u_resolution;
    float mergeInset = bubbleRadius * 1.45;
    vec2 bubbleEnd = vec2(
      (githubAction.x * u_resolution.x) + mergeInset,
      (githubAction.y + githubAction.w * 0.5) * u_resolution.y
    );
    float progress = clamp(u_merge_progress, 0.0, 1.12);
    vec2 bubbleCenter = mix(bubbleStart, bubbleEnd, progress);
    float stretch = sin(clamp(progress, 0.0, 1.0) * 3.14159265) * bubbleRadius * 0.7;
    stretch += max(progress - 1.0, 0.0) * bubbleRadius * 0.45;
    vec2 bubbleHalfSize = vec2(bubbleRadius + stretch, bubbleRadius);
    float bubbleDistance = roundedBoxDistance(pixel, bubbleCenter, bubbleHalfSize, bubbleRadius);
    float bubbleMask = 1.0 - smoothstep(-0.4, 1.2, bubbleDistance);
    float bubbleRim = exp(-abs(bubbleDistance) * 0.48);
    float bubbleFlow = 0.5 + 0.5 * sin((pixel.x - bubbleCenter.x) * 0.11 - u_time * 1.8);
    float bubbleSheen = exp(-pow((pixel.y - bubbleCenter.y - bubbleRadius * 0.32) / (bubbleRadius * 0.2), 2.0));
    vec3 bubbleTint = mix(vec3(0.42, 0.72, 1.0), vec3(0.76, 0.52, 1.0), bubbleFlow);
    bubbleTint = mix(bubbleTint, vec3(1.0), bubbleSheen * 0.72);
    float bubbleAlpha = u_merge_active * bubbleMask * (0.28 + bubbleRim * 0.28 + bubbleFlow * 0.06 + bubbleSheen * 0.12);
    if (bubbleAlpha > glassAlpha) {
      glassTint = bubbleTint;
      glassAlpha = bubbleAlpha;
    }
  }

  outColor = vec4(glassTint, glassAlpha);
}
`;

export function compileShader(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/**
 * One small WebGL2 overlay draws the liquid highlights for every marked navbar capsule.
 * The existing CSS glass remains visible whenever WebGL2 is unavailable or the context is lost.
 */
