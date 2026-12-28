// Rows of the TSL math table. cases.blood has the same rows in the same order.
// out: float compares within 1e-5 relative error; int and uint are exact counts from float bits.
export const table = [
  // ---------- one value ----------
  { name: 'acos', kind: 'compute', input: 'signed unit', out: 'float' },
  { name: 'acosh', kind: 'compute', input: 'positive >= 2', out: 'float' },
  { name: 'all', kind: 'compute', input: 'bvec3', out: 'float' },
  { name: 'any', kind: 'compute', input: 'bvec3', out: 'float' },
  { name: 'asin', kind: 'compute', input: 'signed unit', out: 'float' },
  { name: 'asinh', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'atan', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'atan2', kind: 'compute', input: 'positive y, x', out: 'float' },
  { name: 'atanh', kind: 'compute', input: 'signed unit 0.9', out: 'float' },
  { name: 'cbrt', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'ceil', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'cosh', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'degrees', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'determinant3', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'determinant4', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'difference', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'distance', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'exp', kind: 'compute', input: '-0.3..0.33', out: 'float' },
  { name: 'exp2', kind: 'compute', input: '-0.3..0.33', out: 'float' },
  { name: 'faceForward', kind: 'compute', input: 'vec3 trio', out: 'float' },
  { name: 'faceforward', kind: 'compute', input: 'vec3 trio', out: 'float' },
  { name: 'floor', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'fract', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'inverse2_0', kind: 'compute', input: 'mat2', out: 'float' },
  { name: 'inverse3_0', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'inverse3_1', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'inverse3_2', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'inverse4_0', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverse4_1', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverse4_2', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverse4_3', kind: 'compute', input: 'mat4', out: 'float' },
  { name: 'inverseSqrt', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'inversesqrt', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'length', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'lengthSq', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'log', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'log2', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'negate', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'oneMinus', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'pow2', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'pow3', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'pow4', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'radians', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'reciprocal', kind: 'compute', input: 'positive', out: 'float' },
  { name: 'round', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'saturate', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'sign', kind: 'compute', input: 'signed', out: 'float' },
  { name: 'sinh', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'tan', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'tanh', kind: 'compute', input: '0.1..1.4', out: 'float' },
  { name: 'transpose3_0', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'transpose3_1', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'transpose3_2', kind: 'compute', input: 'mat3', out: 'float' },
  { name: 'trunc', kind: 'compute', input: 'signed', out: 'float' },
  // ---------- two and three values ----------
  { name: 'mixElement', kind: 'compute', input: 'float pair, t', out: 'float' },
  { name: 'methods1', kind: 'compute', input: 'the functions as methods', out: 'float' },
  { name: 'methods2', kind: 'compute', input: 'the functions as methods', out: 'float' },
  { name: 'rand', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'reflect', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'refract', kind: 'compute', input: 'vec3 pair, ratio', out: 'float' },
  { name: 'smoothstep', kind: 'compute', input: 'low, high, x', out: 'float' },
  { name: 'smoothstepElement', kind: 'compute', input: 'x, low, high', out: 'float' },
  { name: 'step', kind: 'compute', input: 'edge, x', out: 'float' },
  { name: 'stepElement', kind: 'compute', input: 'x, edge', out: 'float' },
  { name: 'transformDirection', kind: 'compute', input: 'mat3, vec3', out: 'float' },
  { name: 'transformDirection2', kind: 'compute', input: 'mat2, vec3', out: 'float' },
  { name: 'transformNormalByViewMatrix', kind: 'compute', input: 'vec3, mat4', out: 'float' },
  { name: 'transformNormalByInverseViewMatrix', kind: 'compute', input: 'vec3, mat4', out: 'float' },
  // ---------- constants of MathNode.js ----------
  { name: 'PI', kind: 'compute', input: 'none', out: 'float' },
  { name: 'PI2', kind: 'compute', input: 'none', out: 'float' },
  { name: 'TWO_PI', kind: 'compute', input: 'none', out: 'float' },
  { name: 'HALF_PI', kind: 'compute', input: 'none', out: 'float' },
  { name: 'EPSILON', kind: 'compute', input: 'none', out: 'float' },
  { name: 'INFINITY', kind: 'compute', input: 'none', out: 'float' },
  // ---------- OperatorNode ----------
  { name: 'equal', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'notEqual', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'lessThan', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'greaterThan', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'lessThanEqual', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'greaterThanEqual', kind: 'compute', input: 'vec3 pair', out: 'float' },
  { name: 'not', kind: 'compute', input: 'bvec3', out: 'float' },
  { name: 'xor', kind: 'compute', input: 'bvec3 pair', out: 'float' },
  { name: 'bitAnd', kind: 'compute', input: 'int pair', out: 'float' },
  { name: 'bitNot', kind: 'compute', input: 'int', out: 'float' },
  { name: 'bitOr', kind: 'compute', input: 'int pair', out: 'float' },
  { name: 'bitXor', kind: 'compute', input: 'int pair', out: 'float' },
  { name: 'shiftLeft', kind: 'compute', input: 'int, count', out: 'float' },
  { name: 'shiftRight', kind: 'compute', input: 'uint, count', out: 'float' },
  { name: 'incrementBefore', kind: 'compute', input: 'var', out: 'float' },
  { name: 'decrementBefore', kind: 'compute', input: 'var', out: 'float' },
  { name: 'increment', kind: 'compute', input: 'var', out: 'float' },
  { name: 'decrement', kind: 'compute', input: 'var', out: 'float' },
  // ---------- Hash, noise, MathUtils, checker ----------
  { name: 'hash', kind: 'compute', input: 'uint seeds', out: 'float' },
  { name: 'triNoise3D', kind: 'compute', input: 'vec3, speed, time', out: 'float' },
  { name: 'gain', kind: 'compute', input: 'x in [0,1], k', out: 'float' },
  { name: 'parabola', kind: 'compute', input: 'x in [0,1], k', out: 'float' },
  { name: 'pcurve', kind: 'compute', input: 'x in (0,1), a, b', out: 'float' },
  { name: 'sinc', kind: 'compute', input: 'x, k', out: 'float' },
  { name: 'orthonormalBasis0', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'orthonormalBasis1', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'orthonormalBasis2', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'checker', kind: 'compute', input: 'vec2', out: 'float' },
  // ---------- Bitcast, bit count and packing ----------
  { name: 'bitcast', kind: 'compute', input: 'float -> uint bits', out: 'uint' },
  { name: 'floatBitsToInt', kind: 'compute', input: 'float -> int bits', out: 'uint' },
  { name: 'floatBitsToUint', kind: 'compute', input: 'vec2 -> uvec2 bits', out: 'uint' },
  { name: 'intBitsToFloat', kind: 'compute', input: 'int -> float bits', out: 'uint' },
  { name: 'uintBitsToFloat', kind: 'compute', input: 'uint -> float bits', out: 'uint' },
  { name: 'countLeadingZeros', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'countOneBits', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'countTrailingZeros', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'packHalf2x16', kind: 'compute', input: 'vec2', out: 'uint' },
  { name: 'packSnorm2x16', kind: 'compute', input: 'vec2', out: 'uint' },
  { name: 'packUnorm2x16', kind: 'compute', input: 'vec2', out: 'uint' },
  { name: 'packSnorm4x8', kind: 'compute', input: 'vec4', out: 'uint' },
  { name: 'packUnorm4x8', kind: 'compute', input: 'vec4', out: 'uint' },
  { name: 'unpackHalf2x16', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackSnorm2x16', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackUnorm2x16', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackSnorm4x8', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'unpackUnorm4x8', kind: 'compute', input: 'uint', out: 'float' },
  { name: 'dot4I8Packed', kind: 'compute', input: 'uint pair', out: 'uint' },
  { name: 'dot4U8Packed', kind: 'compute', input: 'uint pair', out: 'uint' },
  { name: 'pack4xI8', kind: 'compute', input: 'ivec4', out: 'uint' },
  { name: 'pack4xI8Clamp', kind: 'compute', input: 'ivec4', out: 'uint' },
  { name: 'pack4xU8', kind: 'compute', input: 'uvec4', out: 'uint' },
  { name: 'pack4xU8Clamp', kind: 'compute', input: 'uvec4', out: 'uint' },
  { name: 'unpack4xI8', kind: 'compute', input: 'uint', out: 'uint' },
  { name: 'unpack4xU8', kind: 'compute', input: 'uint', out: 'uint' },
  // ---------- MaterialX core, colour, ramps and math ----------
  { name: 'mx_rotate2d', kind: 'compute', input: 'vec2, degrees', out: 'float' },
  { name: 'mx_rotate3d', kind: 'compute', input: 'vec3, degrees, axis', out: 'float' },
  { name: 'mx_hsvtorgb', kind: 'compute', input: 'hsv vec3', out: 'float' },
  { name: 'mx_hsvtorgb_gray', kind: 'compute', input: 's = 0', out: 'float' },
  { name: 'mx_rgbtohsv_r', kind: 'compute', input: 'rgb, r max', out: 'float' },
  { name: 'mx_rgbtohsv_g', kind: 'compute', input: 'rgb, g max', out: 'float' },
  { name: 'mx_rgbtohsv_b', kind: 'compute', input: 'rgb, b max', out: 'float' },
  { name: 'mx_rgbtohsv_gray', kind: 'compute', input: 'r = g = b', out: 'float' },
  { name: 'mx_srgb_texture_to_lin_rec709', kind: 'compute', input: 'vec3 around 0.04045', out: 'float' },
  { name: 'mx_add', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_add_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_subtract', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_subtract_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_multiply', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_multiply_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_divide', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_divide_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_modulo', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_modulo_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_power', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_power_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_atan2', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_atan2_default', kind: 'compute', input: 'no args', out: 'float' },
  { name: 'mx_invert', kind: 'compute', input: 'pair', out: 'float' },
  { name: 'mx_invert_default', kind: 'compute', input: 'one value', out: 'float' },
  { name: 'mx_ifgreater', kind: 'compute', input: 'values crossing', out: 'float' },
  { name: 'mx_ifgreatereq', kind: 'compute', input: 'values crossing', out: 'float' },
  { name: 'mx_ifequal', kind: 'compute', input: 'values some equal', out: 'float' },
  { name: 'mx_separate_x', kind: 'compute', input: 'vec4 channel x', out: 'float' },
  { name: 'mx_separate_r', kind: 'compute', input: 'vec4 channel r', out: 'float' },
  { name: 'mx_separate_out', kind: 'compute', input: 'vec4 channel outw', out: 'float' },
  { name: 'mx_separate_all', kind: 'compute', input: 'vec4 whole', out: 'float' },
  { name: 'mx_place2d_srt', kind: 'compute', input: 'operationorder 0', out: 'float' },
  { name: 'mx_place2d_trs', kind: 'compute', input: 'operationorder 1', out: 'float' },
  { name: 'mx_safepower', kind: 'compute', input: 'signed base, exponent', out: 'float' },
  { name: 'mx_contrast', kind: 'compute', input: 'value, amount, pivot', out: 'float' },
  { name: 'mx_smoothstep', kind: 'compute', input: 'low < high', out: 'float' },
  { name: 'mx_smoothstep_rev', kind: 'compute', input: 'low > high', out: 'float' },
  { name: 'mx_transform_uv', kind: 'compute', input: 'scale, offset, uv', out: 'float' },
  { name: 'mx_ramplr', kind: 'compute', input: 'pair, texcoord crossing 0..1', out: 'float' },
  { name: 'mx_ramptb', kind: 'compute', input: 'pair, texcoord crossing 0..1', out: 'float' },
  { name: 'mx_ramp4', kind: 'compute', input: 'four corners, texcoord', out: 'float' },
  // ---------- MaterialX noise ----------
  { name: 'mx_noise_float_2d', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'mx_noise_float_3d', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_noise_vec3_2d', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'mx_noise_vec3_3d', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_noise_vec4_2d', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'mx_noise_vec4_3d', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_cell_noise_float_2d', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'mx_cell_noise_float_3d', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_cell_noise_vec3_2d', kind: 'compute', input: 'vec2', out: 'float' },
  { name: 'mx_cell_noise_vec3_3d', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_fractal_noise_float_2d', kind: 'compute', input: 'vec2 defaults', out: 'float' },
  { name: 'mx_fractal_noise_float', kind: 'compute', input: 'vec3, octaves, lacunarity, diminish, amplitude', out: 'float' },
  { name: 'mx_fractal_noise_vec2', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_fractal_noise_vec3', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_fractal_noise_vec4', kind: 'compute', input: 'vec3', out: 'float' },
  { name: 'mx_worley_noise_float_2d_0', kind: 'compute', input: 'vec2 style 0', out: 'float' },
  { name: 'mx_worley_noise_float_2d_1', kind: 'compute', input: 'vec2 style 1', out: 'float' },
  { name: 'mx_worley_noise_float_3d_0', kind: 'compute', input: 'vec3 style 0', out: 'float' },
  { name: 'mx_worley_noise_float_3d_1', kind: 'compute', input: 'vec3 style 1', out: 'float' },
  { name: 'mx_worley_noise_vec2_2d', kind: 'compute', input: 'vec2 metric 1', out: 'float' },
  { name: 'mx_worley_noise_vec2_3d', kind: 'compute', input: 'vec3 metric 1', out: 'float' },
  { name: 'mx_worley_noise_vec3_2d', kind: 'compute', input: 'vec2 metric 0', out: 'float' },
  { name: 'mx_worley_noise_vec3_2d_m2', kind: 'compute', input: 'vec2 metric 2', out: 'float' },
  { name: 'mx_worley_noise_vec3_3d', kind: 'compute', input: 'vec3 metric 1', out: 'float' },
  { name: 'mx_worley_noise_vec3_style_2d', kind: 'compute', input: 'vec2 style 1 metric 0', out: 'float' },
  { name: 'mx_worley_noise_vec3_style_3d', kind: 'compute', input: 'vec3 style 0 metric 1', out: 'float' },
  { name: 'mx_unifiednoise2d', kind: 'compute', input: 'types 0..3, clamp 0', out: 'float' },
  { name: 'mx_unifiednoise2d_clamp', kind: 'compute', input: 'types 0..3, clamp 1', out: 'float' },
  { name: 'mx_unifiednoise2d_bool', kind: 'compute', input: 'types 0..3, clamp true', out: 'float' },
  { name: 'mx_unifiednoise3d', kind: 'compute', input: 'types 0..3, clamp 0', out: 'float' },
  { name: 'mx_unifiednoise3d_clamp', kind: 'compute', input: 'types 0..3, clamp 1', out: 'float' },
  // ---------- functions: BSDF and material ----------
  { name: 'f_schlick', kind: 'compute', input: 'f0, f90, dotVH', out: 'float' },
  { name: 'd_ggx', kind: 'compute', input: 'alpha, dotNH', out: 'float' },
  { name: 'd_ggx_anisotropic', kind: 'compute', input: 'alphaT, alphaB, dotNH, dotTH, dotBH', out: 'float' },
  { name: 'v_ggx', kind: 'compute', input: 'alpha, dotNL, dotNV', out: 'float' },
  { name: 'v_ggx_aniso', kind: 'compute', input: 'alphaT, alphaB, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL', out: 'float' },
  { name: 'schlick_to_f0', kind: 'compute', input: 'f, f90, dotVH', out: 'float' },
  { name: 'brdf_lambert', kind: 'compute', input: 'diffuseColor', out: 'float' },
  { name: 'brdf_eon', kind: 'compute', input: 'light, colour, roughness, normal, view', out: 'float' },
  { name: 'eon_albedo', kind: 'compute', input: 'colour, roughness, dotNV', out: 'float' },
  { name: 'brdf_ggx', kind: 'compute', input: 'light, f0, f90, roughness, normal, view', out: 'float' },
  { name: 'environment_brdf_multi', kind: 'compute', input: 'specularColor, specularF90, dfg', out: 'float' },
  { name: 'ltc_uv', kind: 'compute', input: 'N, V, roughness', out: 'float' },
  { name: 'ltc_evaluate', kind: 'compute', input: 'N, V, P, mInv, quad', out: 'float' },
  { name: 'ltc_evaluate_volume', kind: 'compute', input: 'P, quad', out: 'float' },
  { name: 'get_sh_irradiance', kind: 'compute', input: 'normal, 9 coefficients', out: 'float' },
  { name: 'convert', kind: 'compute', input: 'vec3 to vec2|vec3', out: 'float' },
  { name: 'convert_last', kind: 'compute', input: 'vec3 to vec3|vec4', out: 'float' },
  { name: 'convert_fallback', kind: 'compute', input: 'vec4 to vec2|vec3', out: 'float' },
  { name: 'convert_matrix', kind: 'compute', input: 'mat3 to mat3|mat4', out: 'float' },
  { name: 'convert_matrix_fallback', kind: 'compute', input: 'mat3 to mat2|mat4', out: 'float' },
  { name: 'element', kind: 'compute', input: 'array element 1', out: 'float' },
  { name: 'mx_worley_noise_float', kind: 'compute', input: 'vec2 dispatch', out: 'float' },
  { name: 'dfglut_user', kind: 'compute', input: 'dfg and user texture', out: 'float' },
  // ---------- MaterialX derivatives, Shapes and Timer in the fragment stage ----------
  { name: 'mx_aastep', kind: 'render', input: 'uv', out: 'float' },
  { name: 'mx_splitlr', kind: 'render', input: 'uv', out: 'float' },
  { name: 'mx_splittb', kind: 'render', input: 'uv', out: 'float' },
  { name: 'mx_heighttonormal', kind: 'render', input: 'uv height', out: 'float' },
  { name: 'mx_timer', kind: 'render', input: 'render time', out: 'float' },
  { name: 'shapeCircle_uv', kind: 'render', input: 'default uv', out: 'float' },
  { name: 'dfglut', kind: 'render', input: 'uv', out: 'float' },
  { name: 'environment_brdf', kind: 'render', input: 'uv', out: 'float' },
  { name: 'geometry_roughness', kind: 'render', input: 'geometry normals', out: 'float' },
  { name: 'roughness', kind: 'render', input: 'uv roughness', out: 'float' },
  { name: 'parallax', kind: 'render', input: 'uv normal, box', out: 'float' },
  { name: 'brdf_sheen', kind: 'render', input: 'uv light, properties', out: 'float' },
  { name: 'brdf_eon_ortho_back', kind: 'render', input: 'defaults, ortho back', out: 'float' },
  { name: 'brdf_sheen_ortho_back', kind: 'render', input: 'sheen, ortho back', out: 'float' },
  { name: 'brdf_ggx_ortho_back', kind: 'render', input: 'defaults, ortho back', out: 'float' },
  { name: 'dFdx', kind: 'render', input: 'uv.x', out: 'float' },
  { name: 'dFdy', kind: 'render', input: 'uv.y', out: 'float' },
  { name: 'fwidth', kind: 'render', input: 'uv.x', out: 'float' },
]

export function cases(T, data) {
  const { float, int, uint, vec2, vec3, vec4, ivec4, uvec4, bvec3, mat2, mat3, mat4, sin, cos, select, Fn } = T
  const idx = uint(T.instanceIndex)
  const x = float(T.instanceIndex)
  const f = x.mul(0.137).sub(4.1) // -4.1 .. 4.5
  // Exact binary fractions, so the large offsets inside some functions keep the same fractional bits.
  const p = x.mul(0.0234375).add(0.09375) // 0.094 .. 1.57
  const q = x.mul(0.015625).add(0.0078125) // 0.008 .. 0.992
  const e = x.mul(0.01).sub(0.3) // -0.3 .. 0.33
  const g = x.mul(0.001953125).add(2.0) // 2 .. 2.123
  const i = int(T.instanceIndex).sub(20)
  const v = vec3(p, x.mul(0.015).add(0.2), x.mul(0.01).add(0.3))
  const w = vec3(x.mul(0.013).add(0.5), x.mul(0.011).add(0.7), x.mul(0.017).add(0.9))
  const s = sin(p).mul(0.99)
  // Exact binary fractions, so bit-level rows do not change with a driver's fused multiply-add.
  const xs = x.mul(0.015625).sub(0.5) // -0.5 .. 0.484375
  const xc = x.mul(0.015625).sub(0.25) // -0.25 .. 0.734375
  const xb = x.mul(0.125).add(1.5) // 1.5 .. 9.375
  const xu = x.mul(0.015625) // 0 .. 0.984375
  const xv = x.mul(0.0078125) // 0 .. 0.4921875
  const xw = x.mul(0.00390625) // 0 .. 0.24609375
  const xy = x.mul(0.0078125).add(0.5) // 0.5 .. 0.9921875
  const unit = (a) => a.div(a.length())
  const rough = q.max(0.05)
  const spec = vec3(p, q, xs.abs().add(0.5))
  const dirL = unit(vec3(p, q.add(0.2), xs.abs().add(0.5)))
  const dirN = unit(vec3(xs.add(0.2), q, p))
  const dirV = unit(vec3(q.add(0.3), xs, p.add(0.1)))
  const ident3 = mat3(1, 0, 0, 0, 1, 0, 0, 0, 1)
  const p0 = vec3(-1, -1, 0)
  const p1 = vec3(1, -1, 0)
  const p2 = vec3(1, 1, 0)
  const p3 = vec3(-1, 1, 0)
  const pp = vec3(p.sub(0.5), q.sub(0.5), xs)
  const sh = (i) => vec3(p.add(i), q.sub(i), g.add(i * 0.5))
  const num = (x) => vec4(x, 0, 0, 0)
  const bits = (u) => vec4(float(u.shiftRight(16)), float(u.bitAnd(65535)), 0, 0)
  const bits2 = (u) => vec4(float(u.x.shiftRight(16)), float(u.x.bitAnd(65535)), float(u.y.shiftRight(16)), float(u.y.bitAnd(65535)))
  const bitsI = (v) => bits(uint(v))
  const u32 = (seed) => idx.mul(747796405).add(seed)
  const col = (m, k, n) => n === 2 ? vec4(m.element(0).x, m.element(0).y, m.element(1).x, m.element(1).y)
    : n === 4 ? vec4(m.element(k)) : vec4(m.element(k), 0)
  const m2 = () => mat2(g, g.mul(0.1), g.mul(0.3), g.mul(1.2))
  const m3 = () => mat3(g, x.mul(0.002), g.mul(0.3), x.mul(0.001), g.mul(0.2), x.mul(0.003), g.mul(0.1), x.mul(0.004), g.mul(0.4))
  const m4 = () => mat4(g, x.mul(0.002), g.mul(0.01), g.mul(0.02), x.mul(0.001), g.mul(0.5), x.mul(0.003), g.mul(0.04),
    g.mul(0.05), x.mul(0.004), g.mul(0.6), x.mul(0.005), g.mul(0.07), g.mul(0.08), x.mul(0.006), g.mul(0.7))
  const calc = {
    acos: () => num(s.acos()),
    acosh: () => num(g.acosh()),
    all: () => vec4(select(T.all(v.greaterThan(0.8)), 1, 0), 0, 0, 0),
    any: () => vec4(select(T.any(v.greaterThan(0.8)), 1, 0), 0, 0, 0),
    asin: () => num(s.asin()),
    asinh: () => num(f.asinh()),
    atan: () => num(f.atan()),
    atan2: () => num(p.atan(g)),
    atanh: () => num(s.atanh()),
    cbrt: () => num(f.cbrt()),
    ceil: () => num(f.ceil()),
    cosh: () => num(p.cosh()),
    degrees: () => num(f.degrees()),
    determinant3: () => num(m3().determinant()),
    determinant4: () => num(m4().determinant()),
    difference: () => vec4(T.difference(p, q), 0, 0, 0),
    distance: () => vec4(v.distance(w), 0, 0, 0),
    exp: () => num(e.exp()),
    exp2: () => num(e.exp2()),
    faceForward: () => vec4(T.faceForward(v, w, v.add(w)).normalize(), 0),
    faceforward: () => vec4(T.faceforward(v, w, v.add(w)).normalize(), 0),
    floor: () => num(f.floor()),
    fract: () => num(f.fract()),
    inverse2_0: () => col(m2().inverse(), 0, 2),
    inverse3_0: () => col(m3().inverse(), 0, 3),
    inverse3_1: () => col(m3().inverse(), 1, 3),
    inverse3_2: () => col(m3().inverse(), 2, 3),
    inverse4_0: () => col(m4().inverse(), 0, 4),
    inverse4_1: () => col(m4().inverse(), 1, 4),
    inverse4_2: () => col(m4().inverse(), 2, 4),
    inverse4_3: () => col(m4().inverse(), 3, 4),
    inverseSqrt: () => num(p.inverseSqrt()),
    inversesqrt: () => num(T.inversesqrt(p)),
    length: () => vec4(v.length(), 0, 0, 0),
    lengthSq: () => vec4(T.lengthSq(v), 0, 0, 0),
    log: () => num(p.log()),
    log2: () => num(p.log2()),
    negate: () => num(f.negate()),
    oneMinus: () => num(f.oneMinus()),
    methods1: () => num(float(0).add(q.exp().mul(0.1)).add(q.exp2().mul(0.2)).add(q.log().negate().mul(0.3)).add(p.log2().abs().mul(0.4)).add(p.inverseSqrt().mul(0.5)).add(f.floor().abs().mul(0.6)).add(f.ceil().abs().mul(0.7)).add(f.fract().mul(0.8)).add(q.tan().mul(0.9)).add(q.asin().mul(1.0)).add(q.acos().mul(1.1)).add(q.sinh().mul(1.2)).add(q.cosh().mul(1.3)).add(q.tanh().mul(1.4)).add(f.asinh().abs().mul(1.5)).add(p.add(1.5).acosh().mul(1.6)).add(q.mul(0.9).atanh().mul(1.7)).add(q.atan().mul(1.8)).add(q.atan(p).mul(1.9)).add(f.sign().add(2).mul(2.0)).add(f.round().abs().mul(2.1)).add(f.trunc().abs().mul(2.2)).add(f.negate().add(9).mul(2.3)).add(f.oneMinus().add(9).mul(2.4)).add(p.reciprocal().mul(2.5)).add(p.cbrt().mul(2.6))),
    methods2: () => num(float(0).add(q.radians().mul(0.1)).add(q.degrees().mul(0.2)).add(q.pow2().mul(0.3)).add(q.pow3().mul(0.4)).add(q.pow4().mul(0.5)).add(f.saturate().mul(0.6)).add(v.length().mul(0.7)).add(v.lengthSq().mul(0.8)).add(v.distance(w).mul(0.9)).add(p.difference(q).mul(1.0)).add(f.step(0.5).mul(1.1)).add(f.smoothstep(-1, 2).mul(1.2)).add(q.remap(0, 1, float(3), float(5)).mul(1.3)).add(f.remapClamp(-1, 2, float(1), float(4)).mul(1.4)).add(v.normalize().reflect(w.normalize()).x.abs().mul(1.5)).add(v.normalize().refract(w.normalize(), 0.9).x.abs().mul(1.6)).add(v.faceForward(w, v.add(w)).x.abs().mul(1.7)).add(v.xy.rand().mul(1.8)).add(v.greaterThan(0.4).all().select(float(1), float(2)).mul(1.9)).add(v.greaterThan(0.4).any().select(float(1), float(2)).mul(2.0)).add(p.label("a").setName("b").mul(2.1)).add(p.convert("vec2").y.mul(2.2))),
    pow2: () => num(f.pow2()),
    pow3: () => num(f.pow3()),
    pow4: () => num(f.pow4()),
    radians: () => num(f.radians()),
    reciprocal: () => num(p.reciprocal()),
    round: () => num(f.round()),
    saturate: () => num(f.saturate()),
    sign: () => num(f.sign()),
    sinh: () => num(p.sinh()),
    tan: () => num(p.tan()),
    tanh: () => num(p.tanh()),
    transpose3_0: () => col(m3().transpose(), 0, 3),
    transpose3_1: () => col(m3().transpose(), 1, 3),
    transpose3_2: () => col(m3().transpose(), 2, 3),
    trunc: () => num(f.trunc()),
    mixElement: () => vec4(T.mixElement(q, p, p.mul(2)), 0, 0, 0),
    rand: () => vec4(T.rand(vec2(p, q)), T.rand(vec2(q, p)), T.rand(vec2(p, p)), T.rand(vec2(q, q))),
    reflect: () => vec4(T.reflect(unit(vec3(p.add(0.5), g, g.add(0.4))), unit(v)), 0),
    refract: () => vec4(T.refract(unit(vec3(p.add(0.4), g.add(0.1), g.add(0.3))), unit(v), q.add(0.3)), 0),
    smoothstep: () => num(T.smoothstep(-1, 2, f)),
    smoothstepElement: () => num(T.smoothstepElement(f, -1, 2)),
    step: () => num(T.step(0.5, f)),
    stepElement: () => num(T.stepElement(f, 0.5)),
    transformDirection: () => vec4(T.transformDirection(m3(), v), 0),
    transformDirection2: () => vec4(T.transformDirection(m2(), v), 0),
    transformNormalByViewMatrix: () => vec4(T.transformNormalByViewMatrix(v, m4()), 0),
    transformNormalByInverseViewMatrix: () => vec4(T.transformNormalByInverseViewMatrix(v, m4()), 0),
    PI: () => vec4(T.PI, 0, 0, 0),
    PI2: () => vec4(T.PI2, 0, 0, 0),
    TWO_PI: () => vec4(T.TWO_PI, 0, 0, 0),
    HALF_PI: () => vec4(T.HALF_PI, 0, 0, 0),
    EPSILON: () => vec4(T.EPSILON, 0, 0, 0),
    INFINITY: () => vec4(T.INFINITY, 0, 0, 0),
    equal: () => vec4(select(v.equal(vec3(v.x, v.y.add(1), v.z)), 1, 0), 0),
    notEqual: () => vec4(select(v.notEqual(w), 1, 0), 0),
    lessThan: () => vec4(select(T.lessThan(v, w), 1, 0), 0),
    greaterThan: () => vec4(select(T.greaterThan(v, w), 1, 0), 0),
    lessThanEqual: () => vec4(select(T.lessThanEqual(v, w), 1, 0), 0),
    greaterThanEqual: () => vec4(select(T.greaterThanEqual(v, w), 1, 0), 0),
    not: () => vec4(select(T.not(v.lessThan(w)), 1, 0), 0),
    xor: () => vec4(select(T.xor(v.greaterThan(0.8).x, v.greaterThan(0.8).y), 1, 0), 0, 0, 0),
    bitAnd: () => vec4(float(i.bitAnd(6)), float(idx.bitAnd(12)), 0, 0),
    bitNot: () => vec4(float(i.bitNot()), 0, 0, 0),
    bitOr: () => vec4(float(i.bitOr(9)), float(idx.bitOr(9)), 0, 0),
    bitXor: () => vec4(float(i.bitXor(5)), float(idx.bitXor(5)), 0, 0),
    shiftLeft: () => vec4(float(i.shiftLeft(2)), 0, 0, 0),
    shiftRight: () => vec4(float(idx.shiftRight(1)), 0, 0, 0),
    incrementBefore: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.incrementBefore(a)
      return vec4(r, a, 0, 0)
    })(),
    decrementBefore: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.decrementBefore(a)
      return vec4(r, a, 0, 0)
    })(),
    increment: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.increment(a)
      return vec4(float(r), a, 0, 0)
    })(),
    decrement: () => Fn(() => {
      const a = x.mul(0.25).toVar()
      const r = T.decrement(a)
      return vec4(float(r), a, 0, 0)
    })(),
    hash: () => vec4(T.hash(u32(11)), T.hash(u32(2891336453)), T.hash(u32(1)), T.hash(u32(0))),
    triNoise3D: () => vec4(T.triNoise3D(vec3(f.mul(0.2), p, f.mul(0.1)), 0.7, g.add(0.3)), 0, 0, 0),
    gain: () => num(T.gain(q, 1.5)),
    parabola: () => num(T.parabola(q, 1.5)),
    pcurve: () => num(T.pcurve(q, 1.5, 2.0)),
    sinc: () => num(T.sinc(p, 1.4)),
    orthonormalBasis0: () => vec4(T.orthonormalBasis(unit(v)).element(0), 0),
    orthonormalBasis1: () => vec4(T.orthonormalBasis(unit(v)).element(1), 0),
    orthonormalBasis2: () => vec4(T.orthonormalBasis(unit(v)).element(2), 0),
    checker: () => vec4(T.checker(vec2(p.mul(3), q.mul(3))), 0, 0, 0),
    bitcast: () => bits(T.bitcast(xb, 'uint')),
    floatBitsToInt: () => bitsI(T.floatBitsToInt(xs)),
    floatBitsToUint: () => bits2(T.floatBitsToUint(vec2(xb, xs))),
    intBitsToFloat: () => bits(T.floatBitsToUint(T.intBitsToFloat(i.mul(1000003)))),
    uintBitsToFloat: () => bits(T.floatBitsToUint(T.uintBitsToFloat(idx.mul(747796405).add(12345)))),
    countLeadingZeros: () => vec4(float(T.countLeadingZeros(idx.mul(747796405).add(1))), float(T.countLeadingZeros(idx)), 0, 0),
    countOneBits: () => vec4(float(T.countOneBits(idx.mul(747796405).add(1))), 0, 0, 0),
    countTrailingZeros: () => vec4(float(T.countTrailingZeros(idx.mul(747796405).add(1))), float(T.countTrailingZeros(idx)), 0, 0),
    packHalf2x16: () => bits(T.packHalf2x16(vec2(xb, xs))),
    packSnorm2x16: () => bits(T.packSnorm2x16(vec2(xs, xc))),
    packUnorm2x16: () => bits(T.packUnorm2x16(vec2(xu, xy))),
    packSnorm4x8: () => bits(T.packSnorm4x8(vec4(xs, xc, xc.negate(), xy.mul(2).sub(1)))),
    packUnorm4x8: () => bits(T.packUnorm4x8(vec4(xu, xy, xv, xw))),
    unpackHalf2x16: () => {
      const u = idx.bitAnd(63).mul(65537).add(939538432)
      return vec4(T.unpackHalf2x16(u), 0, 0)
    },
    unpackSnorm2x16: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackSnorm2x16(u), 0, 0)
    },
    unpackUnorm2x16: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackUnorm2x16(u), 0, 0)
    },
    unpackSnorm4x8: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackSnorm4x8(u))
    },
    unpackUnorm4x8: () => {
      const u = idx.mul(747796405).add(12345)
      return vec4(T.unpackUnorm4x8(u))
    },
    dot4I8Packed: () => vec4(float(T.dot4I8Packed(idx.mul(747796405).add(12345), idx.mul(2654435761).add(99))), 0, 0, 0),
    dot4U8Packed: () => vec4(float(T.dot4U8Packed(idx.mul(747796405).add(12345), idx.mul(2654435761).add(99))), 0, 0, 0),
    pack4xI8: () => bits(T.pack4xI8(ivec4(i, i.add(1), i.sub(2), i.mul(3)))),
    pack4xI8Clamp: () => bits(T.pack4xI8Clamp(ivec4(i.mul(40), i.sub(10), i.add(20), i.mul(7)))),
    pack4xU8: () => bits(T.pack4xU8(uvec4(idx, idx.add(1), idx.mul(3), idx.add(200)))),
    pack4xU8Clamp: () => bits(T.pack4xU8Clamp(uvec4(idx.mul(10), idx.add(1), idx.mul(3), idx.add(200)))),
    unpack4xI8: () => vec4(T.unpack4xI8(idx.mul(747796405).add(12345))),
    unpack4xU8: () => vec4(T.unpack4xU8(idx.mul(747796405).add(12345))),
    mx_rotate2d: () => vec4(T.mx_rotate2d(vec2(p, q), g.mul(45)), 0, 0),
    mx_rotate3d: () => vec4(T.mx_rotate3d(v, g.mul(30), unit(w)), 0),
    mx_hsvtorgb: () => vec4(T.mx_hsvtorgb(vec3(p, q, q.add(0.4))), 0),
    mx_hsvtorgb_gray: () => vec4(T.mx_hsvtorgb(vec3(p, 0, q.add(0.4))), 0),
    mx_rgbtohsv_r: () => vec4(T.mx_rgbtohsv(vec3(p, q, g.mul(0.25))), 0),
    mx_rgbtohsv_g: () => vec4(T.mx_rgbtohsv(vec3(q, g.mul(0.25), p)), 0),
    mx_rgbtohsv_b: () => vec4(T.mx_rgbtohsv(vec3(g.mul(0.25), p, q)), 0),
    mx_rgbtohsv_gray: () => vec4(T.mx_rgbtohsv(vec3(p, p, p)), 0),
    mx_srgb_texture_to_lin_rec709: () => vec4(T.mx_srgb_texture_to_lin_rec709(vec3(q.mul(0.1), p, q)), 0),
    mx_add: () => num(T.mx_add(p, q)),
    mx_add_default: () => num(T.mx_add(p)),
    mx_subtract: () => num(T.mx_subtract(p, q)),
    mx_subtract_default: () => num(T.mx_subtract(p)),
    mx_multiply: () => num(T.mx_multiply(p, q)),
    mx_multiply_default: () => num(T.mx_multiply(p)),
    mx_divide: () => num(T.mx_divide(p, q)),
    mx_divide_default: () => num(T.mx_divide(p)),
    mx_modulo: () => num(T.mx_modulo(p, q)),
    mx_modulo_default: () => num(T.mx_modulo(p)),
    mx_power: () => num(T.mx_power(p, q)),
    mx_power_default: () => num(T.mx_power(p)),
    mx_atan2: () => num(T.mx_atan2(p, q)),
    mx_atan2_default: () => num(T.mx_atan2().add(p)),
    mx_invert: () => num(T.mx_invert(p, q)),
    mx_invert_default: () => num(T.mx_invert(p)),
    mx_ifgreater: () => num(T.mx_ifgreater(p, g.mul(0.3), f, q)),
    mx_ifgreatereq: () => num(T.mx_ifgreatereq(p, g.mul(0.35), f, q)),
    mx_ifequal: () => num(T.mx_ifequal(p.mul(8).floor(), p.mul(4).floor(), f, g)),
    mx_separate_x: () => num(T.mx_separate(vec4(v, g), 'x')),
    mx_separate_r: () => num(T.mx_separate(vec4(v, g), 'r')),
    mx_separate_out: () => num(T.mx_separate(vec4(v, g), 'outw')),
    mx_separate_all: () => vec4(T.mx_separate(vec4(v, g))),
    mx_place2d_srt: () => vec4(T.mx_place2d(vec2(p, q), vec2(0.2, 0.3), vec2(0.5, 0.8), g.mul(20), vec2(0.05, 0.07), 0), 0, 0),
    mx_place2d_trs: () => vec4(T.mx_place2d(vec2(p, q), vec2(0.2, 0.3), vec2(0.5, 0.8), g.mul(20), vec2(0.05, 0.07), 1), 0, 0),
    mx_safepower: () => num(T.mx_safepower(f, q)),
    mx_contrast: () => num(T.mx_contrast(f, q, 0.5)),
    mx_smoothstep: () => num(T.mx_smoothstep(f, -1, 2)),
    mx_smoothstep_rev: () => num(T.mx_smoothstep(f, 2, -1)),
    mx_transform_uv: () => vec4(T.mx_transform_uv(q, vec2(p, q), vec2(p, q)), 0, 0),
    mx_ramplr: () => num(T.mx_ramplr(f, p, vec2(p.mul(2).sub(1), q.mul(2).sub(1)))),
    mx_ramptb: () => num(T.mx_ramptb(f, p, vec2(p.mul(2).sub(1), q.mul(2).sub(1)))),
    mx_ramp4: () => num(T.mx_ramp4(f, p, q, g, vec2(p.mul(2).sub(1), q.mul(2).sub(1)))),
    mx_noise_float_2d: () => num(T.mx_noise_float(vec2(p.mul(7), q.mul(5)), q, 0.25)),
    mx_noise_float_3d: () => num(T.mx_noise_float(vec3(p.mul(6), q.mul(4), g.mul(0.7)), 1.3, 0.1)),
    mx_noise_vec3_2d: () => vec4(T.mx_noise_vec3(vec2(p.mul(7), q.mul(5)), 0.8, 0.2), 0),
    mx_noise_vec3_3d: () => vec4(T.mx_noise_vec3(vec3(p.mul(6), q.mul(4), g.mul(0.7)), q, 0.1), 0),
    mx_noise_vec4_2d: () => vec4(T.mx_noise_vec4(vec2(p.mul(7), q.mul(5)), 0.9, 0.3)),
    mx_noise_vec4_3d: () => vec4(T.mx_noise_vec4(vec3(p.mul(6), q.mul(4), g.mul(0.7)), 0.9, 0.3)),
    mx_cell_noise_float_2d: () => num(T.mx_cell_noise_float(vec2(p.mul(7), q.mul(5)))),
    mx_cell_noise_float_3d: () => num(T.mx_cell_noise_float(vec3(p.mul(6), q.mul(4), g.mul(0.7)))),
    mx_cell_noise_vec3_2d: () => vec4(T.mx_cell_noise_vec3(vec2(p.mul(7), q.mul(5))), 0),
    mx_cell_noise_vec3_3d: () => vec4(T.mx_cell_noise_vec3(vec3(p.mul(6), q.mul(4), g.mul(0.7))), 0),
    mx_fractal_noise_float_2d: () => num(T.mx_fractal_noise_float_2d(vec2(p.mul(3), q.mul(2)))),
    mx_fractal_noise_float: () => num(T.mx_fractal_noise_float(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 2, 2.5, 0.6, 0.7)),
    mx_fractal_noise_vec2: () => vec4(T.mx_fractal_noise_vec2(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 3, 2, 0.5, 1), 0, 0),
    mx_fractal_noise_vec3: () => vec4(T.mx_fractal_noise_vec3(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 2, 2, 0.5, 1), 0),
    mx_fractal_noise_vec4: () => vec4(T.mx_fractal_noise_vec4(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 3, 2, 0.5, 0.9)),
    mx_worley_noise_float_2d_0: () => num(T.mx_worley_noise_float_2d(vec2(p.mul(4), q.mul(3)), 0.8, 0)),
    mx_worley_noise_float_2d_1: () => num(T.mx_worley_noise_float_2d(vec2(p.mul(4), q.mul(3)), 0.6, 1)),
    mx_worley_noise_float_3d_0: () => num(T.mx_worley_noise_float_3d(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 0.9, 0)),
    mx_worley_noise_float_3d_1: () => num(T.mx_worley_noise_float_3d(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 0.7, 1)),
    mx_worley_noise_vec2_2d: () => vec4(T.mx_worley_noise_vec2(vec2(p.mul(4), q.mul(3)), 0.7), 0, 0),
    mx_worley_noise_vec2_3d: () => vec4(T.mx_worley_noise_vec2(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 0.7), 0, 0),
    mx_worley_noise_vec3_2d: () => vec4(T.mx_worley_noise_vec3(vec2(p.mul(4), q.mul(3)), 0.8, 0), 0),
    mx_worley_noise_vec3_2d_m2: () => vec4(T.mx_worley_noise_vec3(vec2(p.mul(4), q.mul(3)), 0.8, 2), 0),
    mx_worley_noise_vec3_3d: () => vec4(T.mx_worley_noise_vec3(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 0.8, 1), 0),
    mx_worley_noise_vec3_style_2d: () => vec4(T.mx_worley_noise_vec3_style(vec2(p.mul(4), q.mul(3)), 0.7, 1, 0), 0),
    mx_worley_noise_vec3_style_3d: () => vec4(T.mx_worley_noise_vec3_style(vec3(p.mul(3), q.mul(2), g.mul(0.5)), 0.7, 0, 1), 0),
    mx_unifiednoise2d: () => num(T.mx_unifiednoise2d(int(idx.bitAnd(3)), vec2(p.mul(2), q.mul(2)), vec2(2, 2), vec2(0.1, 0.2), 0.8, 0.1, 0.9, 0, 3, 2, 0.5, 1)),
    mx_unifiednoise2d_clamp: () => num(T.mx_unifiednoise2d(int(idx.bitAnd(3)), vec2(p.mul(2), q.mul(2)), vec2(2, 2), vec2(0.1, 0.2), 0.8, 0.1, 0.9, 1, 3, 2, 0.5, 1)),
    mx_unifiednoise2d_bool: () => num(T.mx_unifiednoise2d(int(idx.bitAnd(3)), vec2(p.mul(2), q.mul(2)), vec2(2, 2), vec2(0.1, 0.2), 0.8, 0.1, 0.9, true, 3, 2, 0.5, 1)),
    mx_unifiednoise3d: () => num(T.mx_unifiednoise3d(int(idx.bitAnd(3)), vec3(p.mul(2), q.mul(2), g.mul(0.5)), vec3(2, 2, 2), vec3(0.1, 0.2, 0.3), 0.8, 0.1, 0.9, 0, 2, 2, 0.5, 1)),
    mx_unifiednoise3d_clamp: () => num(T.mx_unifiednoise3d(int(idx.bitAnd(3)), vec3(p.mul(2), q.mul(2), g.mul(0.5)), vec3(2, 2, 2), vec3(0.1, 0.2, 0.3), 0.8, 0.1, 0.9, 1, 2, 2, 0.5, 1)),
    f_schlick: () => num(T.F_Schlick({ f0: p, f90: q, dotVH: xs })),
    d_ggx: () => num(T.D_GGX({ alpha: rough, dotNH: xs.abs() })),
    d_ggx_anisotropic: () => num(T.D_GGX_Anisotropic({ alphaT: rough, alphaB: p.mul(0.5).max(0.05), dotNH: xs.abs(), dotTH: p.mul(0.1), dotBH: q.mul(0.1) })),
    v_ggx: () => num(T.V_GGX_SmithCorrelated({ alpha: rough, dotNL: xs.abs(), dotNV: xs.mul(0.8).abs() })),
    v_ggx_aniso: () => num(T.V_GGX_SmithCorrelated_Anisotropic({ alphaT: rough, alphaB: p.mul(0.5).max(0.05), dotTV: xs.abs(), dotBV: xs.mul(0.7).abs(), dotTL: q.mul(0.2).abs(), dotBL: p.mul(0.3).abs(), dotNV: xs.mul(0.8).abs(), dotNL: xs.abs() })),
    schlick_to_f0: () => vec4(T.Schlick_to_F0(spec, q, xs), 0),
    brdf_lambert: () => vec4(T.BRDF_Lambert({ diffuseColor: spec }), 0),
    brdf_eon: () => vec4(T.BRDF_EON({ lightDirection: dirL, diffuseColor: spec, roughness: rough, normalView: dirN, viewDirection: dirV }), 0),
    eon_albedo: () => vec4(T.EON_DirectionalAlbedo({ diffuseColor: spec, roughness: rough, dotNV: xs.abs() }), 0),
    brdf_ggx: () => vec4(T.BRDF_GGX({ lightDirection: dirL, f0: spec, f90: q, roughness: rough, normalView: dirN, viewDirection: dirV }), 0),
    environment_brdf_multi: () => vec4(T.EnvironmentBRDF_MultiScattering({ specularColor: spec, specularF90: q, dfg: vec2(p, q) }), 0),
    ltc_uv: () => vec4(T.LTC_Uv({ N: dirN, V: dirV, roughness: rough }), 0, 0),
    ltc_evaluate: () => vec4(T.LTC_Evaluate({ N: dirN, V: dirV, P: pp, mInv: ident3, p0, p1, p2, p3 }), 0),
    ltc_evaluate_volume: () => vec4(T.LTC_Evaluate_Volume({ P: pp, p0, p1, p2, p3 }), 0),
    get_sh_irradiance: () => vec4(T.getShIrradianceAt(dirN, T.array([sh(0), sh(1), sh(2), sh(3), sh(4), sh(5), sh(6), sh(7), sh(8)])), 0),
    convert: () => vec4(T.convert(vec3(p, q, g), 'vec2|vec3'), 0),
    convert_last: () => vec4(T.convert(vec3(p, q, g), 'vec3|vec4'), 0),
    convert_fallback: () => vec4(T.convert(vec4(p, q, g, xs), 'vec2|vec3'), 0, 0),
    convert_matrix: () => vec4(T.convert(T.mat3(vec3(p, q, g), vec3(q, g, p), vec3(g, p, q)), 'mat3|mat4').mul(vec3(p, q, g)), 0),
    convert_matrix_fallback: () => vec4(T.convert(T.mat3(vec3(p, q, g), vec3(q, g, p), vec3(g, p, q)), 'mat2|mat4').mul(vec2(p, q)), 0, 0),
    element: () => num(T.element(T.array([p, q, g]), 1)),
    mx_worley_noise_float: () => num(T.mx_worley_noise_float(vec2(p.mul(4), q.mul(3)), 0.7, 0)),
    dfglut_user: () => {
      const fab = T.DFGLUT({ roughness: q, dotNV: xy })
      const tex = T.texture(data.texture, vec2(x.mul(0.05), q))
      return vec4(fab.x, fab.y, tex.x, 1)
    },
  }
  const render = {
    mx_aastep: () => {
      const u = T.uv()
      const value = u.x.mul(4).sub(1)
      return { fragment: vec4(T.mx_aastep(u.y, value), 0, 0, 1) }
    },
    mx_splitlr: () => {
      const u = T.uv()
      return { fragment: vec4(T.mx_splitlr(0.2, 0.8, 0.5, u), 0, 0, 1) }
    },
    mx_splittb: () => {
      const u = T.uv()
      return { fragment: vec4(T.mx_splittb(0.1, 0.9, 0.5, u), 0, 0, 1) }
    },
    mx_heighttonormal: () => {
      const u = T.uv()
      const h = u.x.mul(0.6).add(u.y.mul(0.4)).sin().mul(0.5).add(0.5)
      return { fragment: vec4(T.mx_heighttonormal(h, 2, u), 1) }
    },
    mx_timer: () => ({ fragment: vec4(T.vec3(T.mx_timer()), 1) }),
    shapeCircle_uv: () => ({ fragment: vec4(T.shapeCircle(), 0, 0, 1) }),
    dfglut: () => {
      const u = T.uv()
      const fab = T.DFGLUT({ roughness: u.x, dotNV: u.y })
      return { fragment: vec4(fab, 0, 1) }
    },
    environment_brdf: () => {
      const u = T.uv()
      const f = T.EnvironmentBRDF({ dotNV: u.y, specularColor: vec3(u.x, 0.3, u.y), specularF90: u.y, roughness: u.x })
      return { fragment: vec4(f, 1) }
    },
    geometry_roughness: () => ({ fragment: vec4(T.getGeometryRoughness(), 0, 0, 1) }),
    roughness: () => {
      const u = T.uv()
      return { fragment: vec4(T.getRoughness({ roughness: u.x.mul(1.5) }), 0, 0, 1) }
    },
    dFdx: () => { const u = T.uv(); return { fragment: vec4(T.dFdx(u.x), 0, 0, 1) } },
    dFdy: () => { const u = T.uv(); return { fragment: vec4(T.dFdy(u.y), 0, 0, 1) } },
    fwidth: () => { const u = T.uv(); return { fragment: vec4(T.fwidth(u.x.mul(2)), 0, 0, 1) } },
    brdf_sheen: () => {
      const u = T.uv()
      const node = T.Fn(() => {
        T.sheen.assign(vec3(u.x, u.y, 0.5))
        T.sheenRoughness.assign(u.x.max(0.05))
        return T.BRDF_Sheen({ lightDirection: T.normalize(vec3(u.x.mul(2).sub(1), u.y.mul(2).sub(1), 0.8)) })
      }, 'vec3')()
      return { fragment: vec4(node, 1) }
    },
    brdf_eon_ortho_back: () => {
      const u = T.uv()
      const node = T.BRDF_EON({ lightDirection: T.normalize(vec3(u.x.mul(2).sub(1), u.y.mul(2).sub(1), 0.8)),
        diffuseColor: vec3(u.x, u.y, 0.5), roughness: u.x.max(0.05) })
      return { fragment: vec4(node, 1) }
    },
    brdf_sheen_ortho_back: () => {
      const u = T.uv()
      const node = T.Fn(() => {
        T.sheen.assign(vec3(u.x, u.y, 0.5))
        T.sheenRoughness.assign(u.x.max(0.05))
        return T.BRDF_Sheen({ lightDirection: T.normalize(vec3(u.x.mul(2).sub(1), u.y.mul(2).sub(1), 0.8)) })
      }, 'vec3')()
      return { fragment: vec4(node, 1) }
    },
    brdf_ggx_ortho_back: () => {
      const u = T.uv()
      const node = T.BRDF_GGX({ lightDirection: T.normalize(vec3(u.x.mul(2).sub(1), u.y.mul(2).sub(1), 0.8)),
        f0: vec3(u.x, u.y, 0.5), f90: u.y, roughness: u.x.max(0.05) })
      return { fragment: vec4(node, 1) }
    },
    parallax: () => {
      const u = T.uv()
      const n = T.normalize(vec3(u.x.mul(2).sub(1), u.y.mul(2).sub(1), 0.7))
      const r = T.getParallaxCorrectNormal(n, vec3(200, 100, 100), vec3(0, -50, 0))
      return { fragment: vec4(r, 1) }
    },
  }
  return { compute: calc, render }
}
