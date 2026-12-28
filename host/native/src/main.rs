mod assets;
mod audio;
mod basic;
mod dfg;
mod exec;
mod frame;
mod input;

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::{Duration, Instant};

use basic::Basic;
use exec::{Canvas, Exec, Inbox};
use frame::LitRenderer;
use winit::application::ApplicationHandler;
use winit::dpi::PhysicalSize;
use winit::event::WindowEvent;
use winit::event_loop::{ActiveEventLoop, EventLoop};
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
    let threads = match env_or("STRESS_THREADS", "1").as_str() {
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
    })
}

fn view_code(name: &str) -> Result<u32, String> {
    match name {
        "orbit" => Ok(0),
        "close" => Ok(1),
        other => Err(format!("unknown STRESS_VIEW={other}")),
    }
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
    if info.device_type == wgpu::DeviceType::Cpu {
        return Err(format!(
            "refusing the CPU adapter {} ({:?})",
            info.name, info.backend
        ));
    }
    let supported = adapter.features();
    // tsl compute shaders use subgroups when the adapter has them, as in r188.
    let mut required = supported & wgpu::Features::SUBGROUP;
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

// --- replay dump ---

struct ReplayView {
    name: String,
    words: Vec<u32>,
    memory: Vec<u8>,
}

struct Reader<'a> {
    data: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    fn bytes(&mut self, len: usize) -> Result<&'a [u8], String> {
        if self.at + len > self.data.len() {
            return Err("truncated dump".into());
        }
        let out = &self.data[self.at..self.at + len];
        self.at += len;
        Ok(out)
    }
    fn u32(&mut self) -> Result<u32, String> {
        let bytes = self.bytes(4)?;
        Ok(u32::from_le_bytes(bytes.try_into().unwrap()))
    }
    fn u64(&mut self) -> Result<u64, String> {
        let bytes = self.bytes(8)?;
        Ok(u64::from_le_bytes(bytes.try_into().unwrap()))
    }
}

fn read_dump(path: &Path) -> Result<Vec<ReplayView>, String> {
    let bytes = std::fs::read(path).map_err(|error| format!("{}: {error}", path.display()))?;
    let mut reader = Reader { data: &bytes, at: 0 };
    if reader.bytes(8)? != b"TBLITD1\0" {
        return Err("not a threeblood dump".into());
    }
    let count = reader.u32()? as usize;
    let mut views = Vec::with_capacity(count);
    for _ in 0..count {
        let name_len = reader.u32()? as usize;
        let name = String::from_utf8(reader.bytes(name_len)?.to_vec())
            .map_err(|_| "invalid view name".to_string())?;
        let word_count = reader.u32()? as usize;
        let raw = reader.bytes(word_count * 4)?;
        let words = raw
            .chunks_exact(4)
            .map(|c| u32::from_le_bytes(c.try_into().unwrap()))
            .collect();
        let memory_len = reader.u64()? as usize;
        let memory = reader.bytes(memory_len)?.to_vec();
        views.push(ReplayView {
            name,
            words,
            memory,
        });
    }
    Ok(views)
}

fn is_dump(path: &Path) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut magic = [0u8; 8];
    std::io::Read::read_exact(&mut file, &mut magic).is_ok() && &magic == b"TBLITD1\0"
}

fn select_view(mut views: Vec<ReplayView>, name: &str) -> Result<ReplayView, String> {
    let index = if !views.iter().any(|v| v.name == name) && views.len() == 1 {
        0
    } else {
        views
            .iter()
            .position(|v| v.name == name)
            .ok_or_else(|| {
                let names: Vec<&str> = views.iter().map(|v| v.name.as_str()).collect();
                format!("no view {name} (have {})", names.join(", "))
            })?
    };
    Ok(views.swap_remove(index))
}

fn add_address(words: &mut [u32], base: u64) {
    let old = words[0] as u64 | ((words[1] as u64) << 32);
    let new = old.wrapping_add(base);
    words[0] = new as u32;
    words[1] = (new >> 32) as u32;
}

