mod assets;
mod audio;
mod dfg;
mod effect;
mod exec;
mod gamepad;
mod input;
mod screen;

use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::{Duration, Instant};

use exec::{Canvas, Exec, Inbox};
use winit::application::ApplicationHandler;
use winit::dpi::PhysicalSize;
use winit::event::{DeviceEvent, DeviceId, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::window::{Window, WindowId};

const FRAME_CAPACITY: usize = 1 << 18;

struct Env {
    mode: String,
    out: Option<PathBuf>,
    view: String,
    freeze: f64,
    settle: f64,
    profile: f64,
    uncapped: bool,
    threads: u32,
    frames: u32,
    /// Milliseconds between two frames of a capture.
    step: f64,
    /// Frames before the first one of STRESS_FRAMES, with the clock stopped.
    hold: u32,
}

fn env_or(name: &str, default: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| default.to_string())
}

fn read_env() -> Result<Env, String> {
    for name in ["STRESS_CROWD", "STRESS_SHADOWS", "STRESS_AA"] {
        if std::env::var(name).as_deref() == Ok("0") {
            return Err(format!(
                "{name}=0 is not supported: the native host always draws the full stress scene"
            ));
        }
    }
    let threads = match env_or("STRESS_THREADS", "2").as_str() {
        "1" => 1,
        "2" => 2,
        other => return Err(format!("unknown STRESS_THREADS={other}")),
    };
    Ok(Env {
        mode: env_or("STRESS_MODE", ""),
        out: std::env::var("STRESS_OUT").ok().map(PathBuf::from),
        view: env_or("STRESS_VIEW", "orbit"),
        freeze: env_or("STRESS_FREEZE", "10").parse().unwrap_or(10.0),
        settle: env_or("STRESS_SETTLE", "60").parse().unwrap_or(60.0),
        profile: env_or("STRESS_PROFILE", "15").parse().unwrap_or(15.0),
        uncapped: env_or("STRESS_UNCAPPED", "0") == "1",
        threads,
        frames: env_or("STRESS_FRAMES", "2").parse().unwrap_or(2),
        step: env_or("STRESS_STEP", "0").parse().unwrap_or(0.0),
        hold: env_or("STRESS_HOLD", "0").parse().unwrap_or(0),
    })
}

fn view_code(name: &str) -> Result<u32, String> {
    match name {
        "orbit" => Ok(0),
        "close" => Ok(1),
        other => Err(format!("unknown STRESS_VIEW={other}")),
    }
}

/// The names have the order of FEATURES in src/render/renderer.blood.
const FEATURES: [Option<wgpu::Features>; 20] = [
    Some(wgpu::Features::DEPTH_CLIP_CONTROL), Some(wgpu::Features::DEPTH32FLOAT_STENCIL8), Some(wgpu::Features::TEXTURE_COMPRESSION_BC), Some(wgpu::Features::TEXTURE_COMPRESSION_BC_SLICED_3D),
    Some(wgpu::Features::TEXTURE_COMPRESSION_ETC2), Some(wgpu::Features::TEXTURE_COMPRESSION_ASTC), Some(wgpu::Features::TEXTURE_COMPRESSION_ASTC_SLICED_3D), Some(wgpu::Features::TIMESTAMP_QUERY),
    Some(wgpu::Features::INDIRECT_FIRST_INSTANCE), Some(wgpu::Features::SHADER_F16), Some(wgpu::Features::RG11B10UFLOAT_RENDERABLE), Some(wgpu::Features::BGRA8UNORM_STORAGE),
    Some(wgpu::Features::FLOAT32_FILTERABLE), Some(wgpu::Features::FLOAT32_BLENDABLE), Some(wgpu::Features::CLIP_DISTANCES), Some(wgpu::Features::DUAL_SOURCE_BLENDING), Some(wgpu::Features::SUBGROUP), None, None, None,
];
fn feature_bits(device: &wgpu::Device) -> u32 {
    // Bit 17 is core-features-and-limits, which each native device has.
    FEATURES.iter().enumerate().filter(|(_, one)| one.is_some_and(|one| device.features().contains(one))).fold(1 << 17, |bits, (i, _)| bits | 1 << i)
}
/// The names of FEATURES, as WebGPU spells them. The list of host/web/gpu/app.js.
const FEATURE_NAMES: [&str; 20] = [
    "depth-clip-control", "depth32float-stencil8", "texture-compression-bc", "texture-compression-bc-sliced-3d",
    "texture-compression-etc2", "texture-compression-astc", "texture-compression-astc-sliced-3d", "timestamp-query",
    "indirect-first-instance", "shader-f16", "rg11b10ufloat-renderable", "bgra8unorm-storage", "float32-filterable",
    "float32-blendable", "clip-distances", "dual-source-blending", "subgroups", "core-features-and-limits",
    "texture-formats-tier1", "texture-formats-tier2",
];
/// Input record 30, once at the start. host/web/gpu/adapter.js is the same for the browser.
fn adapter_record(adapter: &wgpu::Adapter, device: &wgpu::Device) -> Vec<u32> {
    let info = adapter.get_info();
    let vendor = match info.vendor {
        0 => String::new(),
        0x1002 | 0x1022 => "amd".into(),
        0x10de => "nvidia".into(),
        0x8086 => "intel".into(),
        0x13b5 => "arm".into(),
        0x5143 => "qualcomm".into(),
        0x106b => "apple".into(),
        0x10005 => "mesa".into(),
        other => format!("0x{other:04x}"),
    };
    let backend = format!("{:?}", info.backend).to_lowercase();
    let driver = format!("{} {}", info.driver, info.driver_info);
    let mut words = Vec::new();
    for value in [info.name.as_str(), &vendor, &backend, driver.trim()] {
        input::text(&mut words, value);
    }
    let limits = device.limits();
    let values = [
        limits.max_texture_dimension_1d as f64,
        limits.max_texture_dimension_2d as f64,
        limits.max_texture_dimension_3d as f64,
        limits.max_texture_array_layers as f64,
        limits.max_buffer_size as f64,
        limits.max_uniform_buffer_binding_size as f64,
        limits.max_storage_buffer_binding_size as f64,
        limits.max_compute_workgroup_storage_size as f64,
        limits.max_compute_invocations_per_workgroup as f64,
        limits.max_compute_workgroup_size_x as f64,
        limits.max_compute_workgroup_size_y as f64,
        limits.max_compute_workgroup_size_z as f64,
        limits.max_compute_workgroups_per_dimension as f64,
    ];
    words.push(values.len() as u32);
    for value in values {
        let bits = value.to_bits();
        words.extend([bits as u32, (bits >> 32) as u32]);
    }
    let on = feature_bits(device);
    let names: Vec<&str> = FEATURE_NAMES.iter().enumerate().filter(|(i, _)| on & (1 << i) != 0).map(|(_, name)| *name).collect();
    words.push(names.len() as u32);
    for name in names {
        input::text(&mut words, name);
    }
    words.extend([info.device, info.subgroup_min_size, graphics_memory(adapter)]);
    words
}
/// The device local memory heaps of a Vulkan adapter in MiB, 0 with another backend.
fn graphics_memory(adapter: &wgpu::Adapter) -> u32 {
    // Safety: the call only reads the memory properties of the physical device.
    let Some(adapter) = (unsafe { adapter.as_hal::<wgpu::hal::api::Vulkan>() }) else { return 0 };
    let instance = adapter.shared_instance().raw_instance();
    let memory = unsafe { instance.get_physical_device_memory_properties(adapter.raw_physical_device()) };
    let bytes: u64 = memory.memory_heaps[..memory.memory_heap_count as usize]
        .iter()
        // VK_MEMORY_HEAP_DEVICE_LOCAL_BIT
        .filter(|heap| heap.flags.as_raw() & 1 != 0)
        .map(|heap| heap.size)
        .sum();
    (bytes >> 20) as u32
}
fn request_device(
    instance: &wgpu::Instance,
    surface: Option<&wgpu::Surface<'_>>,
    inbox: &Arc<Inbox>,
) -> Result<(wgpu::Adapter, wgpu::Device, wgpu::Queue), String> {
    let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        power_preference: wgpu::PowerPreference::HighPerformance,
        compatible_surface: surface,
        ..Default::default()
    }))
    .map_err(|error| format!("no GPU adapter: {error}"))?;
    let info = adapter.get_info();
    // A test of the window runs on a virtual display, which has no GPU.
    if info.device_type == wgpu::DeviceType::Cpu && std::env::var_os("STRESS_CPU_ADAPTER").is_none() {
        return Err(format!(
            "refusing the CPU adapter {} ({:?})",
            info.name, info.backend
        ));
    }
    let supported = adapter.features();
    // r188 also asks for all WebGPU features that the adapter has.
    let mut required = FEATURES.iter().flatten().fold(wgpu::Features::empty(), |all, one| all | (supported & *one)) - wgpu::Features::TIMESTAMP_QUERY;
    if supported.contains(wgpu::Features::TIMESTAMP_QUERY)
        && supported.contains(wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS)
    {
        required |=
            wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS;
    }
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        label: Some("threeblood-host"),
        required_features: required,
        ..Default::default()
    }))
    .map_err(|error| format!("device request failed: {error}"))?;
    let faults = inbox.clone();
    device.on_uncaptured_error(Arc::new(move |error: wgpu::Error| faults.fault(&error.to_string())));
    let losses = inbox.clone();
    device.set_device_lost_callback(move |reason, message| losses.device_lost(&format!("{reason:?}: {message}")));
    Ok((adapter, device, queue))
}

