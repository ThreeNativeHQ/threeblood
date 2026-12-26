struct Actor {
    model: mat4x4f,
    state: vec4f,
    bones: array<mat4x4f,9>,
}
struct Frame {
    clip: mat4x4f,
    eyeTime: vec4f,
    front: vec4f,
    info: vec4f,
    actors: array<Actor,9>
}
@group(0) @binding(0) var<storage,read> frame: Frame;
@group(1) @binding(0) var shadows: texture_depth_2d;
@group(1) @binding(1) var comparison: sampler_comparison;
@group(1) @binding(2) var palette: texture_2d<f32>;

const light = vec3f(-0.55,0.74,-0.39);
const sun = vec3f(1.16,0.95,0.72);

fn lightSpace(p: vec3f) -> vec4f {
    let east = normalize(cross(light,vec3f(0,1,0)));
    let up = cross(east,light);
    return vec4f(dot(east,p)/22.,dot(up,p)/22.,0.5-dot(light,p)/90.,1.);
}
struct Surface {
    @builtin(position) clip: vec4f,
    @location(0) world: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f,
    @location(3) @interpolate(flat) actor: u32,
}
struct Stone {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) color: vec3f
}
struct Rig {
    @location(0) position: vec3f,
    @location(1) normal: vec3f,
    @location(2) uv: vec2f,
    @location(3) joints: vec4u,
    @location(4) weights: vec4f
}
fn skin(v: Rig, i:u32) -> mat4x4f {
    let m = frame.actors[i].bones[v.joints.x]*v.weights.x +
        frame.actors[i].bones[v.joints.y]*v.weights.y +
        frame.actors[i].bones[v.joints.z]*v.weights.z +
        frame.actors[i].bones[v.joints.w]*v.weights.w;
    return frame.actors[i].model * m;
}
fn dead(i:u32) -> bool {
    return frame.actors[i].state.x <= 0 && frame.actors[i].state.y <= 0 && i != 0u;
}
@vertex fn castRig(v: Rig, @builtin(instance_index) i:u32) -> @builtin(position) vec4f {
    if dead(i) { return vec4f(2,2,2,1); }
    return lightSpace((skin(v,i)*vec4f(v.position,1)).xyz);
}
@vertex fn castStone(v:Stone) -> @builtin(position) vec4f {
    return lightSpace(v.position);
}
@vertex fn knight(v:Rig, @builtin(instance_index) i:u32) -> Surface {
    let m = skin(v,i);
    let world = m*vec4f(v.position,1.);
    var clip = frame.clip * world;
    if dead(i) { clip = vec4f(2,2,2,1); }
    return Surface(clip,world.xyz,(m*vec4f(v.normal,0.)).xyz,vec3f(v.uv,0),i);
}
@vertex fn terrain(v:Stone) -> Surface {
    return Surface(frame.clip*vec4f(v.position,1),v.position,v.normal,v.color,9u);
}
fn visibility(world:vec3f, n:vec3f) -> f32 {
    let p = lightSpace(world + n*0.021);
    let uv = p.xy * vec2f(0.5,-0.5) + 0.5;
    if max(abs(p.x),abs(p.y)) > 0.998 { return 1.; }
    var sum = 0.;
    for(var i=0u;i<4u;i++){
        let off = vec2f(f32(i&1u)-0.5,f32(i>>1u)-0.5)*0.00076;
        sum += textureSampleCompareLevel(shadows,comparison,uv+off,p.z-0.00022);
    }
    return sum*0.25;
}
fn fog(rgb:vec3f,world:vec3f) -> vec3f {
    let d = max(0.,distance(world,frame.eyeTime.xyz)-9.);
    let a = 1. - exp(-0.00039*d*d);
    let haze = mix(vec3f(0.60,0.62,0.79),vec3f(1.,0.793,0.596),smoothstep(32.,90.,d));
    return mix(rgb,haze,min(0.94,a));
}
@fragment fn lit(v:Surface) -> @location(0) vec4f {
    let n = normalize(v.normal);
    let view = normalize(frame.eyeTime.xyz-v.world);
    let shade = visibility(v.world,n);
    let key = max(0.,dot(n,light))*shade;
    var color = v.color;
    let isRig = v.actor < 9u;
    if isRig {
        let index = clamp(i32(v.color.x*16.),0,15);
        color = textureLoad(palette,vec2i(index,0),0).rgb;
        if v.actor > 0u {
            if index <= 4 { color = color.rbg * vec3f(1.64,0.56,0.70); }
            if index >= 5 && index <= 7 { color = vec3f(1.,0.24,0.085); }
            if index == 12 || index == 13 { color = vec3f(0.33,0.04,0.13); }
        }
    }
    let ambient = mix(vec3f(0.45,0.36,0.42),vec3f(0.71,0.81,1.0),n.y*0.5+0.5);
    var rgb = color * (ambient*0.80 + sun*key*0.73);
    let spec = pow(max(0.,dot(normalize(view+light),n)),26.)*shade;
    if isRig {
        let edge = pow(1.-abs(dot(n,view)),3.0);
        rgb += color * 0.17 + sun * (spec*0.42+edge*0.34);
        rgb = mix(rgb,vec3f(1.0,0.79,0.59),min(1.,frame.actors[v.actor].state.y*3.0));
        if color.g > 0.65 && color.r < 0.35 { rgb += color*0.45; }
    } else {
        rgb += sun*spec*0.09;
        if v.world.y < 0.08 && v.world.y >= -0.05 {
            for(var i=0u;i<9u;i++){
                if dead(i) { continue; }
                let delta = v.world.xz - frame.actors[i].model[3].xz;
                let d2 = dot(delta,delta);
                let state = frame.actors[i].state;
                rgb *= 1. - 0.37 * max(0.,1.-d2/0.74);
                if state.z == 2. && state.w < 0.32 {
                    let r = select(1.93,2.45,i==0u);
                    let alpha = (1.-smoothstep(0.015,0.072,abs(sqrt(d2)-r))) * 0.85;
                    rgb = mix(rgb,select(vec3f(1.,0.22,0.035),vec3f(0.34,1.,0.92),i==0u),alpha);
                }
            }
        }
    }
    return vec4f(fog(rgb,v.world),1.);
}
struct Sky { @builtin(position) clip: vec4f, @location(0) xy: vec2f }
@vertex fn sky(@builtin(vertex_index) i:u32) -> Sky {
    let p = array(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3))[i];
    return Sky(vec4f(p,1,1),p);
}
@fragment fn horizon(v:Sky) -> @location(0) vec4f {
    let f = frame.front;
    let forward = vec3f(f.x*cos(f.y), sin(f.y), f.z*cos(f.y));
    let right = vec3f(-f.z,0.,f.x);
    let ray = normalize(forward+0.487733*(v.xy.x*f.w*right+v.xy.y*cross(right,forward)));
    let t = max(0.,ray.y);
    let tint = mix(vec3f(1.,0.82,0.61),vec3f(0.38,0.60,0.81),smoothstep(0.,0.42,t));
    let dist = length(ray-normalize(vec3f(-0.46,0.16,-1.)));
    let glow = 0.28*exp(-5.*dist)+0.45*(1.-smoothstep(0.064,0.066,dist));
    return vec4f(tint+glow*vec3f(1.,0.84,0.48),1.);
}
