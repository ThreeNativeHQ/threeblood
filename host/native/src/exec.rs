//! Runs the command streams that src/gpu/ writes, with wgpu. The stream layout is in src/gpu/stream.blood
//! and the arguments of each code are in src/gpu/commands.blood. host/web/gpu/exec.js is the same for the
//! browser. This file holds no scene, material or light logic.

use std::collections::{HashMap, HashSet};
use std::num::NonZeroU64;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, mpsc};

use crate::audio;
use crate::dfg;
use serde::Deserialize;
use serde::de::IntoDeserializer;

const INPUT_MARK: u32 = 0x4e494254;
const SHADER: u32 = 1;
const VALIDATION: u32 = 2;
const LOST: u32 = 3;
pub const READ: u32 = 4;
/// 0 is no object, 1 to 3 are the canvas texture, its view and its sRGB view.
const FIRST: usize = 4;
/// Built-in resource ids of src/gpu/commands.blood: the DFG lookup texture view and its sampler.
const DFG_VIEW: u32 = 0xfffffffe;
const DFG_SAMPLER: u32 = 0xffffffff;
/// Frames that can wait for their GPU time.
const SLOTS: usize = 8;

// Below 1 MiB, staging on the app thread slowed the 640 KB cube upload in all three pairs.
pub const STAGE_BYTES: u32 = 1024 * 1024;
pub type Staged = std::collections::VecDeque<(usize, wgpu::QueueWriteBufferView)>;

// ---------- frame input ----------

/// Records for the next frame input. The GPU callbacks and the event modules share it.
#[derive(Default)]
pub struct Inbox {
    targets: Mutex<HashMap<u32, (wgpu::Queue, wgpu::Buffer)>>,
    /// Each record with the file or the picture that it points at.
    records: Mutex<Vec<(Vec<u32>, Vec<u8>)>>,
    /// The files of the last frame input. The app can read them until the next one.
    given: Mutex<Vec<Vec<u8>>>,
    reported: Mutex<HashSet<(u32, u32)>>,
    /// The object of the write that runs now, or 0. wgpu does not name it in each message.
    current: AtomicU32,
    lost: AtomicBool,
    /// Finished reads of an app on another thread, with their tickets. That thread owns the memory of the app.
    reads: Mutex<Vec<(u64, Vec<u8>)>>,
}

impl Inbox {
    pub fn stage(&self, id: u32, offset: u32, count: u32) -> Option<wgpu::QueueWriteBufferView> {
        let (queue, buffer) = self.targets.lock().unwrap().get(&id)?.clone();
        let offset = u64::from(offset);
        let size = NonZeroU64::new(count.into())?;
        if offset + size.get() > buffer.size() || (offset | size.get()) % wgpu::COPY_BUFFER_ALIGNMENT != 0 {
            return None;
        }
        queue.write_buffer_with(&buffer, offset, size)
    }

    pub fn push(&self, kind: u32, payload: &[u32]) {
        let mut record = vec![kind, payload.len() as u32 + 2];
        record.extend_from_slice(payload);
        self.records.lock().unwrap().push((record, Vec::new()));
    }

    /// A record whose last words are the address of bytes.
    pub fn give(&self, kind: u32, payload: &[u32], bytes: Vec<u8>) {
        let address = if bytes.is_empty() { 0 } else { bytes.as_ptr() as u64 };
        let mut record = vec![kind, payload.len() as u32 + 4];
        record.extend_from_slice(payload);
        record.extend([address as u32, (address >> 32) as u32]);
        self.records.lock().unwrap().push((record, bytes));
    }

    fn report(&self, kind: u32, id: u32, message: &str) {
        // An invalid object fails again in each frame. One report is enough.
        if !self.reported.lock().unwrap().insert((kind, id)) {
            return;
        }
        let name = match kind {
            SHADER => "shader error",
            VALIDATION => "validation error",
            _ => "device lost",
        };
        eprintln!("WebGPU {name}, object {id}: {message}");
        let text: String = message.chars().take(1000).collect();
        let mut payload = vec![id, text.len() as u32];
        for chunk in text.as_bytes().chunks(4) {
            let mut word = [0u8; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            payload.push(u32::from_le_bytes(word));
        }
        self.push(kind, &payload);
    }

    /// An error outside a create call. Labels are "#id", and wgpu puts them in most messages.
    pub fn fault(&self, message: &str) {
        let labeled = message.split("'#").nth(1).and_then(|rest| rest.split('\'').next()?.parse().ok());
        self.report(VALIDATION, labeled.unwrap_or(self.current.load(Ordering::Relaxed)), message);
    }

    pub fn device_lost(&self, message: &str) {
        self.lost.store(true, Ordering::Relaxed);
        self.report(LOST, 0, message);
    }

    pub fn take_reads(&self) -> Vec<(u64, Vec<u8>)> {
        std::mem::take(&mut self.reads.lock().unwrap())
    }

    pub fn is_lost(&self) -> bool {
        self.lost.load(Ordering::Relaxed)
    }

    /// The output buffer carries the input into the frame call, so a frame stays one host call.
    pub fn feed(&self, out: &mut [u32]) {
        let mut records = self.records.lock().unwrap();
        let mut given = self.given.lock().unwrap();
        given.clear();
        if records.is_empty() {
            return;
        }
        let (mut at, mut sent) = (2, 0);
        while sent < records.len() && at + records[sent].0.len() <= out.len() {
            out[at..at + records[sent].0.len()].copy_from_slice(&records[sent].0);
            at += records[sent].0.len();
            sent += 1;
        }
        out[0] = INPUT_MARK;
        out[1] = at as u32;
        // A test reads the records that the app gets.
        static LOG: std::sync::LazyLock<bool> = std::sync::LazyLock::new(|| std::env::var_os("STRESS_RECORDS").is_some());
        if *LOG {
            for (record, _) in &records[..sent] {
                let words: Vec<String> = record[2..].iter().map(u32::to_string).collect();
                eprintln!("record {} {}", record[0], words.join(" "));
            }
        }
        given.extend(records.drain(..sent).map(|(_, bytes)| bytes).filter(|bytes| !bytes.is_empty()));
    }
}

// ---------- arguments ----------

/// Why a command did not run. id 0 is the object of the command itself.
struct Fail {
    id: u32,
    /// Empty when the command needs an object that failed before. The app got that error.
    text: String,
}

impl From<String> for Fail {
    fn from(text: String) -> Self {
        Self { id: 0, text }
    }
}

impl From<&str> for Fail {
    fn from(text: &str) -> Self {
        text.to_string().into()
    }
}

struct Words<'a> {
    words: &'a [u32],
    at: usize,
}

