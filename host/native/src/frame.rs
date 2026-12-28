//! Draws the lit frame commands (10 geometry, 11 buffer writes, 12 passes) with wgpu.
//! Mirrors host/web/gpu/lit.js so both hosts execute the same states and formats.

use std::num::NonZeroU64;
use std::sync::mpsc;

const SHADOW_LAYERS: usize = 4;
const MINIMUM: [u64; 5] = [196 * 4, 64, 32, 48, 4];
const FRAME_USAGE: wgpu::BufferUsages = wgpu::BufferUsages::UNIFORM;
const STORAGE_USAGE: wgpu::BufferUsages = wgpu::BufferUsages::STORAGE;

const STATIC_ATTRIBUTES: [wgpu::VertexAttribute; 2] =
    wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3];
const SKINNED_ATTRIBUTES: [wgpu::VertexAttribute; 4] =
    wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Uint8x4, 3 => Float32x4];
const INSTANCE_ATTRIBUTES: [wgpu::VertexAttribute; 1] = wgpu::vertex_attr_array![4 => Uint32];

/// # Safety
/// `address` must point to `len` readable bytes that stay alive until the queued write returns.
unsafe fn memory(address: u64, len: usize) -> &'static [u8] {
    unsafe { std::slice::from_raw_parts(address as *const u8, len) }
}

fn address(words: &[u32], at: usize) -> u64 {
    words[at] as u64 | ((words[at + 1] as u64) << 32)
}

fn usage(which: usize) -> wgpu::BufferUsages {
    let base = match which {
        0 => FRAME_USAGE,
        4 => wgpu::BufferUsages::VERTEX,
        _ => STORAGE_USAGE,
    };
    base | wgpu::BufferUsages::COPY_DST
}

// The canvas compositor expects alpha premultiplication after encoding.
pub fn premultiplied(c: f32, alpha: f32) -> f32 {
    let encoded = alpha
        * if c <= 0.0031308 {
            c * 12.92
        } else {
            1.055 * c.powf(1.0 / 2.4) - 0.055
        };
    if encoded <= 0.04045 {
        encoded / 12.92
    } else {
        ((encoded + 0.055) / 1.055).powf(2.4)
    }
}

struct Geometry {
    vertices: wgpu::Buffer,
    indices: wgpu::Buffer,
    count: u32,
    skinned: bool,
}

struct BufferEntry {
    buffer: wgpu::Buffer,
    capacity: u32,
}

struct ShadowState {
    _texture: wgpu::Texture,
    view: wgpu::TextureView,
    layers: Vec<wgpu::TextureView>,
    size: u32,
    count: u32,
}

struct TargetState {
    _msaa: Option<wgpu::Texture>,
    msaa_view: Option<wgpu::TextureView>,
    _depth: wgpu::Texture,
    depth_view: wgpu::TextureView,
    size: (u32, u32),
    samples: u32,
}

struct Pipelines {
    static_pipeline: wgpu::RenderPipeline,
    skinned_pipeline: wgpu::RenderPipeline,
}

struct TimestampSlot {
    query_set: wgpu::QuerySet,
    resolve: wgpu::Buffer,
    map: wgpu::Buffer,
    in_flight: bool,
}

pub struct LitRenderer {
    device: wgpu::Device,
    queue: wgpu::Queue,
    srgb: wgpu::TextureFormat,
    module: wgpu::ShaderModule,
    dfg_view: wgpu::TextureView,
    dfg_sampler: wgpu::Sampler,
    shadow_sampler: wgpu::Sampler,
    layout0: wgpu::BindGroupLayout,
    shadow_layout0: wgpu::BindGroupLayout,
    layout1: wgpu::BindGroupLayout,
    main_layout: wgpu::PipelineLayout,
    shadow_pipelines: Pipelines,
    main_pipelines: std::collections::HashMap<u32, [Pipelines; 2]>,
    geometries: std::collections::HashMap<u32, Geometry>,
    buffers: [Option<BufferEntry>; 5],
    frame_address: u64,
    group0: Option<wgpu::BindGroup>,
    shadow_group0: Option<wgpu::BindGroup>,
    group1: Option<wgpu::BindGroup>,
    group0_dirty: bool,
    group1_dirty: bool,
    shadow: Option<ShadowState>,
    targets: Option<TargetState>,
    shadow_clip_buffers: [wgpu::Buffer; SHADOW_LAYERS],
    shadow_clip_groups: [wgpu::BindGroup; SHADOW_LAYERS],
    timestamp_available: bool,
    timestamp_slots: Vec<TimestampSlot>,
    timestamp_frame: u64,
    timestamp_period: f32,
    timestamp_sender: mpsc::Sender<(usize, u64, Result<(), wgpu::BufferAsyncError>)>,
    timestamp_receiver: mpsc::Receiver<(usize, u64, Result<(), wgpu::BufferAsyncError>)>,
    gpu_times: Vec<(u64, f64)>,
}