// --- app library ---

type StartFn = unsafe extern "C" fn(f64, f64, f64, f64) -> u64;

/// The canvas at the start of the app: its size in pixels, and the pixels of one logical pixel.
#[derive(Clone, Copy)]
struct Start {
    width: f64,
    height: f64,
    scale: f64,
    /// feature_bits of the device.
    features: u32,
    /// The time of a capture. A window starts at the time of the process.
    time: Option<f64>,
}

type StressStartFn = unsafe extern "C" fn(f64, f64, *const u8, u64, u32) -> u64;
type ResizeFn = unsafe extern "C" fn(u64, f64, f64);
type FrameFn = unsafe extern "C" fn(u64, f64, *mut u32, u64) -> u32;
type ReportFn = unsafe extern "C" fn(u64, *mut u32, u64) -> u32;
type DisposeFn = unsafe extern "C" fn(u64);
type SeedFn = unsafe extern "C" fn(u32, u32, u32, u32);

fn host_entropy() -> Result<[u32; 4], String> {
    // A test compares pictures that use random numbers.
    if let Some(seed) = std::env::var("STRESS_SEED").ok().and_then(|text| text.parse().ok()) {
        return Ok([seed; 4]);
    }
    let mut bytes = [0u8; 16];
    std::fs::File::open("/dev/urandom")
        .and_then(|mut file| file.read_exact(&mut bytes))
        .map_err(|error| format!("host entropy: {error}"))?;
    Ok([
        u32::from_le_bytes(bytes[0..4].try_into().unwrap()),
        u32::from_le_bytes(bytes[4..8].try_into().unwrap()),
        u32::from_le_bytes(bytes[8..12].try_into().unwrap()),
        u32::from_le_bytes(bytes[12..16].try_into().unwrap()),
    ])
}

struct AppSource {
    _library: libloading::Library,
    frame_fn: FrameFn,
    /// Only the stress scene has a report and takes files.
    report_fn: Option<ReportFn>,
    resize_fn: ResizeFn,
    dispose_fn: DisposeFn,
    app: u64,
}