impl<'a> Words<'a> {
    fn u(&mut self) -> Result<u32, Fail> {
        let value = *self.words.get(self.at).ok_or("Invalid GPU command")?;
        self.at += 1;
        Ok(value)
    }
    fn f(&mut self) -> Result<f32, Fail> {
        self.u().map(f32::from_bits)
    }
    fn flag(&mut self) -> Result<bool, Fail> {
        self.u().map(|value| value != 0)
    }
    fn address(&mut self) -> Result<u64, Fail> {
        Ok(self.u()? as u64 | (self.u()? as u64) << 32)
    }
    fn text(&mut self) -> Result<&'a str, Fail> {
        let count = self.u()? as usize;
        let end = self.at + count.div_ceil(4);
        let words = self.words.get(self.at..end).ok_or("Invalid GPU command")?;
        self.at = end;
        std::str::from_utf8(&bytemuck::cast_slice(words)[..count]).map_err(|error| error.to_string().into())
    }
    /// A WebGPU text value. wgpu reads the names of the JavaScript API.
    fn value<T: Deserialize<'a>>(&mut self) -> Result<T, Fail> {
        parse(self.text()?)
    }
    fn maybe<T: Deserialize<'a>>(&mut self) -> Result<Option<T>, Fail> {
        let text = self.text()?;
        if text.is_empty() { Ok(None) } else { parse(text).map(Some) }
    }
    fn size(&mut self) -> Result<wgpu::Extent3d, Fail> {
        Ok(wgpu::Extent3d { width: self.u()?, height: self.u()?, depth_or_array_layers: self.u()? })
    }
    fn some(&mut self) -> Result<Option<u32>, Fail> {
        self.u().map(|value| (value != 0).then_some(value))
    }
}

fn parse<'a, T: Deserialize<'a>>(text: &'a str) -> Result<T, Fail> {
    let from: serde::de::value::BorrowedStrDeserializer<'a, serde::de::value::Error> =
        serde::de::value::BorrowedStrDeserializer::new(text);
    T::deserialize(from.into_deserializer()).map_err(|error| format!("{text}: {error}").into())
}

/// # Safety
/// The app keeps the words and the data of a frame in place until the next frame call.
unsafe fn memory<T>(address: u64, count: usize) -> &'static [T] {
    if count == 0 { &[] } else { unsafe { std::slice::from_raw_parts(address as *const T, count) } }
}

// ---------- objects ----------

enum Object {
    None,
    Buffer(wgpu::Buffer),
    Texture(wgpu::Texture),
    View(wgpu::TextureView),
    Sampler(wgpu::Sampler),
    Layout(wgpu::BindGroupLayout),
    Group(wgpu::BindGroup),
    Module(wgpu::ShaderModule),
    Render(wgpu::RenderPipeline),
    Compute(wgpu::ComputePipeline),
    /// None for timestamps in a device without them.
    Queries(Option<wgpu::QuerySet>),
    /// An object that the GPU refused. Commands that need it do nothing, as pipelines in r188.
    Failed,
}

/// The target of this frame.
pub struct Canvas<'a> {
    pub texture: &'a wgpu::Texture,
    pub view: &'a wgpu::TextureView,
    pub srgb: &'a wgpu::TextureView,
}

/// A canvas that the host makes for an element other than the page canvas.
struct Surface {
    texture: wgpu::Texture,
    plain: wgpu::TextureView,
    srgb: wgpu::TextureView,
    width: u32,
    height: u32,
}

struct Read {
    id: u32,
    buffer: wgpu::Buffer,
    target: u64,
    /// The buffer has timestamps, and the app reads nanoseconds.
    stamps: bool,
    ready: Arc<AtomicBool>,
}