fn relocate(words: &mut [u32], base: u64) -> Result<(), String> {
    if words.len() < 7 || words[6] as usize > words.len() {
        return Err("Invalid frame".into());
    }
    let end = words[6] as usize;
    let mut at = 7usize;
    while at < end {
        match words[at] {
            10 => {
                if at + 9 > end {
                    return Err("Invalid lit command".into());
                }
                add_address(&mut words[at + 2..at + 4], base);
                add_address(&mut words[at + 5..at + 7], base);
                at += 9;
            }
            11 => {
                if at + 7 > end {
                    return Err("Invalid lit command".into());
                }
                add_address(&mut words[at + 2..at + 4], base);
                at += 7;
            }
            12 => {
                if at + 9 > end {
                    return Err("Invalid lit command".into());
                }
                let cascades = words[at + 3] as usize;
                at += 9;
                for _ in 0..cascades {
                    let count = *words.get(at).ok_or("Invalid lit command")? as usize;
                    at += 1 + count * 3;
                    if at > end {
                        return Err("Invalid lit command".into());
                    }
                }
                let count = *words.get(at).ok_or("Invalid lit command")? as usize;
                at += 1 + count * 3;
                if at > end {
                    return Err("Invalid lit command".into());
                }
            }
            _ => return Err("Invalid lit command".into()),
        }
    }
    Ok(())
}

fn load_replay(path: &Path, view_name: &str) -> Result<ReplayView, String> {
    let mut view = select_view(read_dump(path)?, view_name)?;
    let base = view.memory.as_ptr() as u64;
    relocate(&mut view.words, base)?;
    Ok(view)
}

// --- app library ---

type StartFn = unsafe extern "C" fn(f64, f64, f64) -> u64;
type StressStartFn = unsafe extern "C" fn(f64, f64, *const u8, u64, u32) -> u64;
type ResizeFn = unsafe extern "C" fn(u64, f64, f64);
type FrameFn = unsafe extern "C" fn(u64, f64, *mut u32, u64) -> u32;
type ReportFn = unsafe extern "C" fn(u64, *mut u32, u64) -> u32;
type DisposeFn = unsafe extern "C" fn(u64);
type SeedFn = unsafe extern "C" fn(u32, u32, u32, u32);