fn files_blob(assets: &Path) -> Result<Vec<u8>, String> {
    let names = ["mannequin.glb", "meshes.glb"];
    let mut out = Vec::new();
    out.extend_from_slice(&(names.len() as u32).to_le_bytes());
    for name in names {
        let path = assets.join(name);
        let bytes = std::fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        out.extend_from_slice(&(bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(&bytes);
        while out.len() % 4 != 0 {
            out.push(0);
        }
    }
    Ok(out)
}

impl AppSource {
    fn load(app_path: &Path, assets: Option<&Path>, view: u32, clock_start: Instant, at: Start) -> Result<Self, String> {
        if let Some(folder) = assets {
            assets::set_root(folder);
        }
        let library = unsafe { libloading::Library::new(app_path) }
            .map_err(|error| format!("{}: {error}", app_path.display()))?;
        let frame_fn: FrameFn = unsafe {
            *library
                .get::<FrameFn>(b"frame\0")
                .map_err(|error| format!("missing frame: {error}"))?
        };
        let seed_fn: SeedFn = unsafe {
            *library
                .get::<SeedFn>(b"seed_math\0")
                .map_err(|error| format!("missing seed_math: {error}"))?
        };
        let entropy = host_entropy()?;
        unsafe { seed_fn(entropy[0], entropy[1], entropy[2], entropy[3]) };
        if let Ok(tell) = unsafe { library.get::<unsafe extern "C" fn(u32)>(b"device_features\0") } {
            unsafe { tell(at.features) };
        }
        let report_fn = unsafe { library.get::<ReportFn>(b"report\0").ok().map(|report| *report) };
        let resize_fn: ResizeFn = unsafe {
            *library
                .get::<ResizeFn>(b"resize\0")
                .map_err(|error| format!("missing resize: {error}"))?
        };
        let dispose_fn: DisposeFn = unsafe {
            *library
                .get::<DisposeFn>(b"dispose\0")
                .map_err(|error| format!("missing dispose: {error}"))?
        };
        let missing = |error| format!("missing start: {error}");
        let app = if report_fn.is_some() {
            let files = files_blob(assets.ok_or("the stress scene needs <app.so> <assets dir>")?)?;
            let start = unsafe { library.get::<StressStartFn>(b"start\0").map_err(missing)? };
            unsafe { start(at.width, at.height, files.as_ptr(), files.len() as u64, view) }
        } else {
            let start = unsafe { library.get::<StartFn>(b"start\0").map_err(missing)? };
            let time = at.time.unwrap_or_else(|| clock_start.elapsed().as_secs_f64() * 1000.0);
            unsafe { start(at.width, at.height, time, at.scale) }
        };
        if app == 0 {
            return Err("start failed".into());
        }
        Ok(Self {
            _library: library,
            frame_fn,
            report_fn,
            resize_fn,
            dispose_fn,
            app,
        })
    }
}

impl AppSource {
    fn frame(&mut self, time_ms: f64, out: &mut [u32]) -> Result<usize, String> {
        let written = unsafe { (self.frame_fn)(self.app, time_ms, out.as_mut_ptr(), out.len() as u64) };
        if written != 16 || out[0] != 4 {
            return Err("Invalid frame".into());
        }
        Ok(16)
    }

    fn report(&self) -> Result<[u32; 6], String> {
        let mut values = [0u32; 6];
        let Some(report_fn) = self.report_fn else {
            return Ok(values);
        };
        let written = unsafe { report_fn(self.app, values.as_mut_ptr(), values.len() as u64) };
        if written < 6 {
            return Err("report failed".into());
        }
        Ok(values)
    }

    fn resize(&mut self, width: f64, height: f64) {
        unsafe { (self.resize_fn)(self.app, width, height) };
    }

    fn dispose(&mut self) {
        if self.app != 0 {
            unsafe { (self.dispose_fn)(self.app) };
            self.app = 0;
        }
    }
}

// --- frame packets and app thread ---

fn word_address(words: &[u32], at: usize) -> u64 {
    words[at] as u64 | ((words[at + 1] as u64) << 32)
}

fn set_address(words: &mut [u32], at: usize, value: u64) {
    words[at] = value as u32;
    words[at + 1] = (value >> 32) as u32;
}

/// The reads on the way: a ticket, the buffer and the place in the app.
type Reads = HashMap<u64, (u32, u64)>;

/// The app can overwrite its memory as soon as the packet leaves its thread.
#[derive(Default)]
struct Packet {
    staged: exec::Staged,
    large: Vec<usize>,
    words: Vec<u32>,
    app_ms: f64,
}

impl Packet {
    fn move_in(&mut self, at: usize, bytes: usize) {
        let from = word_address(&self.words, at) as *const u8;
        let start = self.words.len();
        self.words.resize(start + bytes.div_ceil(4), 0);
        // A stream without a command can have no address.
        if bytes != 0 {
            unsafe { std::ptr::copy_nonoverlapping(from, self.words[start..].as_mut_ptr().cast(), bytes) };
        }
        // An index in the packet until its size is final.
        set_address(&mut self.words, at, start as u64);
    }

    // An ID can still name the previous buffer while the renderer finishes its last frame.
    fn creates(&self, id: u32) -> bool {
        let mut at = self.words[7] as usize;
        let end = at + self.words[9] as usize;
        while at < end {
            let length = (self.words[at] >> 8) as usize;
            if length < 2 || at + length > end || self.words[at + 1] == id {
                return true;
            }
            at += length;
        }
        false
    }

    fn fill(&mut self, inbox: &Inbox, header: &[u32], reads: &mut Reads, ticket: &mut u64, places: &mut Vec<usize>) -> Result<(), String> {
        self.words.clear();
        self.words.extend_from_slice(header);
        places.clear();
        places.extend([7, 10, 13]);
        for at in [7, 10, 13] {
            self.move_in(at, self.words[at + 2] as usize * 4);
        }
        let (mut at, count) = (self.words[10] as usize, self.words[12] as usize);
        let start = at;
        let end = at + count;
        self.staged.clear();
        self.large.clear();
        while at < end {
            let (code, length) = (self.words[at] & 255, (self.words[at] >> 8) as usize);
            if length == 0 || at + length > end {
                return Err(format!("Invalid GPU command {code}"));
            }
            let write = match code {
                16 if length == 6 && self.words[at + 5] >= exec::STAGE_BYTES => {
                    self.large.push(at);
                    None
                }
                16 => Some((at + 3, 1)),
                17 => Some((at + 9, 1)),
                65 => Some((at + 1, 4)),
                _ => None,
            };
            if let Some((place, scale)) = write {
                self.move_in(place, self.words[place + 2] as usize * scale);
                places.push(place);
            }
            if code == 39 {
                *ticket += 1;
                reads.insert(*ticket, (self.words[at + 1], word_address(&self.words, at + 4)));
                set_address(&mut self.words, at + 4, *ticket);
            }
            at += length;
        }
        // A view schedules a write on drop. Validate the stream before taking any views.
        for i in 0..self.large.len() {
            let at = self.large[i];
            let (id, offset, count) = (self.words[at + 1], self.words[at + 2], self.words[at + 5]);
            let place = at + 3;
            if !self.creates(id) && let Some(mut view) = inbox.stage(id, offset, count) {
                let from = word_address(&self.words, place) as *const u8;
                view.copy_from_slice(unsafe { std::slice::from_raw_parts(from, count as usize) });
                self.staged.push_back((at - start, view));
                set_address(&mut self.words, place, 0);
            } else {
                self.move_in(place, count as usize);
                places.push(place);
            }
        }
        // The app can free the target of a read when it destroys the buffer.
        let (from, count) = (self.words[13] as usize, self.words[15] as usize);
        let gone = &self.words[from..from + count];
        reads.retain(|_, (id, _)| !gone.contains(id));
        let base = self.words.as_ptr() as u64;
        for &at in places.iter() {
            let address = base + word_address(&self.words, at) * 4;
            set_address(&mut self.words, at, address);
        }
        Ok(())
    }
}

enum Incoming {
    Frame(Packet),
    Error(String),
}

struct AppJob {
    app_path: PathBuf,
    assets: Option<PathBuf>,
    view: u32,
    capture: Option<Receiver<f64>>,
    ready: Sender<Result<[u32; 6], String>>,
    frames: mpsc::SyncSender<Incoming>,
    recycle: Receiver<Packet>,
    inbox: Arc<Inbox>,
    start: Start,
    size: Arc<Mutex<Option<(f64, f64)>>>,
    stop: Arc<AtomicBool>,
}

/// Returns the app, because its library must outlive this thread.
fn app_loop(job: AppJob) -> Option<AppSource> {
    let clock_start = Instant::now();
    let mut source = match AppSource::load(&job.app_path, job.assets.as_deref(), job.view, clock_start, job.start) {
        Ok(source) => source,
        Err(error) => {
            let _ = job.ready.send(Err(error));
            return None;
        }
    };
    let report = match source.report() {
        Ok(report) => report,
        Err(error) => {
            source.dispose();
            let _ = job.ready.send(Err(error));
            return Some(source);
        }
    };
    if job.ready.send(Ok(report)).is_err() {
        source.dispose();
        return Some(source);
    }
    let mut out = vec![0u32; FRAME_CAPACITY];
    let mut places = Vec::new();
    let (mut reads, mut ticket) = (Reads::new(), 0);
    let mut free = vec![Packet::default(), Packet::default()];
    'frames: loop {
        if job.stop.load(Ordering::Acquire) {
            break;
        }
        let mut packet = loop {
            if let Some(packet) = free.pop() {
                break packet;
            }
            match job.recycle.recv_timeout(Duration::from_millis(20)) {
                Ok(packet) => free.push(packet),
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    if job.stop.load(Ordering::Acquire) {
                        break 'frames;
                    }
                }
                Err(mpsc::RecvTimeoutError::Disconnected) => break 'frames,
            }
        };
        if job.stop.load(Ordering::Acquire) {
            break;
        }
        // Capture waits for readbacks and supplies its own clock, including hold and step.
        let time_ms = if let Some(clock) = &job.capture {
            let Ok(time) = clock.recv() else { break };
            time
        } else {
            clock_start.elapsed().as_secs_f64() * 1000.0
        };
        let frame_start = Instant::now();
        if let Some((width, height)) = job.size.lock().unwrap().take() {
            source.resize(width, height);
        }
        for (ticket, data) in job.inbox.take_reads() {
            if let Some((id, target)) = reads.remove(&ticket) {
                unsafe { std::ptr::copy_nonoverlapping(data.as_ptr(), target as *mut u8, data.len()) };
                job.inbox.push(exec::READ, &[id]);
            }
        }
        assets::poll(&job.inbox);
        job.inbox.feed(&mut out);
        let count = match source.frame(time_ms, &mut out) {
            Ok(count) => count,
            Err(error) => {
                let _ = job.frames.send(Incoming::Error(error));
                break;
            }
        };
        if let Err(error) = packet.fill(&job.inbox, &out[..count], &mut reads, &mut ticket, &mut places) {
            let _ = job.frames.send(Incoming::Error(error));
            break;
        }
        packet.app_ms = frame_start.elapsed().as_secs_f64() * 1000.0;
        if job.stop.load(Ordering::Acquire) {
            break;
        }
        if job.frames.send(Incoming::Frame(packet)).is_err() {
            break;
        }
    }
    source.dispose();
    Some(source)
}