impl LitRenderer {
    pub fn new(
        device: wgpu::Device,
        queue: wgpu::Queue,
        srgb: wgpu::TextureFormat,
    ) -> Result<Self, String> {
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("lit"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../web/gpu/lit.wgsl").into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        let problems: Vec<String> = info
            .messages
            .into_iter()
            .filter(|m| m.message_type == wgpu::CompilationMessageType::Error)
            .map(|m| {
                let line = m.location.as_ref().map_or(0, |l| l.line_number);
                format!("{line} {}", m.message)
            })
            .collect();
        if !problems.is_empty() {
            return Err(problems.join("\n"));
        }

        let dfg_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("dfg lut"),
            size: wgpu::Extent3d {
                width: 16,
                height: 16,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rg16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &dfg_texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            include_bytes!("../../web/gpu/dfg.bin"),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(16 * 4),
                rows_per_image: Some(16),
            },
            wgpu::Extent3d {
                width: 16,
                height: 16,
                depth_or_array_layers: 1,
            },
        );
        let dfg_view = dfg_texture.create_view(&Default::default());
        let dfg_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("dfg"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        let shadow_sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("shadow"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            compare: Some(wgpu::CompareFunction::LessEqual),
            ..Default::default()
        });

        let visible = wgpu::ShaderStages::VERTEX_FRAGMENT;
        let shadow_layout0 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("lit shadow group 0"),
            entries: &[storage_entry(6, wgpu::ShaderStages::VERTEX)],
        });
        let layout0 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("lit group 0"),
            entries: &[
                uniform_entry(0, visible, None, false),
                storage_entry(1, visible),
                texture_entry(2, visible, false),
                sampler_entry(3, visible, wgpu::SamplerBindingType::Filtering),
                texture_entry(4, visible, true),
                sampler_entry(5, visible, wgpu::SamplerBindingType::Comparison),
                storage_entry(6, visible),
            ],
        });
        let layout1 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("lit group 1"),
            entries: &[storage_entry(0, visible)],
        });
        let layout2 = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("lit shadow clip"),
            entries: &[uniform_entry(0, wgpu::ShaderStages::VERTEX, None, false)],
        });
        let main_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("lit main"),
            bind_group_layouts: &[Some(&layout0), Some(&layout1)],
            immediate_size: 0,
        });
        let shadow_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("lit shadow"),
            bind_group_layouts: &[Some(&shadow_layout0), Some(&layout1), Some(&layout2)],
            immediate_size: 0,
        });

        let static_buffers: [Option<wgpu::VertexBufferLayout<'static>>; 2] = [
            Some(wgpu::VertexBufferLayout {
                array_stride: 24,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &STATIC_ATTRIBUTES,
            }),
            Some(wgpu::VertexBufferLayout {
                array_stride: 4,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &INSTANCE_ATTRIBUTES,
            }),
        ];
        let skinned_buffers: [Option<wgpu::VertexBufferLayout<'static>>; 2] = [
            Some(wgpu::VertexBufferLayout {
                array_stride: 44,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &SKINNED_ATTRIBUTES,
            }),
            Some(wgpu::VertexBufferLayout {
                array_stride: 4,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &INSTANCE_ATTRIBUTES,
            }),
        ];
        let target = [Some(wgpu::ColorTargetState {
            format: srgb,
            blend: None,
            write_mask: wgpu::ColorWrites::ALL,
        })];
        let make = |shadow: bool, skinned: bool, samples: u32, reversed: bool| {
            let (layout, entry, buffers): (&wgpu::PipelineLayout, &str, &[Option<wgpu::VertexBufferLayout>]) = if shadow {
                let entry = if skinned { "shadow_vertex_skinned_main" } else { "shadow_vertex_main" };
                (&shadow_layout, entry, if skinned { &skinned_buffers } else { &static_buffers })
            } else {
                let entry = if skinned { "vertex_skinned_main" } else { "vertex_main" };
                (&main_layout, entry, if skinned { &skinned_buffers } else { &static_buffers })
            };
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("lit pipeline"),
                layout: Some(layout),
                vertex: wgpu::VertexState {
                    module: &module,
                    entry_point: Some(entry),
                    compilation_options: Default::default(),
                    buffers,
                },
                fragment: if shadow {
                    None
                } else {
                    Some(wgpu::FragmentState {
                        module: &module,
                        entry_point: Some("fragment_main"),
                        compilation_options: Default::default(),
                        targets: &target,
                    })
                },
                primitive: wgpu::PrimitiveState {
                    front_face: wgpu::FrontFace::Ccw,
                    cull_mode: Some(if shadow { wgpu::Face::Front } else { wgpu::Face::Back }),
                    ..Default::default()
                },
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: if shadow {
                        wgpu::TextureFormat::Depth32Float
                    } else {
                        wgpu::TextureFormat::Depth24Plus
                    },
                    depth_write_enabled: Some(true),
                    depth_compare: Some(if reversed {
                        wgpu::CompareFunction::GreaterEqual
                    } else {
                        wgpu::CompareFunction::LessEqual
                    }),
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: wgpu::MultisampleState {
                    count: if shadow { 1 } else { samples },
                    ..Default::default()
                },
                multiview_mask: None,
                cache: None,
            })
        };
        let shadow_pipelines = Pipelines {
            static_pipeline: make(true, false, 4, false),
            skinned_pipeline: make(true, true, 4, false),
        };
        let mut main_pipelines = std::collections::HashMap::new();
        for samples in [4u32, 1] {
            main_pipelines.insert(
                samples,
                [
                    Pipelines {
                        static_pipeline: make(false, false, samples, false),
                        skinned_pipeline: make(false, true, samples, false),
                    },
                    Pipelines {
                        static_pipeline: make(false, false, samples, true),
                        skinned_pipeline: make(false, true, samples, true),
                    },
                ],
            );
        }

        let mut shadow_clip_buffers = Vec::with_capacity(SHADOW_LAYERS);
        let mut shadow_clip_groups = Vec::with_capacity(SHADOW_LAYERS);
        for _ in 0..SHADOW_LAYERS {
            let buffer = device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("shadow clip"),
                size: 64,
                usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let group = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("shadow clip"),
                layout: &layout2,
                entries: &[wgpu::BindGroupEntry {
                    binding: 0,
                    resource: buffer.as_entire_binding(),
                }],
            });
            shadow_clip_buffers.push(buffer);
            shadow_clip_groups.push(group);
        }

        let features = device.features();
        let timestamp_available = features.contains(wgpu::Features::TIMESTAMP_QUERY)
            && features.contains(wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS);
        let (timestamp_sender, timestamp_receiver) = mpsc::channel();
        let mut timestamp_slots = Vec::new();
        if timestamp_available {
            for _ in 0..8 {
                let query_set = device.create_query_set(&wgpu::QuerySetDescriptor {
                    label: Some("frame timestamps"),
                    ty: wgpu::QueryType::Timestamp,
                    count: 2,
                });
                let resolve = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("timestamp resolve"),
                    size: 16,
                    usage: wgpu::BufferUsages::QUERY_RESOLVE
                        | wgpu::BufferUsages::COPY_SRC
                        | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                let map = device.create_buffer(&wgpu::BufferDescriptor {
                    label: Some("timestamp map"),
                    size: 16,
                    usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
                    mapped_at_creation: false,
                });
                timestamp_slots.push(TimestampSlot {
                    query_set,
                    resolve,
                    map,
                    in_flight: false,
                });
            }
        }
        let timestamp_period = queue.get_timestamp_period();

        Ok(Self {
            device,
            queue,
            srgb,
            module: module.clone(),
            dfg_view,
            dfg_sampler,
            shadow_sampler,
            layout0: layout0.clone(),
            shadow_layout0,
            layout1,
            main_layout,
            shadow_pipelines,
            main_pipelines,
            geometries: std::collections::HashMap::new(),
            buffers: [None, None, None, None, None],
            frame_address: 0,
            group0: None,
            shadow_group0: None,
            group1: None,
            group0_dirty: true,
            group1_dirty: true,
            shadow: None,
            targets: None,
            shadow_clip_buffers: shadow_clip_buffers.try_into().ok().unwrap(),
            shadow_clip_groups: shadow_clip_groups.try_into().ok().unwrap(),
            timestamp_available,
            timestamp_slots,
            timestamp_frame: 0,
            timestamp_period,
            timestamp_sender,
            timestamp_receiver,
            gpu_times: Vec::new(),
        })
    }

    pub fn frame_index(&self) -> u64 {
        self.timestamp_frame
    }

    pub fn take_gpu_times(&mut self) -> Vec<(u64, f64)> {
        self.collect_gpu_times();
        std::mem::take(&mut self.gpu_times)
    }

    fn collect_gpu_times(&mut self) {
        if !self.timestamp_available {
            return;
        }
        let _ = self.device.poll(wgpu::PollType::Poll);
        while let Ok((slot_index, frame_id, result)) = self.timestamp_receiver.try_recv() {
            let slot = &mut self.timestamp_slots[slot_index];
            slot.in_flight = false;
            if result.is_ok() {
                if let Ok(data) = slot.map.slice(..).get_mapped_range() {
                    let stamps: &[u64] = bytemuck::cast_slice(&data);
                    if stamps.len() >= 2 {
                        let ms = (stamps[1].saturating_sub(stamps[0])) as f64
                            * self.timestamp_period as f64
                            / 1e6;
                        self.gpu_times.push((frame_id, ms));
                    }
                }
                slot.map.unmap();
            }
        }
    }

    fn ensure_group0(&mut self) -> Result<(), String> {
        if !self.group0_dirty && self.group0.is_some() {
            return Ok(());
        }
        let (Some(frame), Some(materials), Some(bones)) =
            (&self.buffers[0], &self.buffers[2], &self.buffers[3])
        else {
            return Err("Missing lit buffer".into());
        };
        let Some(shadow) = &self.shadow else {
            return Err("Missing lit buffer".into());
        };
        let group0 = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("lit group 0"),
            layout: &self.layout0,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: frame.buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: materials.buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&self.dfg_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&self.dfg_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::TextureView(&shadow.view),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::Sampler(&self.shadow_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: bones.buffer.as_entire_binding(),
                },
            ],
        });
        let shadow_group0 = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("lit shadow group 0"),
            layout: &self.shadow_layout0,
            entries: &[wgpu::BindGroupEntry {
                binding: 6,
                resource: bones.buffer.as_entire_binding(),
            }],
        });
        self.group0 = Some(group0);
        self.shadow_group0 = Some(shadow_group0);
        self.group0_dirty = false;
        Ok(())
    }

    fn ensure_group1(&mut self) -> Result<(), String> {
        if !self.group1_dirty && self.group1.is_some() {
            return Ok(());
        }
        let Some(objects) = &self.buffers[1] else {
            return Err("Missing objects buffer".into());
        };
        self.group1 = Some(self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("lit group 1"),
            layout: &self.layout1,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: objects.buffer.as_entire_binding(),
            }],
        }));
        self.group1_dirty = false;
        Ok(())
    }

    fn ensure_shadow(&mut self, size: u32, count: u32) {
        let size = size.max(1);
        let layers = count.max(1).min(SHADOW_LAYERS as u32) as usize;
        if let Some(shadow) = &self.shadow
            && shadow.size == size
            && shadow.count as usize == layers
        {
            return;
        }
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("shadow"),
            size: wgpu::Extent3d {
                width: size,
                height: size,
                depth_or_array_layers: layers as u32,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = texture.create_view(&wgpu::TextureViewDescriptor {
            dimension: Some(wgpu::TextureViewDimension::D2Array),
            ..Default::default()
        });
        let mut views = Vec::with_capacity(layers);
        for i in 0..layers {
            views.push(texture.create_view(&wgpu::TextureViewDescriptor {
                dimension: Some(wgpu::TextureViewDimension::D2),
                base_array_layer: i as u32,
                array_layer_count: Some(1),
                ..Default::default()
            }));
        }
        self.shadow = Some(ShadowState {
            _texture: texture,
            view,
            layers: views,
            size,
            count: layers as u32,
        });
        self.group0_dirty = true;
    }

    fn ensure_targets(&mut self, width: u32, height: u32, samples: u32) {
        if let Some(targets) = &self.targets
            && targets.size == (width, height)
            && targets.samples == samples
        {
            return;
        }
        let msaa = if samples > 1 {
            Some(self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("main msaa"),
                size: wgpu::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: samples,
                dimension: wgpu::TextureDimension::D2,
                format: self.srgb,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
                texture_binding_view_dimension: None,
            }))
        } else {
            None
        };
        let msaa_view = msaa.as_ref().map(|t| t.create_view(&Default::default()));
        let depth = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("main depth"),
            size: wgpu::Extent3d {
                width,
                height,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: samples,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Depth24Plus,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let depth_view = depth.create_view(&Default::default());
        self.targets = Some(TargetState {
            _msaa: msaa,
            msaa_view,
            _depth: depth,
            depth_view,
            size: (width, height),
            samples,
        });
    }

    fn ensure_main_pipelines(&mut self, samples: u32) {
        if self.main_pipelines.contains_key(&samples) {
            return;
        }
        let static_buffers: [Option<wgpu::VertexBufferLayout<'static>>; 2] = [
            Some(wgpu::VertexBufferLayout {
                array_stride: 24,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &STATIC_ATTRIBUTES,
            }),
            Some(wgpu::VertexBufferLayout {
                array_stride: 4,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &INSTANCE_ATTRIBUTES,
            }),
        ];
        let skinned_buffers: [Option<wgpu::VertexBufferLayout<'static>>; 2] = [
            Some(wgpu::VertexBufferLayout {
                array_stride: 44,
                step_mode: wgpu::VertexStepMode::Vertex,
                attributes: &SKINNED_ATTRIBUTES,
            }),
            Some(wgpu::VertexBufferLayout {
                array_stride: 4,
                step_mode: wgpu::VertexStepMode::Instance,
                attributes: &INSTANCE_ATTRIBUTES,
            }),
        ];
        let make = |skinned: bool, reversed: bool| {
            let (entry, buffers): (&str, &[Option<wgpu::VertexBufferLayout>]) = if skinned {
                ("vertex_skinned_main", &skinned_buffers)
            } else {
                ("vertex_main", &static_buffers)
            };
            self.device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some("lit main pipeline"),
                layout: Some(&self.main_layout),
                vertex: wgpu::VertexState {
                    module: &self.module,
                    entry_point: Some(entry),
                    compilation_options: Default::default(),
                    buffers,
                },
                fragment: Some(wgpu::FragmentState {
                    module: &self.module,
                    entry_point: Some("fragment_main"),
                    compilation_options: Default::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format: self.srgb,
                        blend: None,
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                primitive: wgpu::PrimitiveState {
                    front_face: wgpu::FrontFace::Ccw,
                    cull_mode: Some(wgpu::Face::Back),
                    ..Default::default()
                },
                depth_stencil: Some(wgpu::DepthStencilState {
                    format: wgpu::TextureFormat::Depth24Plus,
                    depth_write_enabled: Some(true),
                    depth_compare: Some(if reversed {
                        wgpu::CompareFunction::GreaterEqual
                    } else {
                        wgpu::CompareFunction::LessEqual
                    }),
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: wgpu::MultisampleState {
                    count: samples,
                    ..Default::default()
                },
                multiview_mask: None,
                cache: None,
            })
        };
        self.main_pipelines.insert(
            samples,
            [
                Pipelines {
                    static_pipeline: make(false, false),
                    skinned_pipeline: make(true, false),
                },
                Pipelines {
                    static_pipeline: make(false, true),
                    skinned_pipeline: make(true, true),
                },
            ],
        );
    }

    pub fn draw(
        &mut self,
        words: &[u32],
        target: &wgpu::TextureView,
        width: u32,
        height: u32,
    ) -> Result<(), String> {
        if words.len() < 7
            || words[0] != 3
            || words[1] as usize != words.len()
            || words[6] < 7
            || words[6] as usize > words.len()
        {
            return Err("Invalid frame".into());
        }
        let end = words[6] as usize;
        self.collect_gpu_times();
        self.timestamp_frame += 1;
        let frame_id = self.timestamp_frame;
        let mut slot_index = None;
        if self.timestamp_available && !self.timestamp_slots.is_empty() {
            let index = (frame_id as usize) % self.timestamp_slots.len();
            if !self.timestamp_slots[index].in_flight {
                slot_index = Some(index);
            }
        }
        let mut timestamp_written = false;
        let visible = width > 0 && height > 0;
        let mut at = 7usize;
        while at < end {
            let command = words[at];
            match command {
                10 => {
                    if at + 9 > end {
                        return Err("Invalid lit command".into());
                    }
                    let id = words[at + 1];
                    let vertex_address = address(words, at + 2);
                    let vertex_bytes = words[at + 4] as usize;
                    let index_address = address(words, at + 5);
                    let index_count = words[at + 7];
                    let skinned = words[at + 8] != 0;
                    if let Some(old) = self.geometries.remove(&id) {
                        old.vertices.destroy();
                        old.indices.destroy();
                    }
                    let vertices = self.device.create_buffer(&wgpu::BufferDescriptor {
                        label: Some("geometry vertices"),
                        size: vertex_bytes as u64,
                        usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    });
                    let indices = self.device.create_buffer(&wgpu::BufferDescriptor {
                        label: Some("geometry indices"),
                        size: index_count as u64 * 4,
                        usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
                        mapped_at_creation: false,
                    });
                    if vertex_bytes > 0 {
                        let data = unsafe { memory(vertex_address, vertex_bytes) };
                        self.queue.write_buffer(&vertices, 0, data);
                    }
                    if index_count > 0 {
                        let data = unsafe { memory(index_address, index_count as usize * 4) };
                        self.queue.write_buffer(&indices, 0, data);
                    }
                    self.geometries.insert(
                        id,
                        Geometry {
                            vertices,
                            indices,
                            count: index_count,
                            skinned,
                        },
                    );
                    at += 9;
                }
                11 => {
                    if at + 7 > end {
                        return Err("Invalid lit command".into());
                    }
                    let which = words[at + 1] as usize;
                    let address = address(words, at + 2);
                    let bytes = words[at + 4] as usize;
                    let offset = words[at + 5] as u64;
                    let capacity = words[at + 6];
                    if which > 4 {
                        return Err("Invalid lit buffer".into());
                    }
                    if which == 0 {
                        self.frame_address = address;
                    }
                    let replace = match &self.buffers[which] {
                        Some(entry) => entry.capacity != capacity,
                        None => true,
                    };
                    if replace {
                        let size = (capacity as u64).max(MINIMUM[which]);
                        self.buffers[which] = Some(BufferEntry {
                            buffer: self.device.create_buffer(&wgpu::BufferDescriptor {
                                label: Some("lit buffer"),
                                size,
                                usage: usage(which),
                                mapped_at_creation: false,
                            }),
                            capacity,
                        });
                        if which == 0 || which == 2 || which == 3 {
                            self.group0_dirty = true;
                        }
                        if which == 1 {
                            self.group1_dirty = true;
                        }
                    }
                    if bytes > 0 {
                        let data = unsafe { memory(address, bytes) };
                        let entry = self.buffers[which].as_ref().unwrap();
                        self.queue.write_buffer(&entry.buffer, offset, data);
                    }
                    at += 7;
                }
                12 => {
                    if at + 9 > end {
                        return Err("Invalid lit command".into());
                    }
                    let samples = words[at + 1];
                    let size = words[at + 2];
                    let cascades = words[at + 3];
                    let r = f32::from_bits(words[at + 4]);
                    let g = f32::from_bits(words[at + 5]);
                    let b = f32::from_bits(words[at + 6]);
                    let alpha = f32::from_bits(words[at + 7]);
                    let reversed = words[at + 8] != 0;
                    let clear = if alpha == 1.0 {
                        wgpu::Color {
                            r: r as f64,
                            g: g as f64,
                            b: b as f64,
                            a: alpha as f64,
                        }
                    } else {
                        wgpu::Color {
                            r: premultiplied(r, alpha) as f64,
                            g: premultiplied(g, alpha) as f64,
                            b: premultiplied(b, alpha) as f64,
                            a: alpha as f64,
                        }
                    };
                    at += 9;
                    self.ensure_shadow(size, cascades);
                    if visible {
                        self.ensure_targets(width, height, samples);
                        self.ensure_main_pipelines(samples);
                    }
                    self.ensure_group0()?;
                    self.ensure_group1()?;
                    if visible && cascades > 0 {
                        for i in 0..cascades.min(SHADOW_LAYERS as u32) as usize {
                            let offset = self.frame_address + (132 + i * 16) as u64 * 4;
                            let data = unsafe { memory(offset, 64) };
                            self.queue.write_buffer(&self.shadow_clip_buffers[i], 0, data);
                        }
                    }
                    let mut encoder = if visible {
                        Some(self.device.create_command_encoder(
                            &wgpu::CommandEncoderDescriptor {
                                label: Some("lit frame"),
                            },
                        ))
                    } else {
                        None
                    };
                    if let (Some(enc), Some(index)) = (encoder.as_mut(), slot_index)
                        && !timestamp_written
                    {
                        enc.write_timestamp(&self.timestamp_slots[index].query_set, 0);
                        timestamp_written = true;
                    }
                    for pass_index in 0..cascades as usize {
                        if at >= end {
                            return Err("Invalid lit command".into());
                        }
                        let count = words[at] as usize;
                        at += 1;
                        if at + count * 3 > end {
                            return Err("Invalid lit command".into());
                        }
                        if !visible || pass_index >= SHADOW_LAYERS {
                            at += count * 3;
                            continue;
                        }
                        let shadow = self.shadow.as_ref().unwrap();
                        let pass = encoder.as_mut().unwrap().begin_render_pass(
                            &wgpu::RenderPassDescriptor {
                                label: Some("lit shadow"),
                                color_attachments: &[],
                                depth_stencil_attachment: Some(
                                    wgpu::RenderPassDepthStencilAttachment {
                                        view: &shadow.layers[pass_index],
                                        depth_ops: Some(wgpu::Operations {
                                            load: wgpu::LoadOp::Clear(1.0),
                                            store: wgpu::StoreOp::Store,
                                        }),
                                        stencil_ops: None,
                                    },
                                ),
                                timestamp_writes: None,
                                occlusion_query_set: None,
                                multiview_mask: None,
                            },
                        );
                        self.draw_pass(pass, count, words, &mut at, pass_index)?;
                    }
                    if at >= end {
                        return Err("Invalid lit command".into());
                    }
                    let count = words[at] as usize;
                    at += 1;
                    if at + count * 3 > end {
                        return Err("Invalid lit command".into());
                    }
                    if visible {
                        let targets = self.targets.as_ref().unwrap();
                        let (view, resolve_target, store) = if samples > 1 {
                            (targets.msaa_view.as_ref().unwrap(), Some(target), wgpu::StoreOp::Discard)
                        } else {
                            (target, None, wgpu::StoreOp::Store)
                        };
                        let pass = encoder.as_mut().unwrap().begin_render_pass(
                            &wgpu::RenderPassDescriptor {
                                label: Some("lit main"),
                                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                                    view,
                                    depth_slice: None,
                                    resolve_target,
                                    ops: wgpu::Operations {
                                        load: wgpu::LoadOp::Clear(clear),
                                        store,
                                    },
                                })],
                                depth_stencil_attachment: Some(
                                    wgpu::RenderPassDepthStencilAttachment {
                                        view: &targets.depth_view,
                                        depth_ops: Some(wgpu::Operations {
                                            load: wgpu::LoadOp::Clear(if reversed { 0.0 } else { 1.0 }),
                                            store: wgpu::StoreOp::Discard,
                                        }),
                                        stencil_ops: None,
                                    },
                                ),
                                timestamp_writes: None,
                                occlusion_query_set: None,
                                multiview_mask: None,
                            },
                        );
                        let pipelines = &self.main_pipelines[&samples][reversed as usize];
                        self.draw_main(pass, count, words, &mut at, pipelines)?;
                    } else {
                        at += count * 3;
                    }
                    if let Some(mut enc) = encoder {
                        if let Some(index) = slot_index {
                            let slot = &self.timestamp_slots[index];
                            enc.write_timestamp(&slot.query_set, 1);
                            enc.resolve_query_set(&slot.query_set, 0..2, &slot.resolve, 0);
                            enc.copy_buffer_to_buffer(&slot.resolve, 0, &slot.map, 0, 16);
                        }
                        self.queue.submit([enc.finish()]);
                    }
                }
                _ => return Err("Invalid lit command".into()),
            }
        }
        if timestamp_written
            && let Some(index) = slot_index
        {
            let sender = self.timestamp_sender.clone();
            let slot = &mut self.timestamp_slots[index];
            slot.map
                .slice(..)
                .map_async(wgpu::MapMode::Read, move |result| {
                    let _ = sender.send((index, frame_id, result));
                });
            slot.in_flight = true;
        }
        Ok(())
    }

    fn draw_pass<'a>(
        &'a self,
        mut pass: wgpu::RenderPass<'a>,
        count: usize,
        words: &[u32],
        at: &mut usize,
        layer: usize,
    ) -> Result<(), String> {
        pass.set_bind_group(0, self.shadow_group0.as_ref().unwrap(), &[]);
        pass.set_bind_group(1, self.group1.as_ref().unwrap(), &[]);
        pass.set_bind_group(2, &self.shadow_clip_groups[layer], &[]);
        let mut active: Option<bool> = None;
        for _ in 0..count {
            let id = words[*at];
            let instances = words[*at + 1];
            let first = words[*at + 2];
            *at += 3;
            let geometry = self
                .geometries
                .get(&id)
                .ok_or_else(|| format!("Unknown geometry {id}"))?;
            if active != Some(geometry.skinned) {
                let pipelines = &self.shadow_pipelines;
                pass.set_pipeline(if geometry.skinned {
                    &pipelines.skinned_pipeline
                } else {
                    &pipelines.static_pipeline
                });
                active = Some(geometry.skinned);
            }
            self.bind_geometry(&mut pass, geometry, instances, first);
        }
        drop(pass);
        Ok(())
    }

    fn draw_main<'a>(
        &'a self,
        mut pass: wgpu::RenderPass<'a>,
        count: usize,
        words: &[u32],
        at: &mut usize,
        pipelines: &'a Pipelines,
    ) -> Result<(), String> {
        pass.set_bind_group(0, self.group0.as_ref().unwrap(), &[]);
        pass.set_bind_group(1, self.group1.as_ref().unwrap(), &[]);
        let mut active: Option<bool> = None;
        for _ in 0..count {
            let id = words[*at];
            let instances = words[*at + 1];
            let first = words[*at + 2];
            *at += 3;
            let geometry = self
                .geometries
                .get(&id)
                .ok_or_else(|| format!("Unknown geometry {id}"))?;
            if active != Some(geometry.skinned) {
                pass.set_pipeline(if geometry.skinned {
                    &pipelines.skinned_pipeline
                } else {
                    &pipelines.static_pipeline
                });
                active = Some(geometry.skinned);
            }
            self.bind_geometry(&mut pass, geometry, instances, first);
        }
        drop(pass);
        Ok(())
    }

    fn bind_geometry<'a>(
        &'a self,
        pass: &mut wgpu::RenderPass<'a>,
        geometry: &'a Geometry,
        instances: u32,
        first: u32,
    ) {
        pass.set_vertex_buffer(0, geometry.vertices.slice(..));
        if let Some(instances_buffer) = &self.buffers[4] {
            pass.set_vertex_buffer(1, instances_buffer.buffer.slice(..));
        }
        pass.set_index_buffer(geometry.indices.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..geometry.count, 0, first..first + instances);
    }
}

fn uniform_entry(
    binding: u32,
    visibility: wgpu::ShaderStages,
    size: Option<NonZeroU64>,
    has_dynamic_offset: bool,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset,
            min_binding_size: size,
        },
        count: None,
    }
}

fn storage_entry(binding: u32, visibility: wgpu::ShaderStages) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only: true },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn texture_entry(
    binding: u32,
    visibility: wgpu::ShaderStages,
    depth_array: bool,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Texture {
            sample_type: if depth_array {
                wgpu::TextureSampleType::Depth
            } else {
                wgpu::TextureSampleType::Float { filterable: true }
            },
            view_dimension: if depth_array {
                wgpu::TextureViewDimension::D2Array
            } else {
                wgpu::TextureViewDimension::D2
            },
            multisampled: false,
        },
        count: None,
    }
}

fn sampler_entry(
    binding: u32,
    visibility: wgpu::ShaderStages,
    binding_type: wgpu::SamplerBindingType,
) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility,
        ty: wgpu::BindingType::Sampler(binding_type),
        count: None,
    }
}

