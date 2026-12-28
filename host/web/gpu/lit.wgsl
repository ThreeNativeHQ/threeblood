// Lit MeshStandardMaterial and front-side shadow pass, adapted from threerust
// standard.wgsl and shadow.wgsl. The order of operations follows the r188 shader.

struct Frame {
    projection: mat4x4<f32>,
    view: mat4x4<f32>,
    ambient: vec4<f32>,
    sun_color: vec4<f32>,
    sun_direction_view: vec4<f32>,
    // x = camera near, y = shadow far, z = cascade count, w = 0
    near_shadow_cascades: vec4<f32>,
    cascade_start: vec4<f32>,
    cascade_end: vec4<f32>,
    shadow_matrices: array<mat4x4<f32>, 4>,
    shadow_normal_bias: vec4<f32>,
    shadow_bias: vec4<f32>,
    shadow_texel: vec4<f32>,
    shadow_clip: array<mat4x4<f32>, 4>,
};

struct Object {
    row0: vec4<f32>,
    row1: vec4<f32>,
    row2: vec4<f32>,
    material: u32,
    first_bone: u32,
    receive_shadow: u32,
    pad: u32,
};

struct Material {
    color: vec3<f32>,
    roughness: f32,
    emissive: vec3<f32>,
    metalness: f32,
};