struct AppThread {
    ready: Option<Receiver<Result<[u32; 6], String>>>,
    frames: Option<Receiver<Incoming>>,
    recycle: Option<mpsc::SyncSender<Packet>>,
    capture: Option<mpsc::SyncSender<f64>>,
    size: Arc<Mutex<Option<(f64, f64)>>>,
    stop: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<Option<AppSource>>>,
}

impl AppThread {
    fn spawn(
        app_path: PathBuf,
        assets: Option<PathBuf>,
        view: u32,
        inbox: Arc<Inbox>,
        start: Start,
    ) -> Result<(Self, [u32; 6]), String> {
        let (ready_tx, ready_rx) = mpsc::channel();
        let (frames_tx, frames_rx) = mpsc::sync_channel(0);
        let (recycle_tx, recycle_rx) = mpsc::sync_channel(2);
        let (capture, clock) = start.time.map(|_| mpsc::sync_channel(1)).unzip();
        let size = Arc::default();
        let stop = Arc::new(AtomicBool::new(false));
        let job = AppJob {
            app_path,
            assets,
            view,
            capture: clock,
            ready: ready_tx,
            frames: frames_tx,
            recycle: recycle_rx,
            inbox,
            start,
            size: Arc::clone(&size),
            stop: Arc::clone(&stop),
        };
        let handle = std::thread::Builder::new()
            .name("blood-app".into())
            .spawn(move || app_loop(job))
            .map_err(|error| format!("app thread: {error}"))?;
        let mut app = Self {
            ready: Some(ready_rx),
            frames: Some(frames_rx),
            recycle: Some(recycle_tx),
            capture,
            size,
            stop,
            handle: Some(handle),
        };
        let report = match app.ready.take().unwrap().recv() {
            Ok(Ok(report)) => report,
            Ok(Err(error)) => {
                app.shutdown();
                return Err(error);
            }
            Err(_) => {
                app.shutdown();
                return Err("app thread stopped before start".into());
            }
        };
        Ok((app, report))
    }

    fn recv(&self) -> Result<Packet, String> {
        match self.frames.as_ref().unwrap().recv() {
            Ok(Incoming::Frame(packet)) => Ok(packet),
            Ok(Incoming::Error(error)) => Err(error),
            Err(_) => Err("app thread stopped".into()),
        }
    }

    /// The app thread waits with a frame from before the device loss. The app sees the loss in the frame after it.
    fn recv_after_loss(&self) -> Result<Packet, String> {
        self.recycle(self.recv()?);
        self.recv()
    }

    fn recycle(&self, packet: Packet) {
        if let Some(sender) = &self.recycle {
            let _ = sender.send(packet);
        }
    }

