import * as three from 'three/tsl';

// Shader nodes are built rather than typed. three's own types reject valid shader code, so
// this keeps the check that a function exists and lets its arguments through.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Node = any;
const tsl = three as unknown as { [K in keyof typeof three]: Node };

export const {
  Fn, If, Loop, Break, abs, acos, atan, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, cross, dot, exp, float, floatBitsToUint, floor, fract, hash,
  instanceIndex, instancedArray, int, ivec2, length, log, max, min, mix, mod, mx_noise_float, mx_noise_vec3, normalize, normalLocal, positionGeometry, pow,
  reflect, screenCoordinate, screenUV, select, sign, sin, smoothstep, sqrt, step, texture, texture3D, textureLoad, uniform, uniformArray, uv, varying, vec2, vec3, vec4,
} = tsl;

/** Use this and not `pow(x, 2)`: graphics drivers disagree about raising a negative number to a power. */
export const square = (x: Node): Node => x.mul(x);