struct Bone {
    row0: vec4<f32>,
    row1: vec4<f32>,
    row2: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> materials: array<Material>;
@group(0) @binding(2) var dfg_lut: texture_2d<f32>;
@group(0) @binding(3) var dfg_sampler: sampler;
@group(0) @binding(4) var shadow_maps: texture_depth_2d_array;
@group(0) @binding(5) var shadow_sampler: sampler_comparison;
@group(0) @binding(6) var<storage, read> bones: array<Bone>;
@group(1) @binding(0) var<storage, read> objects: array<Object>;
@group(2) @binding(0) var<uniform> shadow_clip: mat4x4<f32>;

struct VertexOutput {
    @builtin(position) clip_position: vec4<f32>,
    @location(0) normal_view: vec3<f32>,
    @location(1) position_view_direction: vec3<f32>,
    @location(2) position_view: vec3<f32>,
    @location(3) position_world: vec3<f32>,
    @location(4) @interpolate(flat) material_index: u32,
    @location(5) @interpolate(flat) receive_shadow: u32,
};

fn inverse_mat3(m: mat3x3<f32>) -> mat3x3<f32> {
    let a00 = m[0][0];
    let a01 = m[0][1];
    let a02 = m[0][2];
    let a10 = m[1][0];
    let a11 = m[1][1];
    let a12 = m[1][2];
    let a20 = m[2][0];
    let a21 = m[2][1];
    let a22 = m[2][2];

    let b01 = a22 * a11 - a12 * a21;
    let b11 = -a22 * a10 + a12 * a20;
    let b21 = a21 * a10 - a11 * a20;

    let det = a00 * b01 + a01 * b11 + a02 * b21;

    return mat3x3<f32>(
        b01, (-a22 * a01 + a02 * a21), (a12 * a01 - a02 * a11),
        b11, (a22 * a00 - a02 * a20), (-a12 * a00 + a02 * a10),
        b21, (-a21 * a00 + a01 * a20), (a11 * a00 - a01 * a10),
    ) * (1.0 / det);
}

fn interleaved_gradient_noise(position: vec2<f32>) -> f32 {
    return fract(52.9829189 * fract(dot(position, vec2<f32>(0.06711056, 0.00583715))));
}

fn vogel_disk(sample_index: i32, samples_count: i32, phi: f32) -> vec2<f32> {
    let angle = f32(sample_index) * 2.399963229728653 + phi;
    return vec2<f32>(cos(angle), sin(angle)) * vec2<f32>(sqrt((f32(sample_index) + 0.5) / f32(samples_count)));
}

fn visibility_ggx(alpha: f32, dot_nl: f32, dot_nv: f32) -> f32 {
    let a = alpha * alpha;
    return 0.5 / max(
        dot_nl * sqrt(a + (1.0 - a) * (dot_nv * dot_nv)) + dot_nv * sqrt(a + (1.0 - a) * (dot_nl * dot_nl)),
        0.000001,
    );
}

fn distribution_ggx(alpha: f32, dot_nh: f32) -> f32 {
    let a = alpha * alpha;
    let d = 1.0 - (dot_nh * dot_nh) * (1.0 - a);
    return (a / (d * d)) * 0.3183098861837907;
}

fn scattering_dielectric(specular_color: vec3<f32>, specular_f90: f32, dfg: vec2<f32>) -> vec3<f32> {
    let c0 = specular_color * vec3<f32>(dfg.x) + vec3<f32>(specular_f90 * dfg.y);
    let c1 = specular_color + (vec3<f32>(1.0) - specular_color) * vec3<f32>(0.047619);
    let c2 = 1.0 - (dfg.x + dfg.y);
    return c0 + ((c0 * c1) / (vec3<f32>(1.0) - vec3<f32>(c2) * c1)) * vec3<f32>(c2);
}

fn mat4_from_rows(row0: vec4<f32>, row1: vec4<f32>, row2: vec4<f32>) -> mat4x4<f32> {
    return mat4x4<f32>(
        vec4<f32>(row0.x, row1.x, row2.x, 0.0),
        vec4<f32>(row0.y, row1.y, row2.y, 0.0),
        vec4<f32>(row0.z, row1.z, row2.z, 0.0),
        vec4<f32>(row0.w, row1.w, row2.w, 1.0),
    );
}

fn bone_mat4(index: u32) -> mat4x4<f32> {
    let b = bones[index];
    return mat4_from_rows(b.row0, b.row1, b.row2);
}

fn skin_matrix(first_bone: u32, joints: vec4<u32>, weights: vec4<f32>) -> mat4x4<f32> {
    return weights.x * bone_mat4(first_bone + joints.x)
        + weights.y * bone_mat4(first_bone + joints.y)
        + weights.z * bone_mat4(first_bone + joints.z)
        + weights.w * bone_mat4(first_bone + joints.w);
}

fn main_output(
    object: Object,
    position_world: vec3<f32>,
    normal_world: vec3<f32>,
    material_index: u32,
    receive_shadow: u32,
) -> VertexOutput {
    let normal_view = normalize((frame.view * vec4<f32>(normal_world, 0.0)).xyz);
    let position_view = (frame.view * vec4<f32>(position_world, 1.0)).xyz;
    var output: VertexOutput;
    output.clip_position = frame.projection * vec4<f32>(position_view, 1.0);
    output.normal_view = normal_view;
    output.position_view_direction = -position_view;
    output.position_view = position_view;
    output.position_world = position_world;
    output.material_index = material_index;
    output.receive_shadow = receive_shadow;
    return output;
}

@vertex
fn vertex_main(
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(4) object_index: u32,
) -> VertexOutput {
    let object = objects[object_index];
    let world = mat4_from_rows(object.row0, object.row1, object.row2);
    let position_world = (world * vec4<f32>(position, 1.0)).xyz;
    let normal_matrix = transpose(inverse_mat3(mat3x3<f32>(world[0].xyz, world[1].xyz, world[2].xyz)));
    let normal_world = normalize(normal_matrix * normal);
    return main_output(object, position_world, normal_world, object.material, object.receive_shadow);
}

@vertex
fn vertex_skinned_main(
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) joints: vec4<u32>,
    @location(3) weights: vec4<f32>,
    @location(4) object_index: u32,
) -> VertexOutput {
    let object = objects[object_index];
    let skin = skin_matrix(object.first_bone, joints, weights);
    let position_world = (skin * vec4<f32>(position, 1.0)).xyz;
    let normal_world = normalize(mat3x3<f32>(skin[0].xyz, skin[1].xyz, skin[2].xyz) * normal);
    return main_output(object, position_world, normal_world, object.material, object.receive_shadow);
}