    fn shutdown(&mut self) {
        self.stop.store(true, Ordering::Release);
        self.capture.take();
        self.frames.take();
        self.recycle.take();
        self.ready.take();
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

impl Drop for AppThread {
    fn drop(&mut self) {
        self.shutdown();
    }
}

enum Feed {
    Direct {
        source: AppSource,
        out: Vec<u32>,
    },
    Threaded {
        app: AppThread,
        packet: Option<Packet>,
    },
}

impl Feed {
    fn direct(source: AppSource) -> Self {
        Feed::Direct {
            source,
            out: vec![0u32; FRAME_CAPACITY],
        }
    }

    fn threaded(app: AppThread) -> Self {
        Feed::Threaded { app, packet: None }
    }

    fn pull(&mut self, time_ms: f64, painter: &mut Painter, wait: bool) -> Result<usize, String> {
        match self {
            Feed::Direct { source, out } => {
                painter.exec.collect(wait);
                assets::poll(&painter.inbox);
                painter.inbox.feed(out);
                source.frame(time_ms, out)
            }
            Feed::Threaded { app, packet } => {
                painter.exec.collect(wait);
                *packet = Some(if let Some(clock) = &app.capture {
                    clock.send(time_ms).map_err(|_| "app thread stopped")?;
                    app.recv()?
                } else if painter.inbox.is_lost() {
                    app.recv_after_loss()?
                } else {
                    app.recv()?
                });
                std::mem::swap(&mut painter.exec.staged, &mut packet.as_mut().unwrap().staged);
                Ok(16)
            }
        }
    }

    fn words(&self, count: usize) -> &[u32] {
        match self {
            Feed::Direct { out, .. } => &out[..count],
            Feed::Threaded { packet, .. } => &packet.as_ref().unwrap().words[..count],
        }
    }

    fn app_ms(&self) -> Option<f64> {
        match self {
            Feed::Direct { .. } => None,
            Feed::Threaded { packet, .. } => packet.as_ref().map(|packet| packet.app_ms),
        }
    }

    fn resize(&mut self, width: f64, height: f64) {
        match self {
            Feed::Direct { source, .. } => source.resize(width, height),
            Feed::Threaded { app, .. } => *app.size.lock().unwrap() = Some((width, height)),
        }
    }

    fn release(&mut self) {
        if let Feed::Threaded { app, packet } = self
            && let Some(packet) = packet.take()
        {
            app.recycle(packet);
        }
    }

    fn dispose(&mut self) {
        match self {
            Feed::Direct { source, .. } => source.dispose(),
            Feed::Threaded { app, packet } => {
                packet.take();
                app.shutdown();
            }
        }
    }
}

// --- one frame on the GPU ---

struct Painter {
    device: wgpu::Device,
    queue: wgpu::Queue,
    srgb: wgpu::TextureFormat,
    inbox: Arc<Inbox>,
    exec: Exec,
}

impl Painter {
    /// format is the canvas format without sRGB encoding.
    fn new(device: wgpu::Device, queue: wgpu::Queue, format: wgpu::TextureFormat, inbox: Arc<Inbox>) -> Self {
        Self {
            exec: Exec::new(device.clone(), queue.clone(), format, inbox.clone()),
            device,
            queue,
            srgb: format.add_srgb_suffix(),
            inbox,
        }
    }

    fn draw(&mut self, words: &[u32], texture: &wgpu::Texture) -> Result<(), String> {
        let view = |format| texture.create_view(&wgpu::TextureViewDescriptor { format: Some(format), ..Default::default() });
        let (srgb, plain) = (view(self.srgb), view(self.srgb.remove_srgb_suffix()));
        let canvas = Canvas { texture, view: &plain, srgb: &srgb };
        // A second thread can still send frames in the size before a resize.
        let old = self.exec.threaded && (words[2], words[3]) != (texture.width(), texture.height());
        self.exec.run(words, (words[2] > 0 && words[3] > 0 && !old).then_some(&canvas))
    }
}

// --- offscreen capture ---

fn read_pixels(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    texture: &wgpu::Texture,
    width: u32,
    height: u32,
) -> Result<Vec<u8>, String> {
    let unpadded = width * 4;
    let padded =
        unpadded.div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("read pixels"),
        size: padded as u64 * height as u64,
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("read pixels"),
    });
    encoder.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(padded),
                rows_per_image: Some(height),
            },
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
    queue.submit([encoder.finish()]);
    let slice = buffer.slice(..);
    slice.map_async(wgpu::MapMode::Read, |_| {});
    device
        .poll(wgpu::PollType::wait_indefinitely())
        .map_err(|error| format!("readback poll failed: {error}"))?;
    let data = slice
        .get_mapped_range()
        .map_err(|error| format!("readback map failed: {error}"))?;
    let mut pixels = Vec::with_capacity((unpadded * height) as usize);
    for row in 0..height {
        let start = (row * padded) as usize;
        pixels.extend_from_slice(&data[start..start + unpadded as usize]);
    }
    Ok(pixels)
}

fn write_png(path: &Path, width: u32, height: u32, pixels: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let file = std::fs::File::create(path).map_err(|error| error.to_string())?;
    let mut encoder = png::Encoder::new(std::io::BufWriter::new(file), width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|error| error.to_string())?;
    writer
        .write_image_data(pixels)
        .map_err(|error| error.to_string())?;
    Ok(())
}

fn draw_frames(feed: &mut Feed, env: &Env, painter: &mut Painter) -> Result<(u32, u32, Vec<u8>), String> {
    // A new texture for each frame, as the canvas of a window has.
    let mut target: Option<wgpu::Texture> = None;
    for frame in 0..env.hold + env.frames.max(1) {
        // The clock stands still while the files of the app arrive.
        if frame < env.hold {
            std::thread::sleep(Duration::from_millis(10));
        }
        let count = feed.pull(env.freeze * 1000.0 + f64::from(frame.saturating_sub(env.hold)) * env.step, painter, true)?;
        let words = feed.words(count);
        let (width, height) = (words[2], words[3]);
        if width == 0 || height == 0 {
            return Err("frame has zero size".into());
        }
        target = Some(painter.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("capture"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
            view_formats: &[wgpu::TextureFormat::Rgba8UnormSrgb],
            texture_binding_view_dimension: None,
        }));
        let result = painter.draw(words, target.as_ref().unwrap());
        feed.release();
        result?;
    }
    let texture = target.unwrap();
    let (width, height) = (texture.width(), texture.height());
    let pixels = read_pixels(&painter.device, &painter.queue, &texture, width, height)?;
    Ok((width, height, pixels))
}

/// The path of the picture of an extra canvas: out.png gives out-2.png.
fn sibling_path(path: &Path, id: u32) -> PathBuf {
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("capture");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("png");
    path.with_file_name(format!("{stem}-{id}.{ext}"))
}

fn offscreen(env: &Env, args: &[String], inbox: Arc<Inbox>) -> Result<(), String> {
    let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
    let (adapter, device, queue) = request_device(&instance, None, &inbox)?;
    inbox.push(30, &adapter_record(&adapter, &device));
    let start = Start { width: 1280.0, height: 720.0, scale: 1.0, features: feature_bits(&device), time: Some(env.freeze * 1000.0) };
    let (mut feed, _report) = open(env, args, &inbox, Instant::now(), start)?;
    let result = (|| {
        let mut painter = Painter::new(device, queue, wgpu::TextureFormat::Rgba8Unorm, inbox);
        painter.exec.threaded = matches!(feed, Feed::Threaded { .. });
        let (width, height, pixels) = draw_frames(&mut feed, env, &mut painter)?;
        let path = env
            .out
            .clone()
            .unwrap_or_else(|| PathBuf::from("shots/capture.png"));
        write_png(&path, width, height, &pixels)?;
        // A canvas target other than the page canvas gets a picture of its own.
        let surfaces = painter.exec.extra_surfaces();
        for (id, texture) in surfaces {
            let (wide, tall) = (texture.width(), texture.height());
            let pixels = read_pixels(&painter.device, &painter.queue, texture, wide, tall)?;
            let extra = sibling_path(&path, id);
            write_png(&extra, wide, tall, &pixels)?;
            eprintln!("wrote {}", extra.display());
        }
        eprintln!("wrote {}, {} live GPU objects", path.display(), painter.exec.live());
        Ok(())
    })();
    feed.dispose();
    result
}

// --- measure window ---

struct SurfaceGpu {
    _instance: wgpu::Instance,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    renderer: Painter,
    adapter_name: String,
}

struct Row {
    id: u64,
    frame_ms: f64,
    cpu_ms: f64,
    gpu_ms: Option<f64>,
}

struct MeasureApp {
    /// The app starts after the window, because it can use the window size at once.
    feed: Option<Feed>,
    args: Vec<String>,
    inbox: Arc<Inbox>,
    env: Env,
    report: [u32; 6],
    window: Option<Arc<Window>>,
    screen: screen::Screen,
    gamepads: Option<gamepad::Gamepads>,
    gpu: Option<SurfaceGpu>,
    rows: Vec<Row>,
    step: u8,
    clock_start: Instant,
    settle_start: Option<Instant>,
    profile_start: Option<Instant>,
    prev_present: Option<Instant>,
    flush_frames: u32,
    failed: bool,
    error: Option<String>,
}