fn host_entropy() -> Result<[u32; 4], String> {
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
    fn load(app_path: &Path, assets: Option<&Path>, view: u32, clock_start: Instant) -> Result<Self, String> {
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
            unsafe { start(1280.0, 720.0, files.as_ptr(), files.len() as u64, view) }
        } else {
            let start = unsafe { library.get::<StartFn>(b"start\0").map_err(missing)? };
            let startup_ms = clock_start.elapsed().as_secs_f64() * 1000.0;
            unsafe { start(1280.0, 720.0, startup_ms) }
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

enum Source {
    App(AppSource),
    Replay(ReplayView),
}

impl Source {
    fn frame(&mut self, time_ms: f64, out: &mut [u32]) -> Result<usize, String> {
        match self {
            Source::App(app) => {
                let written = unsafe {
                    (app.frame_fn)(app.app, time_ms, out.as_mut_ptr(), out.len() as u64)
                };
                if written == 0 || written as usize > out.len() {
                    return Err("frame failed".into());
                }
                Ok(written as usize)
            }
            Source::Replay(view) => {
                if view.words.len() > out.len() {
                    return Err("frame does not fit".into());
                }
                out[..view.words.len()].copy_from_slice(&view.words);
                Ok(view.words.len())
            }
        }
    }

    fn report(&self) -> Result<[u32; 6], String> {
        match self {
            Source::App(app) => {
                let mut values = [0u32; 6];
                let Some(report_fn) = app.report_fn else {
                    return Ok(values);
                };
                let written =
                    unsafe { report_fn(app.app, values.as_mut_ptr(), values.len() as u64) };
                if written < 6 {
                    return Err("report failed".into());
                }
                Ok(values)
            }
            Source::Replay(_) => Ok([0; 6]),
        }
    }

    fn resize(&mut self, width: f64, height: f64) {
        if let Source::App(app) = self {
            unsafe { (app.resize_fn)(app.app, width, height) };
        }
    }

    fn dispose(&mut self) {
        if let Source::App(app) = self
            && app.app != 0
        {
            unsafe { (app.dispose_fn)(app.app) };
            app.app = 0;
        }
    }
}

// --- frame packets and app thread ---

fn command_end(words: &[u32]) -> Result<usize, String> {
    if words.len() < 7 || words[6] < 7 || words[6] as usize > words.len() {
        return Err("Invalid frame".into());
    }
    Ok(words[6] as usize)
}

fn word_address(words: &[u32], at: usize) -> u64 {
    words[at] as u64 | ((words[at + 1] as u64) << 32)
}

fn set_address(words: &mut [u32], at: usize, value: u64) {
    words[at] = value as u32;
    words[at + 1] = (value >> 32) as u32;
}

fn copy_ranges(words: &[u32], data: &mut Vec<u8>) -> Result<(), String> {
    let end = command_end(words)?;
    let mut at = 7usize;
    let mut append = |at: usize, len: usize| {
        if len > 0 {
            let address = word_address(words, at);
            let bytes = unsafe { std::slice::from_raw_parts(address as *const u8, len) };
            data.extend_from_slice(bytes);
        }
    };
    while at < end {
        match words[at] {
            10 => {
                if at + 9 > end {
                    return Err("Invalid lit command".into());
                }
                append(at + 2, words[at + 4] as usize);
                append(at + 5, words[at + 7] as usize * 4);
                at += 9;
            }
            11 => {
                if at + 7 > end {
                    return Err("Invalid lit command".into());
                }
                append(at + 2, words[at + 4] as usize);
                at += 7;
            }
            12 => {
                if at + 9 > end {
                    return Err("Invalid lit command".into());
                }
                let cascades = words[at + 3] as usize;
                at += 9;
                for _ in 0..cascades {
                    let count = *words.get(at).ok_or("Invalid lit command")? as usize;
                    at += 1 + count * 3;
                    if at > end {
                        return Err("Invalid lit command".into());
                    }
                }
                let count = *words.get(at).ok_or("Invalid lit command")? as usize;
                at += 1 + count * 3;
                if at > end {
                    return Err("Invalid lit command".into());
                }
            }
            _ => return Err("Invalid lit command".into()),
        }
    }
    Ok(())
}

fn repack(words: &mut [u32], base: u64, total: usize) -> Result<(), String> {
    let end = command_end(words)?;
    let mut at = 7usize;
    let mut offset = 0usize;
    while at < end {
        match words[at] {
            10 => {
                if at + 9 > end {
                    return Err("Invalid lit command".into());
                }
                let vertex_bytes = words[at + 4] as usize;
                let index_bytes = words[at + 7] as usize * 4;
                set_address(words, at + 2, base + offset as u64);
                offset += vertex_bytes;
                set_address(words, at + 5, base + offset as u64);
                offset += index_bytes;
                at += 9;
            }
            11 => {
                if at + 7 > end {
                    return Err("Invalid lit command".into());
                }
                let bytes = words[at + 4] as usize;
                set_address(words, at + 2, base + offset as u64);
                offset += bytes;
                at += 7;
            }
            12 => {
                if at + 9 > end {
                    return Err("Invalid lit command".into());
                }
                let cascades = words[at + 3] as usize;
                at += 9;
                for _ in 0..cascades {
                    let count = *words.get(at).ok_or("Invalid lit command")? as usize;
                    at += 1 + count * 3;
                    if at > end {
                        return Err("Invalid lit command".into());
                    }
                }
                let count = *words.get(at).ok_or("Invalid lit command")? as usize;
                at += 1 + count * 3;
                if at > end {
                    return Err("Invalid lit command".into());
                }
            }
            _ => return Err("Invalid lit command".into()),
        }
    }
    if offset != total {
        return Err("Invalid lit command".into());
    }
    Ok(())
}

struct Packet {
    words: Vec<u32>,
    data: Vec<u8>,
    app_ms: f64,
}

impl Packet {
    fn fill(&mut self, source: &[u32]) -> Result<(), String> {
        self.words.clear();
        self.words.extend_from_slice(source);
        self.data.clear();
        copy_ranges(&self.words, &mut self.data)?;
        let base = self.data.as_ptr() as u64;
        repack(&mut self.words, base, self.data.len())
    }
}

enum Incoming {
    Frame(Packet),
    Error(String),
}

struct AppJob {
    app_path: PathBuf,
    assets: PathBuf,
    view: u32,
    frozen_ms: Option<f64>,
    ready: Sender<Result<[u32; 6], String>>,
    frames: mpsc::SyncSender<Incoming>,
    recycle: Receiver<Packet>,
    retired: Sender<Source>,
    stop: Arc<AtomicBool>,
}

fn app_loop(job: AppJob) {
    let clock_start = Instant::now();
    let mut source = Source::App(match AppSource::load(&job.app_path, Some(&job.assets), job.view, clock_start) {
        Ok(source) => source,
        Err(error) => {
            let _ = job.ready.send(Err(error));
            return;
        }
    });
    let report = match source.report() {
        Ok(report) => report,
        Err(error) => {
            source.dispose();
            let _ = job.ready.send(Err(error));
            let _ = job.retired.send(source);
            return;
        }
    };
    if job.ready.send(Ok(report)).is_err() {
        source.dispose();
        let _ = job.retired.send(source);
        return;
    }
    let mut out = vec![0u32; FRAME_CAPACITY];
    let mut free = vec![
        Packet {
            words: Vec::with_capacity(FRAME_CAPACITY),
            data: Vec::new(),
            app_ms: 0.0,
        },
        Packet {
            words: Vec::with_capacity(FRAME_CAPACITY),
            data: Vec::new(),
            app_ms: 0.0,
        },
    ];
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
        let frame_start = Instant::now();
        let time_ms = job
            .frozen_ms
            .unwrap_or_else(|| frame_start.duration_since(clock_start).as_secs_f64() * 1000.0);
        let count = match source.frame(time_ms, &mut out) {
            Ok(count) => count,
            Err(error) => {
                let _ = job.frames.send(Incoming::Error(error));
                break;
            }
        };
        if let Err(error) = packet.fill(&out[..count]) {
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
    let _ = job.retired.send(source);
}

struct AppThread {
    ready: Option<Receiver<Result<[u32; 6], String>>>,
    frames: Option<Receiver<Incoming>>,
    recycle: Option<Sender<Packet>>,
    retired: Option<Receiver<Source>>,
    stop: Arc<AtomicBool>,
    handle: Option<std::thread::JoinHandle<()>>,
}

impl AppThread {
    fn spawn(
        app_path: PathBuf,
        assets: PathBuf,
        view: u32,
        frozen_ms: Option<f64>,
    ) -> Result<(Self, [u32; 6]), String> {
        let (ready_tx, ready_rx) = mpsc::channel();
        let (frames_tx, frames_rx) = mpsc::sync_channel(0);
        let (recycle_tx, recycle_rx) = mpsc::channel();
        let (retired_tx, retired_rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let job = AppJob {
            app_path,
            assets,
            view,
            frozen_ms,
            ready: ready_tx,
            frames: frames_tx,
            recycle: recycle_rx,
            retired: retired_tx,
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
            retired: Some(retired_rx),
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

    fn recycle(&self, packet: Packet) {
        if let Some(sender) = &self.recycle {
            let _ = sender.send(packet);
        }
    }

    fn shutdown(&mut self) {
        self.stop.store(true, Ordering::Release);
        self.frames.take();
        self.recycle.take();
        self.ready.take();
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
        self.retired.take();
    }
}

impl Drop for AppThread {
    fn drop(&mut self) {
        self.shutdown();
    }
}

enum Feed {
    Direct {
        source: Source,
        out: Vec<u32>,
    },
    Threaded {
        app: AppThread,
        packet: Option<Packet>,
    },
}

impl Feed {
    fn direct(source: Source) -> Self {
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
                let frame = app.recv()?;
                // Command streams stay in the memory of the app, which the other thread changes now.
                if frame.words.first() == Some(&4) {
                    return Err("STRESS_THREADS=2 cannot run command streams yet, see PRD-003".into());
                }
                let count = frame.words.len();
                *packet = Some(frame);
                Ok(count)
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

/// Picks the path from the frame: version 4 is a command stream, version 3 is an older renderer frame.
struct Painter {
    device: wgpu::Device,
    queue: wgpu::Queue,
    srgb: wgpu::TextureFormat,
    inbox: Arc<Inbox>,
    exec: Exec,
    basic: Basic,
    lit: Option<LitRenderer>,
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
            basic: Basic::default(),
            lit: None,
        }
    }

    fn draw(&mut self, words: &[u32], texture: &wgpu::Texture) -> Result<(), String> {
        let view = |format| texture.create_view(&wgpu::TextureViewDescriptor { format: Some(format), ..Default::default() });
        let srgb = view(self.srgb);
        if words[0] == 3 && words.len() > 7 && words[7] >= 10 {
            if self.lit.is_none() {
                self.lit = Some(LitRenderer::new(self.device.clone(), self.queue.clone(), self.srgb)?);
            }
            return self.lit.as_mut().unwrap().draw(words, &srgb, texture.width(), texture.height());
        }
        let plain = view(self.srgb.remove_srgb_suffix());
        let canvas = Canvas { texture, view: &plain, srgb: &srgb };
        let canvas = (words[2] > 0 && words[3] > 0).then_some(&canvas);
        if words[0] == 4 { self.exec.run(words, canvas) } else { self.basic.draw(&mut self.exec, words, canvas) }
    }
}

// --- offscreen capture / replay ---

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

fn frame_size(words: &[u32]) -> Result<(u32, u32), String> {
    let valid = match words.first() {
        Some(3) => words.len() >= 7 && words[6] >= 7 && words[6] as usize <= words.len(),
        Some(4) => words.len() == 16,
        _ => false,
    };
    if !valid {
        return Err("Invalid frame".into());
    }
    Ok((words[2], words[3]))
}

fn draw_frames(feed: &mut Feed, env: &Env, painter: &mut Painter) -> Result<(u32, u32, Vec<u8>), String> {
    let mut target: Option<wgpu::Texture> = None;
    for _ in 0..env.frames.max(1) {
        let count = feed.pull(env.freeze * 1000.0, painter, true)?;
        let words = feed.words(count);
        let (width, height) = frame_size(words)?;
        if width == 0 || height == 0 {
            return Err("frame has zero size".into());
        }
        if target.as_ref().is_none_or(|t| t.width() != width || t.height() != height) {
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
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[wgpu::TextureFormat::Rgba8UnormSrgb],
                texture_binding_view_dimension: None,
            }));
        }
        let result = painter.draw(words, target.as_ref().unwrap());
        feed.release();
        result?;
    }
    let texture = target.unwrap();
    let (width, height) = (texture.width(), texture.height());
    let pixels = read_pixels(&painter.device, &painter.queue, &texture, width, height)?;
    Ok((width, height, pixels))
}

fn offscreen(env: &Env, mut feed: Feed) -> Result<(), String> {
    let result = (|| {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let inbox = Arc::<Inbox>::default();
        let (_adapter, device, queue) = request_device(&instance, None, &inbox)?;
        let mut painter = Painter::new(device, queue, wgpu::TextureFormat::Rgba8Unorm, inbox);
        let (width, height, pixels) = draw_frames(&mut feed, env, &mut painter)?;
        let path = env
            .out
            .clone()
            .unwrap_or_else(|| PathBuf::from("shots/capture.png"));
        write_png(&path, width, height, &pixels)?;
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
    feed: Feed,
    env: Env,
    report: [u32; 6],
    window: Option<Arc<Window>>,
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
        let inbox = Arc::<Inbox>::default();
        let (adapter, device, queue) = request_device(&instance, Some(&surface), &inbox)?;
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
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | (caps.usages & wgpu::TextureUsages::COPY_SRC),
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
        let renderer = Painter::new(device, queue, config_format.remove_srgb_suffix(), inbox);
        self.gpu = Some(SurfaceGpu {
            _instance: instance,
            surface,
            config,
            renderer,
            adapter_name,
        });
        window.request_redraw();
        self.window = Some(window);
        Ok(())
    }

    fn tick(&mut self, event_loop: &ActiveEventLoop) {
        let begin = Instant::now();
        let _ = self.settle_start.get_or_insert(begin);
        let time_ms = self.clock_start.elapsed().as_secs_f64() * 1000.0;
        let gpu = self.gpu.as_mut().unwrap();
        // The app sees the device loss in one more frame. It cannot draw again, so this frame needs no target.
        if gpu.renderer.inbox.is_lost() {
            let _ = self.feed.pull(time_ms, &mut gpu.renderer, false);
            self.fail("the GPU device was lost".into());
            event_loop.exit();
            return;
        }
        let acquired = acquire(gpu);
        let frame_start = Instant::now();
        let (texture, count) = match with_target(acquired, || self.feed.pull(time_ms, &mut gpu.renderer, false)) {
            Ok(Some(frame)) => frame,
            Ok(None) => return,
            Err(error) => {
                self.fail(error);
                event_loop.exit();
                return;
            }
        };
        let frame_call_ms = frame_start.elapsed().as_secs_f64() * 1000.0;
        let app_ms = self.feed.app_ms();
        let words = self.feed.words(count);
        let gpu = self.gpu.as_mut().unwrap();
        let draw_start = Instant::now();
        let result = gpu.renderer.draw(words, &texture.texture);
        let draw_ms = draw_start.elapsed().as_secs_f64() * 1000.0;
        gpu.renderer.queue.present(texture);
        let now = Instant::now();
        let (frame_id, times) = match gpu.renderer.lit.as_mut() {
            Some(lit) => (lit.frame_index(), lit.take_gpu_times()),
            None => (0, Vec::new()),
        };
        self.feed.release();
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
        let threads = if matches!(&self.feed, Feed::Threaded { .. }) {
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
                    if let (true, Feed::Direct { source, .. }) = (self.env.mode.is_empty(), &mut self.feed) {
                        source.resize(size.width as f64, size.height as f64);
                    }
                }
            }
            WindowEvent::RedrawRequested => self.tick(event_loop),
            _ => {}
        }
    }

    fn about_to_wait(&mut self, _event_loop: &ActiveEventLoop) {
        if let Some(window) = &self.window {
            window.request_redraw();
        }
    }
}

/// A window: the measure mode, or any app without a mode.
fn window(env: &Env, args: &[String]) -> Result<(), String> {
    let first = args.first().ok_or("usage: threeblood-host <app.so> [assets dir]")?;
    let first = Path::new(first);
    let clock_start = Instant::now();
    let (feed, report) = if !is_dump(first) && env.threads == 2 {
        let assets = args
            .get(1)
            .ok_or("measure needs <app.so> <assets dir>")?;
        let (app, report) = AppThread::spawn(
            first.to_path_buf(),
            Path::new(assets).to_path_buf(),
            view_code(&env.view)?,
            None,
        )?;
        (Feed::threaded(app), report)
    } else {
        let mut source = if is_dump(first) {
            Source::Replay(load_replay(first, &env.view)?)
        } else {
            let assets = args.get(1).map(Path::new);
            Source::App(AppSource::load(first, assets, view_code(&env.view)?, clock_start)?)
        };
        let report = match source.report() {
            Ok(report) => report,
            Err(error) => {
                source.dispose();
                return Err(error);
            }
        };
        (Feed::direct(source), report)
    };
    (|| {
        let mut app = MeasureApp {
            feed,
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
            },
            report,
            window: None,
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
        app.feed.dispose();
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
            "replay" => {
                let path = rest
                    .first()
                    .ok_or("STRESS_MODE=replay needs a dump file")?;
                let view = load_replay(Path::new(path), &env.view)?;
                offscreen(&env, Feed::direct(Source::Replay(view)))
            }
            "capture" => {
                let app_path = rest.first().ok_or("capture needs <app.so> <assets dir>")?;
                let view = view_code(&env.view)?;
                let feed = if env.threads == 2 {
                    let assets = rest.get(1).ok_or("capture needs <app.so> <assets dir>")?;
                    let (app, _report) = AppThread::spawn(
                        PathBuf::from(app_path),
                        Path::new(assets).to_path_buf(),
                        view,
                        Some(env.freeze * 1000.0),
                    )?;
                    Feed::threaded(app)
                } else {
                    Feed::direct(Source::App(AppSource::load(
                        Path::new(app_path),
                        rest.get(1).map(Path::new),
                        view,
                        Instant::now(),
                    )?))
                };
                offscreen(&env, feed)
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