@vertex
fn shadow_vertex_main(
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(4) object_index: u32,
) -> @builtin(position) vec4<f32> {
    let object = objects[object_index];
    let world = mat4_from_rows(object.row0, object.row1, object.row2);
    return shadow_clip * (world * vec4<f32>(position, 1.0));
}

@vertex
fn shadow_vertex_skinned_main(
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) joints: vec4<u32>,
    @location(3) weights: vec4<f32>,
    @location(4) object_index: u32,
) -> @builtin(position) vec4<f32> {
    let object = objects[object_index];
    let skin = skin_matrix(object.first_bone, joints, weights);
    return shadow_clip * (skin * vec4<f32>(position, 1.0));
}

@fragment
fn fragment_main(input: VertexOutput) -> @location(0) vec4<f32> {
    let material = materials[input.material_index];
    let diffuse_color = vec4<f32>(material.color, 1.0);
    let metalness = material.metalness;
    let normal_view_geometry = normalize(input.normal_view);

    // 1. Roughness gains the screen-space derivative of the normal.
    let derivative = max(abs(dpdx(normal_view_geometry)), abs(dpdy(normal_view_geometry)));
    let roughness = min(
        max(material.roughness, 0.045) + max(max(derivative.x, derivative.y), derivative.z),
        1.0,
    );

    let specular_color = vec3<f32>(0.04);
    let specular_color_blended = mix(vec3<f32>(0.04), diffuse_color.xyz, metalness);
    let specular_f90 = 1.0;
    let diffuse_contribution = diffuse_color.xyz * (1.0 - metalness);
    let emissive_color = material.emissive;

    // Only front-face materials: no normal flip.
    let normal_view = normal_view_geometry;
    let view_direction = normalize(input.position_view_direction);
    let n_dot_v = clamp(dot(normal_view, view_direction), 0.0, 1.0);

    // 2. The DFG lookup gives the environment response; the direct light does not use it.
    let dfg = textureSampleLevel(dfg_lut, dfg_sampler, vec2<f32>(roughness, n_dot_v), 0.0).xy;
    let multi_scattering_compensation = specular_color_blended * vec3<f32>((1.0 / (dfg.x + dfg.y)) - 1.0) + vec3<f32>(1.0);
    let total_scattering_dielectric = scattering_dielectric(specular_color, specular_f90, dfg);

    // 4. Ambient light also makes radiance for the specular part.
    let irradiance = frame.ambient.xyz;
    let radiance = frame.ambient.xyz / vec3<f32>(3.141592653589793);

    // Shadows: one cascade covers each depth slice; the last covering cascade wins.
    let camera_near = frame.near_shadow_cascades.x;
    let shadow_far = frame.near_shadow_cascades.y;
    let linear_depth = (input.position_view.z + camera_near) / (camera_near - shadow_far);
    var shadow_value = 1.0;
    if frame.near_shadow_cascades.z > 0.5 {
        let normal_world = normalize((vec4<f32>(normal_view, 0.0) * frame.view).xyz);
        let phi = interleaved_gradient_noise(input.clip_position.xy) * 6.28318530718;
        for (var i = 0; i < 4; i = i + 1) {
            let shadow_position = frame.shadow_matrices[i] * vec4<f32>(
                input.position_world + normal_world * frame.shadow_normal_bias[i],
                1.0,
            );
            let projected = shadow_position.xyz / shadow_position.w;
            let coord = vec3<f32>(projected.x, 1.0 - projected.y, projected.z + frame.shadow_bias[i]);
            let in_range = linear_depth >= frame.cascade_start[i] && linear_depth <= frame.cascade_end[i];
            let inside = in_range
                && coord.x >= 0.0 && coord.x <= 1.0
                && coord.y >= 0.0 && coord.y <= 1.0
                && coord.z <= 1.0;
            // Sample with clamped coordinates so the hardware call sits in uniform control flow,
            // then throw the result away when the point is outside the shadow box.
            let uv = clamp(coord.xy, vec2<f32>(0.0), vec2<f32>(1.0));
            let depth = clamp(coord.z, 0.0, 1.0);
            let texel = frame.shadow_texel[i];
            var sum = 0.0;
            for (var sample = 0; sample < 5; sample = sample + 1) {
                let offset = vogel_disk(sample, 5, phi) * texel;
                sum = sum + textureSampleCompare(shadow_maps, shadow_sampler, uv + offset, i32(i), depth);
            }
            let pcf = select(1.0, sum * 0.2, inside);
            if in_range {
                shadow_value = pcf;
            }
        }
    }
    shadow_value = select(1.0, shadow_value, input.receive_shadow > 0u);

    // 3. Direct diffuse is multiplied by 1 - F, direct specular by the compensation.
    let alpha = max(roughness, 0.045);
    let alpha_sq = alpha * alpha;
    var direct_diffuse = vec3<f32>(0.0);
    var direct_specular = vec3<f32>(0.0);
    let light_direction = normalize(frame.sun_direction_view.xyz);
    let sun_color = frame.sun_color.xyz;
    let light_shadow = shadow_value;
    let n_dot_l = clamp(dot(normal_view, light_direction), 0.0, 1.0);
    let direct_irradiance = vec4<f32>(n_dot_l) * vec4<f32>(sun_color, 1.0) * light_shadow;

    let half_vector = normalize(light_direction + view_direction);
    let v_dot_h = clamp(dot(view_direction, half_vector), 0.0, 1.0);
    let schlick = exp2(((v_dot_h * -5.55473) - 6.98316) * v_dot_h);
    let fresnel_direct = (specular_color * (1.0 - schlick)) + vec3<f32>(specular_f90 * schlick);
    direct_diffuse = direct_diffuse
        + direct_irradiance.xyz
            * (diffuse_contribution * vec3<f32>(0.3183098861837907))
            * (vec3<f32>(1.0) - fresnel_direct);

    let n_dot_h = clamp(dot(normal_view, half_vector), 0.0, 1.0);
    let fresnel_specular = (specular_color_blended * (1.0 - schlick)) + vec3<f32>(specular_f90 * schlick);
    direct_specular = direct_specular
        + direct_irradiance.xyz
            * ((fresnel_specular * vec3<f32>(visibility_ggx(alpha_sq, n_dot_l, n_dot_v)))
                * vec3<f32>(distribution_ggx(alpha_sq, n_dot_h)))
            * multi_scattering_compensation;

    let ambient_occlusion = 1.0;
    let diffuse_poly = (((ambient_occlusion * (diffuse_contribution * vec3<f32>(2.0404) - vec3<f32>(0.3324)))
        + (diffuse_contribution * vec3<f32>(-4.7951) + vec3<f32>(0.6417))) * ambient_occlusion
        + (diffuse_contribution * vec3<f32>(2.7552) + vec3<f32>(0.6903))) * ambient_occlusion;
    let indirect_diffuse = ((irradiance * max(diffuse_poly, vec3<f32>(ambient_occlusion)))
        * (diffuse_contribution * vec3<f32>(0.3183098861837907)))
        * (vec3<f32>(1.0) - total_scattering_dielectric);

    let indirect_specular_radiance = radiance
        * mix(total_scattering_dielectric, scattering_dielectric(diffuse_color.xyz, specular_f90, dfg), metalness);
    let specular_occlusion = clamp(
        ambient_occlusion
            - (1.0 - pow(n_dot_v + ambient_occlusion, exp2(-(1.0 - (roughness * -16.0))))),
        0.0,
        1.0,
    );
    let specular_poly = (((specular_occlusion * (specular_color_blended * vec3<f32>(2.0404) - vec3<f32>(0.3324)))
        + (specular_color_blended * vec3<f32>(-4.7951) + vec3<f32>(0.6417))) * specular_occlusion
        + (specular_color_blended * vec3<f32>(2.7552) + vec3<f32>(0.6903))) * specular_occlusion;
    let indirect_specular = indirect_specular_radiance * max(specular_poly, vec3<f32>(specular_occlusion));

    let outgoing_light = (direct_diffuse + indirect_diffuse) + (direct_specular + indirect_specular);
    let color = max(outgoing_light + emissive_color, vec3<f32>(0.0));
    return vec4<f32>(color, 1.0);
}