fn srgb_pair(format: wgpu::TextureFormat) -> Option<wgpu::TextureFormat> {
    use wgpu::TextureFormat::*;
    match format {
        Bgra8Unorm => Some(Bgra8UnormSrgb),
        Rgba8Unorm => Some(Rgba8UnormSrgb),
        Bgra8UnormSrgb => Some(Bgra8UnormSrgb),
        Rgba8UnormSrgb => Some(Rgba8UnormSrgb),
        _ => None,
    }
}

/// The canvas texture of the next frame, or None when the window cannot show one now.
fn acquire(gpu: &SurfaceGpu) -> Result<Option<wgpu::SurfaceTexture>, String> {
    use wgpu::CurrentSurfaceTexture::*;
    match gpu.surface.get_current_texture() {
        Success(texture) | Suboptimal(texture) => Ok(Some(texture)),
        Outdated => {
            gpu.surface.configure(&gpu.renderer.device, &gpu.config);
            Ok(None)
        }
        Timeout | Occluded => Ok(None),
        Lost => Err("the surface was lost".into()),
        Validation => Err("surface texture validation error".into()),
    }
}

/// Runs the app only when its frame has a target. A frame that the app made cannot be lost: it creates
/// objects and writes data that later frames need.
fn with_target<T>(
    target: Result<Option<T>, String>,
    frame: impl FnOnce() -> Result<usize, String>,
) -> Result<Option<(T, usize)>, String> {
    target?.map(|target| frame().map(|count| (target, count))).transpose()
}

impl MeasureApp {
    /// No mode: show the app until the user closes the window.
    fn running(&self) -> bool {
        self.env.mode.is_empty()
    }

    fn fail(&mut self, error: String) {
        self.failed = true;
        if self.error.is_none() {
            self.error = Some(error);
        }
    }

    fn init_window(&mut self, event_loop: &ActiveEventLoop) -> Result<(), String> {
        let attributes = Window::default_attributes()
            .with_title("threeblood-host")
            .with_resizable(self.running())
            .with_inner_size(PhysicalSize::new(1280, 720));
        let window = Arc::new(
            event_loop
                .create_window(attributes)
                .map_err(|error| format!("window: {error}"))?,
        );
        let size = window.inner_size();
        let width = size.width.max(1);
        let height = size.height.max(1);
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let surface = instance
            .create_surface(window.clone())
            .map_err(|error| format!("surface: {error}"))?;
        let inbox = self.inbox.clone();
        input::window_created(size.width, size.height, window.scale_factor(), &inbox);
        let (adapter, device, queue) = request_device(&instance, Some(&surface), &inbox)?;
        inbox.push(30, &adapter_record(&adapter, &device));
        if !self.running() && (!device.features().contains(wgpu::Features::TIMESTAMP_QUERY)
            || !device
                .features()
                .contains(wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS))
        {
            return Err("timestamp queries are not available on this adapter".into());
        }
        let caps = surface.get_capabilities(&adapter);
        if caps.formats.is_empty() {
            return Err("surface offers no format".into());
        }
        let mut config_format = None;
        let mut view_formats = Vec::new();
        for format in caps.formats.iter().copied() {
            if let Some(srgb) = srgb_pair(format) {
                config_format = Some(format);
                view_formats.push(if srgb == format { srgb.remove_srgb_suffix() } else { srgb });
                break;
            }
        }
        let config_format = config_format.ok_or("surface offers no sRGB format")?;
        let present_mode = if self.env.uncapped {
            if !caps.present_modes.contains(&wgpu::PresentMode::Immediate) {
                return Err("surface does not support PresentMode::Immediate".into());
            }
            wgpu::PresentMode::Immediate
        } else {
            wgpu::PresentMode::AutoVsync
        };
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_DST | (caps.usages & wgpu::TextureUsages::COPY_SRC),
            format: config_format,
            color_space: wgpu::SurfaceColorSpace::Auto,
            width,
            height,
            present_mode,
            desired_maximum_frame_latency: 2,
            alpha_mode: caps
                .alpha_modes
                .first()
                .copied()
                .unwrap_or(wgpu::CompositeAlphaMode::Auto),
            view_formats,
        };
        surface.configure(&device, &config);
        let info = adapter.get_info();
        let adapter_name = format!("{} ({:?})", info.name, info.backend);
        let start = Start { width: width as f64, height: height as f64, scale: window.scale_factor(), features: feature_bits(&device), time: None };
        let (feed, report) = open(&self.env, &self.args, &inbox, self.clock_start, start)?;
        let mut renderer = Painter::new(device, queue, config_format.remove_srgb_suffix(), inbox);
        renderer.exec.threaded = matches!(feed, Feed::Threaded { .. });
        self.feed = Some(feed);
        self.report = report;
        if !self.running() {
            renderer.exec.measure();
        }
        self.gpu = Some(SurfaceGpu {
            _instance: instance,
            surface,
            config,
            renderer,
            adapter_name,
        });
        self.gamepads = gamepad::Gamepads::new();
        window.request_redraw();
        self.window = Some(window);
        Ok(())
    }

    fn tick(&mut self, event_loop: &ActiveEventLoop) {
        let begin = Instant::now();
        let _ = self.settle_start.get_or_insert(begin);
        let time_ms = self.clock_start.elapsed().as_secs_f64() * 1000.0;
        // A start that failed leaves no GPU, and the window has asked for a redraw already. The exit prints the reason.
        let (Some(gpu), Some(feed)) = (self.gpu.as_mut(), self.feed.as_mut()) else { return };
        // The app sees the device loss in one more frame. It cannot draw again, so this frame needs no target.
        if gpu.renderer.inbox.is_lost() {
            let _ = feed.pull(time_ms, &mut gpu.renderer, false);
            self.fail("the GPU device was lost".into());
            event_loop.exit();
            return;
        }
        if let Some(gamepads) = &mut self.gamepads {
            gamepads.poll(&gpu.renderer.inbox);
        }
        let acquired = acquire(gpu);
        let frame_start = Instant::now();
        let (texture, count) = match with_target(acquired, || feed.pull(time_ms, &mut gpu.renderer, false)) {
            Ok(Some(frame)) => frame,
            Ok(None) => return,
            Err(error) => {
                self.fail(error);
                event_loop.exit();
                return;
            }
        };
        let frame_call_ms = frame_start.elapsed().as_secs_f64() * 1000.0;
        let app_ms = feed.app_ms();
        let words = feed.words(count);
        let gpu = self.gpu.as_mut().unwrap();
        let draw_start = Instant::now();
        let result = gpu.renderer.draw(words, &texture.texture);
        let mut present_mode = gpu.config.present_mode;
        if let Some(window) = &self.window {
            for (code, args) in std::mem::take(&mut gpu.renderer.exec.screen) {
                if code == screen::SYNC && let Some(&count) = args.first() {
                    present_mode = if count == 0 { wgpu::PresentMode::AutoNoVsync } else { wgpu::PresentMode::Fifo };
                }
                self.screen.run(code, &args, window, event_loop, &gpu.renderer.inbox);
            }
        }
        let draw_ms = draw_start.elapsed().as_secs_f64() * 1000.0;
        gpu.renderer.queue.present(texture);
        // Reconfiguration requires the current surface texture to have been released.
        if present_mode != gpu.config.present_mode {
            gpu.config.present_mode = present_mode;
            gpu.surface.configure(&gpu.renderer.device, &gpu.config);
        }
        let now = Instant::now();
        let (frame_id, times) = gpu.renderer.exec.gpu_times();
        feed.release();
        if let Err(error) = result {
            self.fail(error);
            event_loop.exit();
            return;
        }
        let cpu_ms = match app_ms {
            Some(app_ms) => app_ms.max(draw_ms),
            None => frame_call_ms + draw_ms,
        };
        match self.step {
            _ if self.running() => {}
            0 => {
                if self.settle_start.unwrap().elapsed().as_secs_f64() >= self.env.settle {
                    self.step = 1;
                    self.profile_start = Some(now);
                }
            }
            1 => {
                let frame_ms = self
                    .prev_present
                    .map(|prev| now.duration_since(prev).as_secs_f64() * 1000.0)
                    .unwrap_or(cpu_ms);
                self.rows.push(Row {
                    id: frame_id,
                    frame_ms,
                    cpu_ms,
                    gpu_ms: None,
                });
                if self.profile_start.unwrap().elapsed().as_secs_f64() >= self.env.profile {
                    self.step = 2;
                }
            }
            _ => {
                if self.step == 2 {
                    self.flush_frames += 1;
                    let unresolved = self.rows.iter().filter(|row| row.gpu_ms.is_none()).count();
                    if !self.rows.is_empty() && (unresolved == 0 || self.flush_frames > 120) {
                        self.step = 3;
                        if unresolved > 0 {
                            self.fail(format!(
                                "{unresolved} profile frames had no GPU timestamp after {} extra frames",
                                self.flush_frames
                            ));
                        } else if let Err(error) = self.write_measure() {
                            self.fail(error);
                        }
                    } else if self.rows.is_empty() && self.flush_frames > 120 {
                        self.fail("profile window recorded no frames".into());
                        self.step = 3;
                    }
                }
            }
        }
        // After the push: a fast GPU can answer for this very frame.
        for (id, ms) in times {
            if let Some(row) = self.rows.iter_mut().rev().find(|row| row.id == id) {
                row.gpu_ms = Some(ms);
            }
        }
        self.prev_present = Some(now);
        if self.step >= 3 {
            event_loop.exit();
        }
    }

    fn write_measure(&self) -> Result<(), String> {
        let out = self
            .env
            .out
            .clone()
            .unwrap_or_else(|| PathBuf::from("shots/measure.csv"));
        let mut csv = String::from("FrameTime,CpuTime,GPUTime\n");
        for row in &self.rows {
            csv.push_str(&format!(
                "{:.4},{:.4},{:.4}\n",
                row.frame_ms,
                row.cpu_ms,
                row.gpu_ms.unwrap_or(f64::NAN)
            ));
        }
        let adapter = self
            .gpu
            .as_ref()
            .map(|gpu| gpu.adapter_name.replace('"', "'"))
            .unwrap_or_default();
        let threads = if matches!(&self.feed, Some(Feed::Threaded { .. })) {
            ", \"threads\": 2"
        } else {
            ""
        };
        let meta = format!(
            "{{\"built\": {{\"trees\": {}, \"rocks\": {}, \"houses\": {}, \"props\": {}, \"crowd\": {}}}, \"randomState\": {}, \"adapter\": \"{}\", \"viewport\": \"{}\"{threads}}}\n",
            self.report[0],
            self.report[1],
            self.report[2],
            self.report[3],
            self.report[4],
            self.report[5],
            adapter,
            self.gpu
                .as_ref()
                .map(|gpu| format!("{}x{}", gpu.config.width, gpu.config.height))
                .unwrap_or_default(),
        );
        let meta_path = out.with_extension("meta.json");
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
        }
        std::fs::write(&out, csv).map_err(|error| error.to_string())?;
        std::fs::write(&meta_path, meta).map_err(|error| error.to_string())?;
        eprintln!("wrote {} and {}", out.display(), meta_path.display());
        Ok(())
    }
}