enum Pass {
    None,
    /// A pass that draws to a canvas without a size.
    Skip,
    Render(wgpu::RenderPass<'static>),
    Compute(wgpu::ComputePass<'static>),
}

pub struct Exec {
    pub staged: Staged,
    device: wgpu::Device,
    queue: wgpu::Queue,
    format: wgpu::TextureFormat,
    inbox: Arc<Inbox>,
    audio: audio::Audio,
    /// The calls of src/gpu/window.blood of this frame, with their words. The window runs them.
    pub screen: Vec<(u32, Vec<u32>)>,
    dfg: dfg::Dfg,
    objects: Vec<Object>,
    encoder: Option<wgpu::CommandEncoder>,
    new_reads: Vec<Read>,
    reads: Vec<Read>,
    /// Buffers that got timestamps.
    stamps: HashSet<u32>,
    /// The app runs on another thread, and the address of a read is a ticket.
    pub threaded: bool,
    timer: Option<Timer>,
    /// The offscreen canvases of the app, by element id. 1 is the canvas of the frame, which the host passes in.
    surfaces: HashMap<u32, Surface>,
    /// The canvas that the canvas texture and views are of, as useCanvas() selects it.
    current: u32,
}

macro_rules! getters {
    ($($name:ident $kind:ident $type:ty),*) => { impl Exec { $(
        fn $name(&self, id: u32) -> Result<&$type, Fail> {
            match self.objects.get(id as usize) {
                Some(Object::$kind(object)) => Ok(object),
                _ => Err(self.missing(id)),
            }
        }
    )* } };
}
getters!(render Render wgpu::RenderPipeline, compute Compute wgpu::ComputePipeline, buffer Buffer wgpu::Buffer, own_texture Texture wgpu::Texture, own_view View wgpu::TextureView,
    layout Layout wgpu::BindGroupLayout, group Group wgpu::BindGroup, module Module wgpu::ShaderModule,
    queries Queries Option<wgpu::QuerySet>);

fn load<T>(ops: u32, clear: T) -> wgpu::Operations<T> {
    wgpu::Operations {
        load: if ops & 1 != 0 { wgpu::LoadOp::Load } else { wgpu::LoadOp::Clear(clear) },
        store: if ops & 2 != 0 { wgpu::StoreOp::Discard } else { wgpu::StoreOp::Store },
    }
}

fn rest(buffer: &wgpu::Buffer, id: u32, offset: u32) -> Result<wgpu::BufferSlice<'_>, Fail> {
    if offset as u64 >= buffer.size() {
        return Err(Fail { id, text: format!("Offset {offset} is past the end of GPU object {id}") });
    }
    Ok(buffer.slice(offset as u64..))
}

/// GPU time from the first pass of a frame to its last command, for the measure mode.
struct Timer {
    slots: Vec<TimerSlot>,
    frame: u64,
    started: bool,
    period: f64,
    sender: mpsc::Sender<(usize, u64)>,
    done: mpsc::Receiver<(usize, u64)>,
}

struct TimerSlot {
    queries: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    map: wgpu::Buffer,
    busy: bool,
}

impl Timer {
    fn slot(&self) -> usize {
        self.frame as usize % self.slots.len()
    }
    fn start(&mut self, encoder: &mut wgpu::CommandEncoder) {
        let slot = &self.slots[self.slot()];
        if self.started || slot.busy {
            return;
        }
        encoder.write_timestamp(&slot.queries, 0);
        self.started = true;
    }
    fn stop(&mut self, encoder: &mut wgpu::CommandEncoder) {
        let slot = &self.slots[self.slot()];
        encoder.write_timestamp(&slot.queries, 1);
        encoder.resolve_query_set(&slot.queries, 0..2, &slot.resolve, 0);
        encoder.copy_buffer_to_buffer(&slot.resolve, 0, &slot.map, 0, 16);
    }
    fn read(&mut self) {
        if !std::mem::take(&mut self.started) {
            return;
        }
        let (index, frame, sender) = (self.slot(), self.frame, self.sender.clone());
        self.slots[index].busy = true;
        self.slots[index].map.map_async(wgpu::MapMode::Read, .., move |_| {
            let _ = sender.send((index, frame));
        });
    }
}

impl Exec {
    /// Starts the GPU timer. The device needs the timestamp features.
    pub fn measure(&mut self) {
        let buffer = |usage| {
            self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size: 16, usage, mapped_at_creation: false })
        };
        let slots = (0..SLOTS)
            .map(|_| TimerSlot {
                queries: self.device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: None,
                    ty: wgpu::QueryType::Timestamp,
                    count: 2,
                }),
                resolve: buffer(wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC),
                map: buffer(wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST),
                busy: false,
            })
            .collect();
        let (sender, done) = mpsc::channel();
        let period = self.queue.get_timestamp_period() as f64;
        self.timer = Some(Timer { slots, frame: 0, started: false, period, sender, done });
    }

    /// The number of the last frame, and the milliseconds of each frame that the GPU finished since the last call.
    pub fn gpu_times(&mut self) -> (u64, Vec<(u64, f64)>) {
        let Some(timer) = &mut self.timer else {
            return (0, Vec::new());
        };
        let _ = self.device.poll(wgpu::PollType::Poll);
        let mut times = Vec::new();
        for (index, frame) in timer.done.try_iter() {
            let slot = &mut timer.slots[index];
            slot.busy = false;
            if let Ok(data) = slot.map.get_mapped_range(..) {
                let stamps: &[u64] = bytemuck::cast_slice(&data);
                times.push((frame, stamps[1].saturating_sub(stamps[0]) as f64 * timer.period / 1e6));
            }
            slot.map.unmap();
        }
        (timer.frame, times)
    }

    /// format is the canvas format without sRGB encoding.
    pub fn new(device: wgpu::Device, queue: wgpu::Queue, format: wgpu::TextureFormat, inbox: Arc<Inbox>) -> Self {
        let objects = (0..FIRST).map(|_| Object::None).collect();
        let dfg = dfg::new(&device, &queue);
        let sink = inbox.clone();
        let push: audio::Push = Arc::new(move |kind, payload| sink.push(kind, payload));
        let audio = audio::Audio::new(push);
        Self { staged: Staged::new(), device, queue, format, inbox, audio, screen: Vec::new(), dfg, objects, encoder: None, new_reads: Vec::new(), reads: Vec::new(), stamps: HashSet::new(), threaded: false, timer: None, surfaces: HashMap::new(), current: 1 }
    }

    /// Objects that exist now, without the canvas.
    pub fn live(&self) -> usize {
        self.objects.iter().filter(|object| !matches!(object, Object::None)).count()
    }

    /// The offscreen canvases that the app made, in id order.
    pub fn extra_surfaces(&self) -> Vec<(u32, &wgpu::Texture)> {
        let mut list: Vec<(u32, &wgpu::Texture)> = self
            .surfaces
            .iter()
            .filter(|(id, s)| **id > 1 && s.width > 0 && s.height > 0)
            .map(|(id, s)| (*id, &s.texture))
            .collect();
        list.sort_by_key(|(id, _)| *id);
        list
    }

    /// True when the current canvas has a texture this frame.
    fn showing(&self, canvas: Option<&Canvas>) -> bool {
        if self.current == 1 { canvas.is_some() } else { self.surfaces.get(&self.current).is_some_and(|s| s.width > 0 && s.height > 0) }
    }

    fn missing(&self, id: u32) -> Fail {
        match self.objects.get(id as usize) {
            Some(Object::Failed) => Fail { id, text: String::new() },
            _ => Fail { id, text: format!("Unknown GPU object {id}") },
        }
    }

    fn name(&self, words: &mut Words) -> Result<Option<wgpu::TextureFormat>, Fail> {
        match words.text()? {
            "" => Ok(None),
            "canvas" => Ok(Some(self.format)),
            "canvas-srgb" => Ok(Some(self.format.add_srgb_suffix())),
            text => parse(text).map(Some),
        }
    }

    fn view<'a>(&'a self, id: u32, canvas: Option<&Canvas<'a>>) -> Result<&'a wgpu::TextureView, Fail> {
        match id {
            2 | 3 => {
                if self.current == 1 {
                    match canvas {
                        Some(canvas) => Ok(if id == 2 { canvas.view } else { canvas.srgb }),
                        None => self.own_view(id),
                    }
                } else {
                    match self.surfaces.get(&self.current) {
                        Some(surface) => Ok(if id == 2 { &surface.plain } else { &surface.srgb }),
                        None => self.own_view(id),
                    }
                }
            }
            _ => self.own_view(id),
        }
    }

    // ---------- create ----------

    fn pipeline_layout(&self, label: &str, words: &mut Words) -> Result<wgpu::PipelineLayout, Fail> {
        let layouts = (0..words.u()?)
            .map(|_| self.layout(words.u()?).map(Some))
            .collect::<Result<Vec<_>, Fail>>()?;
        Ok(self.device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some(label),
            bind_group_layouts: &layouts,
            immediate_size: 0,
        }))
    }

    fn create(&self, code: u32, id: u32, w: &mut Words) -> Result<Object, Fail> {
        let name = format!("#{id}");
        let label = Some(name.as_str());
        Ok(match code {
            1 => Object::Buffer(self.device.create_buffer(&wgpu::BufferDescriptor {
                label,
                size: w.u()? as u64,
                usage: wgpu::BufferUsages::from_bits_truncate(wgpu::wgt::BufferUsagesBits([w.u()?, 0])),
                mapped_at_creation: false,
            })),
            10 => {
                let (stamps, count) = (w.flag()?, w.u()?);
                let ty = if stamps { wgpu::QueryType::Timestamp } else { wgpu::QueryType::Occlusion };
                let known = !stamps || self.device.features().contains(wgpu::Features::TIMESTAMP_QUERY);
                Object::Queries(known.then(|| self.device.create_query_set(&wgpu::QuerySetDescriptor { label, ty, count })))
            }
            2 => {
                let (size, mip_level_count, sample_count, usage) = (w.size()?, w.u()?, w.u()?, w.u()?);
                Object::Texture(self.device.create_texture(&wgpu::TextureDescriptor {
                    label,
                    size,
                    mip_level_count,
                    sample_count,
                    dimension: w.value()?,
                    format: self.name(w)?.ok_or("A texture needs a format")?,
                    usage: wgpu::TextureUsages::from_bits_truncate(usage),
                    view_formats: &[],
                    texture_binding_view_dimension: None,
                }))
            }
            3 => {
                let texture = self.own_texture(w.u()?)?;
                let (base_mip_level, mip_level_count) = (w.u()?, w.some()?);
                let (base_array_layer, array_layer_count) = (w.u()?, w.some()?);
                Object::View(texture.create_view(&wgpu::TextureViewDescriptor {
                    label,
                    dimension: w.maybe()?,
                    format: self.name(w)?,
                    aspect: w.value()?,
                    base_mip_level,
                    mip_level_count,
                    base_array_layer,
                    array_layer_count,
                    ..Default::default()
                }))
            }
            4 => {
                let (anisotropy, lod_min_clamp, lod_max_clamp) = (w.u()?, w.f()?, w.f()?);
                Object::Sampler(self.device.create_sampler(&wgpu::SamplerDescriptor {
                    label,
                    address_mode_u: w.value()?,
                    address_mode_v: w.value()?,
                    address_mode_w: w.value()?,
                    mag_filter: w.value()?,
                    min_filter: w.value()?,
                    mipmap_filter: w.value()?,
                    compare: w.maybe()?,
                    lod_min_clamp,
                    lod_max_clamp,
                    anisotropy_clamp: anisotropy as u16,
                    border_color: None,
                }))
            }
            5 => {
                let mut entries = Vec::new();
                for _ in 0..w.u()? {
                    let (binding, visibility, kind, multisampled) = (w.u()?, w.u()?, w.u()?, w.flag()?);
                    let (value, format, dimension) = (w.text()?, self.name(w)?, w.maybe()?);
                    let view_dimension = dimension.unwrap_or(wgpu::TextureViewDimension::D2);
                    entries.push(wgpu::BindGroupLayoutEntry {
                        binding,
                        visibility: wgpu::ShaderStages::from_bits_truncate(wgpu::wgt::ShaderStagesBits([visibility, 0])),
                        ty: match kind {
                            0 => wgpu::BindingType::Buffer {
                                ty: match value {
                                    "uniform" => wgpu::BufferBindingType::Uniform,
                                    "storage" => wgpu::BufferBindingType::Storage { read_only: false },
                                    "read-only-storage" => wgpu::BufferBindingType::Storage { read_only: true },
                                    _ => return Err(format!("{value}: unknown buffer type").into()),
                                },
                                has_dynamic_offset: false,
                                min_binding_size: None,
                            },
                            1 => wgpu::BindingType::Sampler(parse(value)?),
                            2 => wgpu::BindingType::Texture {
                                sample_type: match value {
                                    "float" => wgpu::TextureSampleType::Float { filterable: true },
                                    "unfilterable-float" => wgpu::TextureSampleType::Float { filterable: false },
                                    "depth" => wgpu::TextureSampleType::Depth,
                                    "sint" => wgpu::TextureSampleType::Sint,
                                    "uint" => wgpu::TextureSampleType::Uint,
                                    _ => return Err(format!("{value}: unknown sample type").into()),
                                },
                                view_dimension,
                                multisampled,
                            },
                            _ => wgpu::BindingType::StorageTexture {
                                access: parse(value)?,
                                format: format.ok_or("A storage texture needs a format")?,
                                view_dimension,
                            },
                        },
                        count: None,
                    });
                }
                Object::Layout(self.device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                    label,
                    entries: &entries,
                }))
            }
            6 => {
                let layout = self.layout(w.u()?)?;
                let mut entries = Vec::new();
                for _ in 0..w.u()? {
                    let (binding, id, offset, size) = (w.u()?, w.u()?, w.u()?, w.u()?);
                    entries.push(wgpu::BindGroupEntry {
                        binding,
                        resource: match id {
                            DFG_VIEW => wgpu::BindingResource::TextureView(&self.dfg.view),
                            DFG_SAMPLER => wgpu::BindingResource::Sampler(&self.dfg.sampler),
                            _ => match self.objects.get(id as usize) {
                                Some(Object::Buffer(buffer)) => wgpu::BindingResource::Buffer(wgpu::BufferBinding {
                                    buffer,
                                    offset: offset as u64,
                                    size: NonZeroU64::new(size as u64),
                                }),
                                Some(Object::View(view)) => wgpu::BindingResource::TextureView(view),
                                Some(Object::Sampler(sampler)) => wgpu::BindingResource::Sampler(sampler),
                                _ => return Err(self.missing(id)),
                            },
                        },
                    });
                }
                Object::Group(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label,
                    layout,
                    entries: &entries,
                }))
            }
            7 => Object::Module(self.device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label,
                // ponytail: naga 31 has the subgroup functions but refuses the directive. Remove this when it reads it.
                source: wgpu::ShaderSource::Wgsl(w.text()?.replacen("enable subgroups;", "", 1).into()),
            })),
            8 => self.render_pipeline(&name, w)?,
            9 => {
                let module = self.module(w.u()?)?;
                let layout = self.pipeline_layout(&name, w)?;
                Object::Compute(self.device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                    label,
                    layout: Some(&layout),
                    module,
                    entry_point: None,
                    compilation_options: Default::default(),
                    cache: None,
                }))
            }
            _ => return Err(format!("Invalid create command {code}").into()),
        })
    }

    fn render_pipeline(&self, name: &str, w: &mut Words) -> Result<Object, Fail> {
        let layout = self.pipeline_layout(name, w)?;
        let mut strides = Vec::new();
        for _ in 0..w.u()? {
            strides.push((w.u()? as u64, w.flag()?, Vec::new()));
        }
        for _ in 0..w.u()? {
            let buffer = w.u()? as usize;
            let (shader_location, offset) = (w.u()?, w.u()? as u64);
            let attribute = wgpu::VertexAttribute { shader_location, offset, format: w.value()? };
            strides.get_mut(buffer).ok_or("Unknown vertex buffer")?.2.push(attribute);
        }
        let buffers: Vec<_> = strides
            .iter()
            .map(|(array_stride, instanced, attributes)| {
                Some(wgpu::VertexBufferLayout {
                    array_stride: *array_stride,
                    step_mode: if *instanced { wgpu::VertexStepMode::Instance } else { wgpu::VertexStepMode::Vertex },
                    attributes,
                })
            })
            .collect();
        let mut targets = Vec::new();
        for _ in 0..w.u()? {
            let format = self.name(w)?.ok_or("A color target needs a format")?;
            let write_mask = wgpu::ColorWrites::from_bits_truncate(w.u()?);
            let blend = if w.flag()? {
                let mut component = || -> Result<wgpu::BlendComponent, Fail> {
                    Ok(wgpu::BlendComponent { src_factor: w.value()?, dst_factor: w.value()?, operation: w.value()? })
                };
                Some(wgpu::BlendState { color: component()?, alpha: component()? })
            } else {
                None
            };
            targets.push(Some(wgpu::ColorTargetState { format, blend, write_mask }));
        }
        let vertex = self.module(w.u()?)?;
        let fragment = w.some()?.map(|id| self.module(id)).transpose()?;
        let primitive = wgpu::PrimitiveState {
            topology: w.value()?,
            strip_index_format: w.maybe()?,
            front_face: w.value()?,
            cull_mode: match w.text()? {
                "none" => None,
                text => Some(parse(text)?),
            },
            ..Default::default()
        };
        let multisample =
            wgpu::MultisampleState { count: w.u()?, alpha_to_coverage_enabled: w.flag()?, ..Default::default() };
        let (depth, write, compare) = (self.name(w)?, w.flag()?, w.value()?);
        let face = wgpu::StencilFaceState {
            compare: w.value()?,
            fail_op: w.value()?,
            depth_fail_op: w.value()?,
            pass_op: w.value()?,
        };
        let stencil = wgpu::StencilState { front: face, back: face, read_mask: w.u()?, write_mask: w.u()? };
        let bias = wgpu::DepthBiasState { constant: w.u()? as i32, slope_scale: w.f()?, clamp: w.f()? };
        Ok(Object::Render(self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some(name),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: vertex,
                entry_point: None,
                compilation_options: Default::default(),
                buffers: &buffers,
            },
            fragment: fragment.map(|module| wgpu::FragmentState {
                module,
                entry_point: None,
                compilation_options: Default::default(),
                targets: &targets,
            }),
            primitive,
            depth_stencil: depth.map(|format| wgpu::DepthStencilState {
                format,
                depth_write_enabled: Some(write),
                depth_compare: Some(compare),
                stencil,
                bias,
            }),
            multisample,
            multiview_mask: None,
            cache: None,
        })))
    }

    // wgpu has no asynchronous compile call, so the frame that creates a pipeline waits here.
    fn creates(&mut self, words: &[u32]) -> Result<(), String> {
        let mut at = 0;
        while at < words.len() {
            let (code, next) = (words[at] & 255, at + (words[at] >> 8) as usize);
            if !(1..=10).contains(&code) || next < at + 2 || next > words.len() {
                return Err(format!("Invalid create command {code}"));
            }
            let id = words[at + 1];
            let mut w = Words { words: &words[..next], at: at + 2 };
            at = next;
            self.inbox.reported.lock().unwrap().retain(|(kind, other)| *other != id || *kind == LOST);
            let scope = self.device.push_error_scope(wgpu::ErrorFilter::Validation);
            let object = self.create(code, id, &mut w);
            let error = pollster::block_on(scope.pop());
            let object = match (object, error) {
                (Ok(_), None) if w.at != next => return Err(format!("Invalid create command {code}")),
                (Ok(object), None) => object,
                (object, error) => {
                    let text = object.err().map_or_else(String::new, |fail| fail.text);
                    let text = error.map_or(text, |error| error.to_string());
                    if !text.is_empty() {
                        self.inbox.report(if code == 7 { SHADER } else { VALIDATION }, id, &text);
                    }
                    Object::Failed
                }
            };
            if self.objects.len() <= id as usize {
                self.objects.resize_with(id as usize + 1, || Object::None);
            }
            if self.threaded && let Object::Buffer(buffer) = &object
                && buffer.size() >= u64::from(STAGE_BYTES) && buffer.usage().contains(wgpu::BufferUsages::COPY_DST)
            {
                self.inbox.targets.lock().unwrap().insert(id, (self.queue.clone(), buffer.clone()));
            }
            self.objects[id as usize] = object;
        }
        Ok(())
    }

    // ---------- commands ----------

    fn submit(&mut self) {
        // A refused submit copies nothing, so its reads must not reach the app.
        let scope =
            (!self.new_reads.is_empty()).then(|| self.device.push_error_scope(wgpu::ErrorFilter::Validation));
        if let Some(encoder) = self.encoder.take() {
            self.queue.submit([encoder.finish()]);
        }
        if let Some(error) = scope.and_then(|scope| pollster::block_on(scope.pop())) {
            self.inbox.fault(&error.to_string());
            self.new_reads.clear();
        }
        for read in self.new_reads.drain(..) {
            let ready = read.ready.clone();
            read.buffer.map_async(wgpu::MapMode::Read, .., move |result| {
                if result.is_ok() {
                    ready.store(true, Ordering::Release);
                }
            });
            self.reads.push(read);
        }
    }

    /// Hands finished reads to the app. Call it before the frame call. wait is for captures.
    pub fn collect(&mut self, wait: bool) {
        if self.reads.is_empty() {
            return;
        }
        let _ = self.device.poll(if wait { wgpu::PollType::wait_indefinitely() } else { wgpu::PollType::Poll });
        self.reads.retain(|read| {
            if !read.ready.load(Ordering::Acquire) {
                return true;
            }
            if let Ok(data) = read.buffer.get_mapped_range(..) {
                let mut data = data.to_vec();
                if read.stamps {
                    let period = self.queue.get_timestamp_period() as f64;
                    for stamp in data.chunks_exact_mut(8) {
                        let ticks = u64::from_le_bytes(stamp.try_into().unwrap());
                        stamp.copy_from_slice(&((ticks as f64 * period) as u64).to_le_bytes());
                    }
                }
                if self.threaded {
                    self.inbox.reads.lock().unwrap().push((read.target, data));
                    return false;
                }
                // The app keeps the target in place until the record arrives.
                unsafe { std::ptr::copy_nonoverlapping(data.as_ptr(), read.target as *mut u8, data.len()) };
                self.inbox.push(READ, &[read.id]);
            }
            read.buffer.destroy();
            false
        });
    }

    /// None for the canvas while it has no size.
    fn place<'a>(
        &'a self,
        w: &mut Words,
        canvas: Option<&Canvas<'a>>,
    ) -> Result<Option<wgpu::TexelCopyTextureInfo<'a>>, Fail> {
        let id = w.u()?;
        let mip_level = w.u()?;
        let origin = wgpu::Origin3d { x: w.u()?, y: w.u()?, z: w.u()? };
        let texture = match id {
            1 if self.current == 1 => match canvas {
                None => return Ok(None),
                Some(canvas) => canvas.texture,
            },
            1 => match self.surfaces.get(&self.current) {
                Some(surface) => &surface.texture,
                None => return Ok(None),
            },
            _ => self.own_texture(id)?,
        };
        Ok(Some(wgpu::TexelCopyTextureInfo { texture, mip_level, origin, aspect: wgpu::TextureAspect::All }))
    }

    fn texels<'a>(&'a self, w: &mut Words) -> Result<wgpu::TexelCopyBufferInfo<'a>, Fail> {
        Ok(wgpu::TexelCopyBufferInfo {
            buffer: self.buffer(w.u()?)?,
            layout: wgpu::TexelCopyBufferLayout {
                offset: w.u()? as u64,
                bytes_per_row: w.some()?,
                rows_per_image: w.some()?,
            },
        })
    }

    /// Records into the encoder, which stays even when the command fails.
    fn record<T>(&mut self, run: impl FnOnce(&Self, &mut wgpu::CommandEncoder) -> Result<T, Fail>) -> Result<T, Fail> {
        let mut encoder = self.encoder.take().unwrap_or_else(|| self.device.create_command_encoder(&Default::default()));
        if let Some(timer) = &mut self.timer {
            timer.start(&mut encoder);
        }
        let result = run(self, &mut encoder);
        self.encoder = Some(encoder);
        result
    }

    /// The timestamp query set of a pass and its first index.
    fn times(&self, w: &mut Words) -> Result<Option<(&wgpu::QuerySet, u32)>, Fail> {
        let (id, index) = (w.some()?, w.u()?);
        Ok(id.map(|id| self.queries(id)).transpose()?.and_then(Option::as_ref).map(|set| (set, index)))
    }

    fn begin_render(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        w: &mut Words,
        canvas: Option<&Canvas>,
    ) -> Result<Pass, Fail> {
        let (depth, depth_ops, depth_clear) = (w.u()?, w.u()?, w.f()?);
        let (stencil, stencil_ops, stencil_clear) = (w.flag()?, w.u()?, w.u()?);
        let count = w.u()? as usize;
        let colors = w.words.get(w.at..w.at + count * 7).ok_or("Invalid GPU command")?;
        w.at += count * 7;
        let on_canvas = |id: u32| id == 2 || id == 3;
        if !self.showing(canvas) && colors.chunks_exact(7).any(|c| on_canvas(c[0]) || on_canvas(c[1])) {
            return Ok(Pass::Skip);
        }
        let mut attachments = Vec::with_capacity(count);
        for c in colors.chunks_exact(7) {
            let [r, g, b, a] = [c[3], c[4], c[5], c[6]].map(|bits| f32::from_bits(bits) as f64);
            attachments.push(Some(wgpu::RenderPassColorAttachment {
                view: self.view(c[0], canvas)?,
                depth_slice: (c[2] >> 8).checked_sub(1),
                resolve_target: if c[1] == 0 { None } else { Some(self.view(c[1], canvas)?) },
                ops: load(c[2], wgpu::Color { r, g, b, a }),
            }));
        }
        let depth_stencil_attachment = if depth == 0 {
            None
        } else {
            Some(wgpu::RenderPassDepthStencilAttachment {
                view: self.view(depth, canvas)?,
                depth_ops: Some(load(depth_ops, depth_clear)),
                stencil_ops: stencil.then(|| load(stencil_ops, stencil_clear)),
            })
        };
        let occlusion = w.some()?.map(|id| self.queries(id)).transpose()?.and_then(Option::as_ref);
        let stamps = self.times(w)?;
        let pass = encoder
            .begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &attachments,
                depth_stencil_attachment,
                occlusion_query_set: occlusion,
                timestamp_writes: stamps.map(|(query_set, index)| wgpu::RenderPassTimestampWrites {
                    query_set,
                    beginning_of_pass_write_index: Some(index),
                    end_of_pass_write_index: Some(index + 1),
                }),
                ..Default::default()
            })
            .forget_lifetime();
        Ok(Pass::Render(pass))
    }

    fn commands(&mut self, words: &[u32], canvas: Option<&Canvas>) -> Result<(), String> {
        let mut pass = Pass::None;
        // One bit for each failed pipeline, group, vertex buffer and index buffer in use. Draws wait until it is 0.
        let mut broken = 1u32;
        let mut at = 0;
        while at < words.len() {
            let (code, next) = (words[at] & 255, at + (words[at] >> 8) as usize);
            if next == at || next > words.len() {
                return Err(format!("Invalid GPU command {code}"));
            }
            if matches!(code, 40..=64 | 80..=89) {
                self.audio.run(code, &words[at + 1..next])?;
                at = next;
                continue;
            }
            if (90..=99).contains(&code) {
                self.screen.push((code, words[at + 1..next].to_vec()));
                at = next;
                continue;
            }
            if !matches!(code, 16..=39 | 65..=68 | 70) {
                return Err(format!("Invalid GPU command {code}"));
            }
            let w = &mut Words { words: &words[..next], at: at + 1 };
            let slot = w.words.get(w.at).copied().unwrap_or(0);
            let bit = match code {
                21 => 1,
                22 => 2u32.wrapping_shl(slot),
                23 => 512u32.wrapping_shl(slot),
                24 => 1 << 30,
                _ => 0,
            };
            at = next;
            match self.command(code, w, canvas, &mut pass, &mut broken) {
                Ok(()) => broken &= !bit,
                Err(fail) => {
                    if !fail.text.is_empty() {
                        self.inbox.report(VALIDATION, fail.id, &fail.text);
                    }
                    broken |= bit;
                    if code == 18 || code == 19 {
                        pass = Pass::Skip;
                    }
                }
            }
        }
        drop(pass);
        if let Some(timer) = &mut self.timer
            && timer.started
        {
            let encoder = self.encoder.get_or_insert_with(|| self.device.create_command_encoder(&Default::default()));
            timer.stop(encoder);
        }
        self.submit();
        if let Some(timer) = &mut self.timer {
            timer.read();
        }
        Ok(())
    }

    fn command(
        &mut self,
        code: u32,
        w: &mut Words,
        canvas: Option<&Canvas>,
        pass: &mut Pass,
        broken: &mut u32,
    ) -> Result<(), Fail> {
        match code {
            // A write lands before the commands of its submit, so earlier passes must go first.
            16 => {
                let (id, offset, source, count) = (w.u()?, w.u()?, w.address()?, w.u()?);
                self.submit();
                // Dropping schedules the write for the next submit, just like write_buffer below.
                if self.staged.front().is_some_and(|(at, _)| *at + 6 == w.at) {
                    drop(self.staged.pop_front());
                    return Ok(());
                }
                let data = unsafe { memory(source, count as usize) };
                let buffer = self.buffer(id)?;
                self.inbox.current.store(id, Ordering::Relaxed);
                self.queue.write_buffer(buffer, offset as u64, data);
                self.inbox.current.store(0, Ordering::Relaxed);
            }
            17 => {
                self.submit();
                let id = w.words[w.at];
                let place = self.place(w, None)?.ok_or("The canvas is not a copy target")?;
                let (size, source, count) = (w.size()?, w.address()?, w.u()?);
                let layout =
                    wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: w.some()?, rows_per_image: w.some()? };
                let data = unsafe { memory(source, count as usize) };
                self.inbox.current.store(id, Ordering::Relaxed);
                self.queue.write_texture(place, data, layout, size);
                self.inbox.current.store(0, Ordering::Relaxed);
            }
            18 => {
                *broken = 1;
                *pass = self.record(|exec, encoder| exec.begin_render(encoder, w, canvas))?;
            }
            19 => {
                *broken = 1;
                *pass = self.record(|exec, encoder| {
                    let timestamp_writes = exec.times(w)?.map(|(query_set, index)| wgpu::ComputePassTimestampWrites {
                        query_set,
                        beginning_of_pass_write_index: Some(index),
                        end_of_pass_write_index: Some(index + 1),
                    });
                    let descriptor = wgpu::ComputePassDescriptor { label: None, timestamp_writes };
                    Ok(Pass::Compute(encoder.begin_compute_pass(&descriptor).forget_lifetime()))
                })?;
            }
            20 => *pass = Pass::None,
            21..=34 | 66 | 67 => self.in_pass(code, w, pass, *broken)?,
            65 => {
                // An asset request. The assets module answers with input records in the next poll.
                let source = w.address()?;
                let count = w.u()?;
                crate::assets::request(source, count);
            }
            68 => {
                let (set, first, count, to, offset) = (w.u()?, w.u()?, w.u()?, w.u()?, w.u()? as u64);
                let stamps = self.record(|exec, encoder| {
                    let Some(set) = exec.queries(set)? else { return Ok(false) };
                    encoder.resolve_query_set(set, first..first + count, exec.buffer(to)?, offset);
                    Ok(matches!(set.ty(), wgpu::QueryType::Timestamp))
                })?;
                if stamps {
                    self.stamps.insert(to);
                }
            }
            // The canvas of the next draws and copies: 1 is the page canvas of the frame, the host makes the others.
            70 => {
                let id = w.u()?;
                let (width, height) = (w.u()?, w.u()?);
                let _ = (w.u()?, w.u()?);
                if id != 1 {
                    let same = self.surfaces.get(&id).is_some_and(|s| s.width == width && s.height == height && width > 0 && height > 0);
                    if !same {
                        self.surfaces.remove(&id);
                        if width > 0 && height > 0 {
                            let srgba = self.format.add_srgb_suffix();
                            let texture = self.device.create_texture(&wgpu::TextureDescriptor {
                                label: Some("canvas"),
                                size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
                                mip_level_count: 1,
                                sample_count: 1,
                                dimension: wgpu::TextureDimension::D2,
                                format: self.format,
                                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
                                view_formats: &[srgba],
                                texture_binding_view_dimension: None,
                            });
                            let plain = texture.create_view(&wgpu::TextureViewDescriptor { format: Some(self.format), ..Default::default() });
                            let srgb = texture.create_view(&wgpu::TextureViewDescriptor { format: Some(srgba), ..Default::default() });
                            self.surfaces.insert(id, Surface { texture, plain, srgb, width, height });
                        }
                    }
                }
                self.current = id;
            }
            _ => {
                let read = self.record(|exec, encoder| exec.copy(encoder, code, w, canvas))?;
                self.new_reads.extend(read);
            }
        }
        Ok(())
    }

    fn in_pass(&self, code: u32, w: &mut Words, pass: &mut Pass, broken: u32) -> Result<(), Fail> {
        match (pass, code) {
            (Pass::Skip, _) => {}
            (Pass::Render(pass), 21) => pass.set_pipeline(self.render(w.u()?)?),
            (Pass::Compute(pass), 21) => pass.set_pipeline(self.compute(w.u()?)?),
            (Pass::Render(pass), 22) => pass.set_bind_group(w.u()?, self.group(w.u()?)?, &[]),
            (Pass::Compute(pass), 22) => pass.set_bind_group(w.u()?, self.group(w.u()?)?, &[]),
            (Pass::Render(pass), 23) => {
                let (slot, id, offset) = (w.u()?, w.u()?, w.u()?);
                pass.set_vertex_buffer(slot, rest(self.buffer(id)?, id, offset)?);
            }
            (Pass::Render(pass), 24) => {
                let (id, wide, offset) = (w.u()?, w.flag()?, w.u()?);
                let format = if wide { wgpu::IndexFormat::Uint32 } else { wgpu::IndexFormat::Uint16 };
                pass.set_index_buffer(rest(self.buffer(id)?, id, offset)?, format);
            }
            (Pass::Render(pass), 25) => pass.set_viewport(w.f()?, w.f()?, w.f()?, w.f()?, w.f()?, w.f()?),
            (Pass::Render(pass), 26) => pass.set_scissor_rect(w.u()?, w.u()?, w.u()?, w.u()?),
            (Pass::Render(pass), 27) => pass.set_stencil_reference(w.u()?),
            (Pass::Render(pass), 28) => pass.set_blend_constant(wgpu::Color {
                r: w.f()? as f64,
                g: w.f()? as f64,
                b: w.f()? as f64,
                a: w.f()? as f64,
            }),
            (Pass::Render(_), 29..=32) | (Pass::Compute(_), 33 | 34) if broken != 0 => {}
            (Pass::Render(pass), 29) => {
                let (vertices, instances, vertex, instance) = (w.u()?, w.u()?, w.u()?, w.u()?);
                pass.draw(vertex..vertex + vertices, instance..instance + instances);
            }
            (Pass::Render(pass), 30) => {
                let (indices, instances, index) = (w.u()?, w.u()?, w.u()?);
                let (base, instance) = (w.u()? as i32, w.u()?);
                pass.draw_indexed(index..index + indices, base, instance..instance + instances);
            }
            (Pass::Render(pass), 31) => pass.draw_indirect(self.buffer(w.u()?)?, w.u()? as u64),
            (Pass::Render(pass), 32) => pass.draw_indexed_indirect(self.buffer(w.u()?)?, w.u()? as u64),
            (Pass::Render(pass), 66) => pass.begin_occlusion_query(w.u()?),
            (Pass::Render(pass), 67) => pass.end_occlusion_query(),
            (Pass::Compute(pass), 33) => pass.dispatch_workgroups_indirect(self.buffer(w.u()?)?, w.u()? as u64),
            (Pass::Compute(pass), 34) => pass.dispatch_workgroups(w.u()?, w.u()?, w.u()?),
            _ => return Err(format!("GPU command {code} is not valid here").into()),
        }
        Ok(())
    }

    fn copy(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        code: u32,
        w: &mut Words,
        canvas: Option<&Canvas>,
    ) -> Result<Option<Read>, Fail> {
        match code {
            35 => {
                let (from, start) = (self.buffer(w.u()?)?, w.u()? as u64);
                let (to, offset, size) = (self.buffer(w.u()?)?, w.u()? as u64, w.u()? as u64);
                encoder.copy_buffer_to_buffer(from, start, to, offset, size);
            }
            36 | 37 => {
                let buffer = self.texels(w)?;
                match self.place(w, canvas)? {
                    Some(place) if code == 36 => encoder.copy_buffer_to_texture(buffer, place, w.size()?),
                    Some(place) => encoder.copy_texture_to_buffer(place, buffer, w.size()?),
                    None => {}
                }
            }
            38 => {
                if let (Some(from), Some(to)) = (self.place(w, canvas)?, self.place(w, canvas)?) {
                    encoder.copy_texture_to_texture(from, to, w.size()?);
                }
            }
            _ => {
                let (id, offset, size, target) = (w.u()?, w.u()? as u64, w.u()? as u64, w.address()?);
                let source = self.buffer(id)?;
                if !source.usage().contains(wgpu::BufferUsages::COPY_SRC) {
                    return Err(Fail { id, text: "A buffer needs COPY_SRC for a read".into() });
                }
                if offset % 4 != 0 || size % 4 != 0 || offset + size > source.size() {
                    let text = format!("Cannot read {size} bytes at {offset} of a buffer of {} bytes", source.size());
                    return Err(Fail { id, text });
                }
                let buffer = self.device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some(&format!("#{id}")),
                    size,
                    usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
                    mapped_at_creation: false,
                });
                encoder.copy_buffer_to_buffer(source, offset, &buffer, 0, size);
                return Ok(Some(Read { id, buffer, target, stamps: self.stamps.contains(&id), ready: Default::default() }));
            }
        }
        Ok(None)
    }

    /// Runs one frame from its header.
    pub fn run(&mut self, header: &[u32], canvas: Option<&Canvas>) -> Result<(), String> {
        let stream = |at: usize| unsafe {
            memory::<u32>(header[at] as u64 | (header[at + 1] as u64) << 32, header[at + 2] as usize)
        };
        if let Some(timer) = &mut self.timer {
            timer.frame += 1;
        }
        self.execute(stream(7), stream(10), stream(13), canvas)
    }

    pub fn execute(
        &mut self,
        creates: &[u32],
        commands: &[u32],
        destroys: &[u32],
        canvas: Option<&Canvas>,
    ) -> Result<(), String> {
        if self.inbox.is_lost() {
            return Ok(());
        }
        // Each frame starts on the canvas that the host passes in.
        self.current = 1;
        self.creates(creates)?;
        self.commands(commands, canvas)?;
        for id in destroys {
            self.stamps.remove(id);
            match self.objects.get_mut(*id as usize).map(|object| std::mem::replace(object, Object::None)) {
                Some(Object::Buffer(buffer)) => {
                    // The app can free the target of a read that is still on the way.
                    self.reads.retain(|read| read.id != *id);
                    if self.threaded {
                        self.inbox.targets.lock().unwrap().remove(id);
                    }
                    buffer.destroy()
                }
                Some(Object::Texture(texture)) => texture.destroy(),
                None | Some(Object::None) => return Err(format!("Unknown GPU object {id}")),
                Some(_) => {}
            }
        }
        self.audio.sample();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn device_loss_reaches_the_app_with_object_zero() {
        let inbox = Arc::<Inbox>::default();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let (_adapter, device, queue) = crate::request_device(&instance, None, &inbox).unwrap();
        let mut exec = Exec::new(device.clone(), queue, wgpu::TextureFormat::Rgba8Unorm, inbox.clone());
        // A 16 byte uniform buffer with ID 4.
        exec.execute(&[4 << 8 | 1, 4, 16, 64], &[], &[], None).unwrap();
        assert_eq!(exec.live(), 1);
        device.destroy();
        let _ = device.poll(wgpu::PollType::Poll);
        assert!(inbox.is_lost());
        let mut out = [0u32; 512];
        inbox.feed(&mut out);
        assert_eq!((out[0], out[2], out[4]), (INPUT_MARK, LOST, 0));
        assert!(out[5] > 0, "The report has a message");
        // Later frames do nothing.
        exec.execute(&[4 << 8 | 1, 5, 16, 64], &[], &[], None).unwrap();
        assert_eq!(exec.live(), 1);
    }

    #[test]
    fn destroy_cancels_a_read_and_errors_name_the_right_object() {
        let inbox = Arc::<Inbox>::default();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let (_adapter, device, queue) = crate::request_device(&instance, None, &inbox).unwrap();
        let mut exec = Exec::new(device, queue, wgpu::TextureFormat::Rgba8Unorm, inbox.clone());
        let (data, mut target) = ([7u32; 4], [1u32; 4]);
        let (from, to) = (data.as_ptr() as u64, target.as_mut_ptr() as u64);
        let commands = [
            6 << 8 | 16, 4, 0, from as u32, (from >> 32) as u32, 16, // write
            6 << 8 | 39, 4, 0, 16, to as u32, (to >> 32) as u32, // read
        ];
        exec.execute(&[4 << 8 | 1, 4, 16, 12], &commands, &[], None).unwrap();
        exec.collect(true);
        assert_eq!(unsafe { std::ptr::read_volatile(&target) }, data);
        target = [1; 4];
        exec.execute(&[], &commands, &[4], None).unwrap();
        exec.collect(true);
        assert_eq!(unsafe { std::ptr::read_volatile(&target) }, [1; 4], "The app can free the target of a destroyed buffer");
        inbox.fault("an error without a label");
        let mut out = [0u32; 64];
        inbox.feed(&mut out);
        assert_eq!(out[2..5], [READ, 3, 4]);
        assert_eq!((out[5], out[7]), (VALIDATION, 0));
    }

    #[test]
    fn audio_output_failure_does_not_stop_the_frame() {
        let inbox = Arc::<Inbox>::default();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let (_adapter, device, queue) = crate::request_device(&instance, None, &inbox).unwrap();
        let mut exec = Exec::new(device.clone(), queue, wgpu::TextureFormat::Rgba8Unorm, inbox.clone());
        let sink = inbox.clone();
        exec.audio = audio::Audio::with_options(
            Arc::new(move |kind, payload| sink.push(kind, payload)),
            "no-such-output-device".to_string(),
            None,
        );
        let commands = [(2u32 << 8) | 40, 1];
        exec.execute(&[4 << 8 | 1, 4, 16, 64], &commands, &[], None).unwrap();
        assert_eq!(exec.live(), 1, "the GPU object of the frame was created");
        assert!(exec.audio.device_error().is_some());
        assert_eq!(exec.audio.context_count(), 1);
        device.destroy();
    }

    #[test]
    fn a_refused_read_keeps_the_data_of_the_app() {
        let inbox = Arc::<Inbox>::default();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let (_adapter, device, queue) = crate::request_device(&instance, None, &inbox).unwrap();
        let mut exec = Exec::new(device, queue, wgpu::TextureFormat::Rgba8Unorm, inbox.clone());
        let mut target = [1u32; 4];
        let to = target.as_mut_ptr() as u64;
        let read = |id: u32, offset: u32| [6 << 8 | 39, id, offset, 16, to as u32, (to >> 32) as u32];
        // Buffer 5 has no COPY_SRC.
        exec.execute(&[4 << 8 | 1, 4, 16, 12, 4 << 8 | 1, 5, 16, 8, 4 << 8 | 1, 6, 16, 12], &[], &[], None).unwrap();
        let mut broken_submit = read(4, 0).to_vec();
        broken_submit.extend([6 << 8 | 35, 6, 16, 4, 0, 16]); // past the end of buffer 6
        for commands in [read(4, 16).to_vec(), read(5, 0).to_vec(), broken_submit] {
            exec.execute(&[], &commands, &[], None).unwrap();
            exec.collect(true);
            assert_eq!(unsafe { std::ptr::read_volatile(&target) }, [1; 4], "A refused read changed the data of the app");
            let kinds: Vec<u32> = inbox.records.lock().unwrap().drain(..).map(|(record, _)| record[0]).collect();
            assert_eq!(kinds, [VALIDATION], "A refused read gives one error and no data");
            inbox.reported.lock().unwrap().clear();
        }
        exec.execute(&[], &read(4, 0), &[], None).unwrap();
        exec.collect(true);
        assert_eq!(unsafe { std::ptr::read_volatile(&target) }, [0; 4]);
    }

    #[test]
    fn queries_reach_the_app() {
        let inbox = Arc::<Inbox>::default();
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle());
        let (_adapter, device, queue) = crate::request_device(&instance, None, &inbox).unwrap();
        let timed = device.features().contains(wgpu::Features::TIMESTAMP_QUERY);
        let mut exec = Exec::new(device, queue, wgpu::TextureFormat::Rgba8Unorm, inbox.clone());
        let mut target = [1u64; 3];
        let to = target.as_mut_ptr() as u64;
        // Two timestamps, one occlusion query, their buffer (QUERY_RESOLVE and COPY_SRC), a texture and its view.
        let text = |text: &str| {
            let mut words = vec![text.len() as u32];
            words.extend(text.as_bytes().chunks(4).map(|c| c.iter().rev().fold(0, |word, byte| word << 8 | *byte as u32)));
            words
        };
        let mut creates = vec![4 << 8 | 10, 4, 1, 2, 4 << 8 | 10, 5, 0, 1, 4 << 8 | 1, 6, 512, 512 | 4];
        for (mut head, texts) in [(vec![2, 7, 4, 4, 1, 1, 1, 16], ["2d", "rgba8unorm", ""]), (vec![3, 8, 7, 0, 0, 0, 0], ["", "", "all"])] {
            texts.iter().take(if head[0] == 2 { 2 } else { 3 }).for_each(|t| head.extend(text(t)));
            head[0] |= (head.len() as u32) << 8;
            creates.extend(head);
        }
        let commands = [
            18 << 8 | 18, 0, 0, 0, 0, 0, 0, 1, 8, 0, 0, 0, 0, 0, 0, 5, 4, 0, // a pass with both sets
            2 << 8 | 66, 0, 1 << 8 | 67, 1 << 8 | 20, // an empty query
            6 << 8 | 68, 4, 0, 2, 6, 0, 6 << 8 | 68, 5, 0, 1, 6, 256, // resolve
            6 << 8 | 39, 6, 0, 16, to as u32, (to >> 32) as u32, // read
            6 << 8 | 39, 6, 256, 8, (to + 16) as u32, ((to + 16) >> 32) as u32,
        ];
        exec.execute(&creates, &commands, &[], None).unwrap();
        exec.collect(true);
        let [begin, end, passed] = unsafe { std::ptr::read_volatile(&target) };
        assert_eq!(passed, 0, "No sample passed");
        assert!(end >= begin && (begin > 0) == timed, "{begin} {end}");
        let kinds: Vec<u32> = inbox.records.lock().unwrap().iter().map(|(record, _)| record[0]).collect();
        assert_eq!(kinds, [READ, READ]);
    }
}