impl ApplicationHandler for MeasureApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.gpu.is_some() {
            return;
        }
        if let Err(error) = self.init_window(event_loop) {
            self.fail(error);
            event_loop.exit();
        }
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        if let Some(gpu) = &self.gpu {
            input::window_event(&event, &gpu.renderer.inbox);
            if let (WindowEvent::Resized(_) | WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. }, Some(window)) =
                (&event, &self.window)
            {
                self.screen.changed(window, &gpu.renderer.inbox);
            }
        }
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(size) => {
                if let Some(gpu) = self.gpu.as_mut()
                    && size.width > 0
                    && size.height > 0
                {
                    gpu.config.width = size.width;
                    gpu.config.height = size.height;
                    gpu.surface.configure(&gpu.renderer.device, &gpu.config);
                    if let Some(feed) = self.feed.as_mut() {
                        feed.resize(size.width as f64, size.height as f64);
                    }
                }
            }
            WindowEvent::Focused(focused) => {
                if let (Some(window), Some(gpu)) = (&self.window, &self.gpu) {
                    self.screen.focus(focused, window, &gpu.renderer.inbox);
                }
            }
            WindowEvent::RedrawRequested => self.tick(event_loop),
            _ => {}
        }
    }

    fn device_event(&mut self, _event_loop: &ActiveEventLoop, _id: DeviceId, event: DeviceEvent) {
        if let (DeviceEvent::MouseMotion { delta }, Some(gpu)) = (event, &self.gpu) {
            input::motion(delta.0, delta.1, &gpu.renderer.inbox);
        }
    }

    fn about_to_wait(&mut self, event_loop: &ActiveEventLoop) {
        if let Some(window) = &self.window {
            match self.screen.wait(Instant::now()) {
                Some(next) => event_loop.set_control_flow(ControlFlow::WaitUntil(next)),
                None => {
                    event_loop.set_control_flow(ControlFlow::Wait);
                    window.request_redraw();
                }
            }
        }
    }
}

/// The app and its report, on this thread or on its own.
fn open(env: &Env, args: &[String], inbox: &Arc<Inbox>, clock_start: Instant, start: Start) -> Result<(Feed, [u32; 6]), String> {
    let path = args.first().ok_or("usage: threeblood-host <app.so> [assets dir]")?;
    let assets = args.get(1).map(PathBuf::from).or_else(|| {
        let folder = Path::new(path).with_file_name("assets");
        folder.is_dir().then_some(folder)
    });
    let view = view_code(&env.view)?;
    if env.threads == 2 {
        let (app, report) = AppThread::spawn(PathBuf::from(path), assets, view, inbox.clone(), start)?;
        return Ok((Feed::threaded(app), report));
    }
    let mut source = AppSource::load(Path::new(path), assets.as_deref(), view, clock_start, start)?;
    match source.report() {
        Ok(report) => Ok((Feed::direct(source), report)),
        Err(error) => {
            source.dispose();
            Err(error)
        }
    }
}

/// A window: the measure mode, or any app without a mode.
fn window(env: &Env, args: &[String]) -> Result<(), String> {
    let inbox = Arc::<Inbox>::default();
    let clock_start = Instant::now();
    (|| {
        let mut app = MeasureApp {
            feed: None,
            args: args.to_vec(),
            inbox,
            env: Env {
                mode: env.mode.clone(),
                out: env.out.clone(),
                view: env.view.clone(),
                freeze: env.freeze,
                settle: env.settle,
                profile: env.profile,
                uncapped: env.uncapped,
                threads: env.threads,
                frames: env.frames,
                step: env.step,
                hold: env.hold,
            },
            report: [0; 6],
            window: None,
            screen: screen::Screen::default(),
            gamepads: None,
            gpu: None,
            rows: Vec::new(),
            step: 0,
            clock_start,
            settle_start: None,
            profile_start: None,
            prev_present: None,
            flush_frames: 0,
            failed: false,
            error: None,
        };
        let event_loop = EventLoop::new().map_err(|error| format!("event loop: {error}"))?;
        let run = event_loop
            .run_app(&mut app)
            .map_err(|error| format!("event loop: {error}"));
        if let Some(feed) = app.feed.as_mut() {
            feed.dispose();
        }
        if let Some(error) = app.error {
            return Err(error);
        }
        run?;
        if app.failed {
            return Err("the window stopped with an error".into());
        }
        Ok(())
    })()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let result = (|| -> Result<(), String> {
        let env = read_env()?;
        let rest = args.get(1..).unwrap_or(&[]);
        match env.mode.as_str() {
            "capture" => {
                let inbox = Arc::<Inbox>::default();
                offscreen(&env, rest, inbox)
            }
            "measure" | "" => window(&env, rest),
            other => Err(format!("STRESS_MODE={other} is not handled yet")),
        }
    })();
    if let Err(error) = result {
        eprintln!("threeblood-host: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uploads_wait_for_their_frame() {
        let inbox = Arc::<Inbox>::default();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let (_, device, queue) = request_device(&instance, None, &inbox).unwrap();
        let mut exec = Exec::new(device, queue, wgpu::TextureFormat::Rgba8Unorm, inbox.clone());
        exec.threaded = true;
        const SIZE: u32 = 1024 * 1024;
        let create = [4 << 8 | 1, 4, SIZE, 12];
        let mut data = vec![0u32; SIZE as usize / 4];
        let zeros = vec![0u32; data.len()];
        let mut commands = [
            6 << 8 | 16, 4, 0, 0, 0, SIZE,
            6 << 8 | 39, 4, 0, 4, 0, 0,
            6 << 8 | 16, 4, 0, 0, 0, SIZE, // Must wait for the read above.
        ];
        set_address(&mut commands, 3, data.as_ptr() as u64);
        set_address(&mut commands, 15, zeros.as_ptr() as u64);
        let mut header = [0; 16];
        set_address(&mut header, 7, create.as_ptr() as u64);
        set_address(&mut header, 10, commands.as_ptr() as u64);
        header[12] = commands.len() as u32;
        let (mut reads, mut ticket, mut places) = (Reads::new(), 0, Vec::new());
        let mut packets: [Packet; 2] = Default::default();
        let mut largest = 0;
        for frame in (1..=200).step_by(2) {
            // Fill both before executing either, overwriting the app memory.
            for (i, packet) in packets.iter_mut().enumerate() {
                data[0] = frame + i as u32;
                header[9] = if data[0] == 1 { 4 } else { 0 };
                packet.fill(&inbox, &header, &mut reads, &mut ticket, &mut places).unwrap();
                if frame > 1 {
                    largest = largest.max(packet.words.len());
                }
            }
            data[0] = 0;
            for (i, packet) in packets.iter_mut().enumerate() {
                std::mem::swap(&mut exec.staged, &mut packet.staged);
                exec.run(&packet.words, None).unwrap();
                exec.collect(true);
                let expected = frame + i as u32;
                assert_eq!(inbox.take_reads(), [(expected as u64, expected.to_ne_bytes().to_vec())]);
            }
        }
        assert_eq!(largest, 16 + commands.len(), "warm uploads bypass the packet copy");
    }

    #[test]
    fn an_empty_stream_has_no_address() {
        let mut packet = Packet { words: vec![0, 0, 0], ..Packet::default() };
        packet.move_in(0, 0);
        assert_eq!(packet.words, [3, 0, 0]);
    }

    #[test]
    fn warm_packets_reuse_their_upload_and_relocation_storage() {
        let inbox = Inbox::default();
        let mut packet = Packet::default();
        let (mut places, mut reads, mut ticket) = (Vec::new(), Reads::new(), 0);
        let mut upload = 0u32;
        let mut write = [16 | (6 << 8), 1, 0, 0, 0, 4];
        set_address(&mut write, 3, &upload as *const u32 as u64);
        let mut header = [0; 16];
        set_address(&mut header, 10, write.as_ptr() as u64);
        header[12] = write.len() as u32;
        packet.fill(&inbox, &header, &mut reads, &mut ticket, &mut places).unwrap();
        let warm = (packet.words.capacity(), places.capacity());
        for frame in 1..=600 {
            upload = frame;
            packet.fill(&inbox, &header, &mut reads, &mut ticket, &mut places).unwrap();
            assert_eq!((packet.words.capacity(), places.capacity()), warm);
            assert_eq!(word_address(&packet.words, 19), packet.words[22..].as_ptr() as u64);
            assert_eq!(packet.words[22], upload);
        }
    }

    #[test]
    fn the_app_thread_sees_a_device_loss() {
        let inbox = Arc::<Inbox>::default();
        let (frames, received) = mpsc::sync_channel(0);
        let (recycle, _packets) = mpsc::sync_channel(2);
        let (made, first) = mpsc::channel();
        let input = inbox.clone();
        let handle = std::thread::spawn(move || {
            loop {
                let mut words = vec![0; 64];
                input.feed(&mut words);
                let _ = made.send(());
                if frames.send(Incoming::Frame(Packet { words, ..Packet::default() })).is_err() {
                    return None;
                }
            }
        });
        let mut app = AppThread {
            ready: None,
            frames: Some(received),
            recycle: Some(recycle),
            capture: None,
            size: Arc::default(),
            stop: Arc::default(),
            handle: Some(handle),
        };
        first.recv().unwrap();
        inbox.device_lost("gone");
        assert_ne!(app.recv_after_loss().unwrap().words[0], 0);
        app.shutdown();
    }

    #[test]
    fn a_skipped_canvas_texture_does_not_lose_a_frame() {
        let mut frames = 0;
        let mut step = |target| with_target(target, || { frames += 1; Ok(frames) });
        assert_eq!(step(Ok(None)), Ok(None));
        // The app makes its first frame, with its new objects, only now.
        assert_eq!(step(Ok(Some("texture"))), Ok(Some(("texture", 1))));
        assert_eq!(step(Ok(None)), Ok(None));
        assert_eq!(step(Ok(Some("texture"))), Ok(Some(("texture", 2))));
        assert!(step(Err("lost".into())).is_err());
    }
}
