//! Draws the version 3 basic commands (1 to 4 in src/render/renderer.blood) through the executor, with the
//! shader and the states of host/web/gpu/replay.js. PRD-003 moves these scenes to command streams and
//! deletes this file.

use std::collections::HashMap;

use crate::exec::{Canvas, Exec};
use crate::frame::premultiplied;

const PAGE: &str = include_str!("../../web/gpu/replay.js");
const STRIDE: u32 = 80;
const COPY_DST: u32 = 8;
const INDEX: u32 = 16;
const VERTEX: u32 = 32;
const STORAGE: u32 = 128;

struct Geometry {
    vertices: u32,
    indices: u32,
    count: u32,
}

struct Batch {
    buffer: u32,
    group: u32,
    capacity: u32,
}

#[derive(Default)]
pub struct Basic {
    next: u32,
    creates: Vec<u32>,
    commands: Vec<u32>,
    destroys: Vec<u32>,
    layouts: [u32; 2],
    /// By format (sRGB, linear), then plain or instanced, then opaque or blended, then normal or reversed depth.
    pipelines: [[[[u32; 2]; 2]; 2]; 2],
    draws: Option<Batch>,
    depth: Option<(u32, u32, u32, u32)>,
    geometries: HashMap<u32, Geometry>,
    batches: HashMap<u32, Batch>,
}

fn text(value: &str) -> Vec<u32> {
    let mut words = vec![value.len() as u32];
    words.extend(value.as_bytes().chunks(4).map(|chunk| {
        let mut word = [0u8; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        u32::from_le_bytes(word)
    }));
    words
}

impl Basic {
    fn create(&mut self, code: u32, arguments: &[&[u32]]) -> u32 {
        self.next += 1;
        let id = self.next + 3;
        let words: Vec<u32> = arguments.concat();
        self.creates.push((words.len() as u32 + 2) << 8 | code);
        self.creates.push(id);
        self.creates.extend(words);
        id
    }

    fn command(&mut self, code: u32, arguments: &[u32]) {
        self.commands.push((arguments.len() as u32 + 1) << 8 | code);
        self.commands.extend_from_slice(arguments);
    }

    /// The data is a part of the frame, which stays in place while the executor runs.
    fn write(&mut self, buffer: u32, offset: u32, data: &[u32]) {
        let address = data.as_ptr() as u64;
        self.command(16, &[buffer, offset, address as u32, (address >> 32) as u32, data.len() as u32 * 4]);
    }

    fn start(&mut self) -> Result<(), String> {
        let code = PAGE.split('`').nth(1).ok_or("replay.js has no shader")?;
        let (vertex, rest) = code.split_once("@vertex").ok_or("replay.js has no vertex shader")?;
        let (plain, rest) = rest.split_once("struct Batch").ok_or("replay.js has no batch shader")?;
        let (batch, fragment) = rest.split_once("@fragment").ok_or("replay.js has no fragment shader")?;
        let sources = [
            format!("{vertex}@vertex{plain}@fragment{fragment}"),
            format!("{vertex}struct Batch{batch}@fragment{fragment}"),
        ];
        for (binding, source) in sources.iter().enumerate() {
            let entry = [text("read-only-storage"), text(""), text("")].concat();
            let layout = self.create(5, &[&[1, binding as u32, 1, 0, 0], &entry]);
            let module = self.create(7, &[&text(source)]);
            self.layouts[binding] = layout;
            for (linear, format) in ["canvas-srgb", "canvas"].iter().enumerate() {
                for blended in 0..2 {
                    let blend = if blended == 0 {
                        vec![0]
                    } else {
                        let names = ["src-alpha", "one-minus-src-alpha", "add", "one", "one-minus-src-alpha", "add"];
                        [vec![1], names.map(text).concat()].concat()
                    };
                    for reversed in 0..2 {
                        let compare = if reversed == 0 { "less-equal" } else { "greater-equal" };
                        let state = [
                            ["triangle-list", "", "ccw", "back"].map(text).concat(),
                            vec![1, 0],
                            text("depth24plus"),
                            vec![1],
                            [compare, "always", "keep", "keep", "keep"].map(text).concat(),
                            vec![0xff, 0xff, 0, 0, 0],
                        ]
                        .concat();
                        self.pipelines[linear][binding][blended][reversed] = self.create(
                            8,
                            &[
                                &[1, layout, 1, 12, 0, 1, 0, 0, 0],
                                &text("float32x3"),
                                &[1],
                                &text(format),
                                &[15],
                                &blend,
                                &[module, module],
                                &state,
                            ],
                        );
                    }
                }
            }
        }
        Ok(())
    }

    /// A storage buffer and its group. The caller replaces the old one.
    fn storage(&mut self, binding: u32, bytes: u32, capacity: u32) -> Batch {
        let buffer = self.create(1, &[&[bytes, STORAGE | COPY_DST]]);
        let layout = self.layouts[binding as usize];
        let group = self.create(6, &[&[layout, 1, binding, buffer, 0, 0]]);
        Batch { buffer, group, capacity }
    }

    pub fn draw(&mut self, exec: &mut Exec, words: &[u32], canvas: Option<&Canvas>) -> Result<(), String> {
        let end = words[6] as usize;
        let (width, height) = (words[2], words[3]);
        if self.next == 0 {
            self.start()?;
        }
        let word = |at: usize| words[..end].get(at).copied().ok_or("Invalid command");
        let range = |at: usize, count: usize| words.get(at..at + count).ok_or("Invalid command");
        if canvas.is_some() && self.depth.is_none_or(|(_, _, w, h)| (w, h) != (width, height)) {
            if let Some((texture, view, ..)) = self.depth.take() {
                self.destroys.extend([texture, view]);
            }
            let texture = self.create(2, &[&[width, height, 1, 1, 1, 16], &text("2d"), &text("depth24plus")]);
            let view = self.create(3, &[&[texture, 0, 0, 0, 0], &text(""), &text(""), &text("all")]);
            self.depth = Some((texture, view, width, height));
        }

        // One storage buffer holds every pass of a frame. Each pass draws from its own first instance.
        let (mut at, mut total) = (7, 0);
        while at < end {
            match words[at] {
                1 => at += 4 + (word(at + 2)? + word(at + 3)?) as usize,
                2 | 4 => {
                    total += word(at + 1)?;
                    at += 7 + word(at + 1)? as usize * 23;
                }
                3 => at += 3,
                _ => return Err("Invalid command".into()),
            }
        }
        if self.draws.as_ref().is_none_or(|draws| draws.capacity < total) {
            if let Some(old) = self.draws.take() {
                self.destroys.extend([old.buffer, old.group]);
            }
            let capacity = total.max(64);
            self.draws = Some(self.storage(0, capacity * STRIDE, capacity));
        }
        let (draws, draws_group) = self.draws.as_ref().map(|d| (d.buffer, d.group)).unwrap();

        let (mut at, mut matrix, mut first) = (7, end, 0);
        while at < end {
            let command = words[at];
            if command == 1 {
                let (id, vertices, indices) = (word(at + 1)?, word(at + 2)?, word(at + 3)?);
                let geometry = Geometry {
                    vertices: self.create(1, &[&[vertices * 4, VERTEX | COPY_DST]]),
                    indices: self.create(1, &[&[indices * 4, INDEX | COPY_DST]]),
                    count: indices,
                };
                self.write(geometry.vertices, 0, range(at + 4, vertices as usize)?);
                self.write(geometry.indices, 0, range(at + 4 + vertices as usize, indices as usize)?);
                self.geometries.insert(id, geometry);
                at += 4 + (vertices + indices) as usize;
                continue;
            }
            if command == 3 {
                let (id, length) = (word(at + 1)?, word(at + 2)?);
                let capacity = length / 16;
                if self.batches.get(&id).is_none_or(|batch| batch.capacity != capacity) {
                    if let Some(old) = self.batches.remove(&id) {
                        self.destroys.extend([old.buffer, old.group]);
                    }
                    let batch = self.storage(1, STRIDE + length.max(16) * 4, capacity);
                    self.batches.insert(id, batch);
                }
                let buffer = self.batches[&id].buffer;
                self.write(buffer, STRIDE, range(matrix, length as usize)?);
                matrix += length as usize;
                at += 3;
                continue;
            }
            let linear = command == 4;
            let count = word(at + 1)? as usize;
            let clear = range(at + 2, 4)?;
            let reversed = word(at + 6)?;
            let (ids, data) = (at + 7, at + 7 + count * 3);
            range(data, count * 20)?;
            at = data + count * 20;
            for i in 0..count {
                let batch = words[ids + i * 3 + 1];
                let row = &words[data + i * 20..data + i * 20 + 20];
                if batch == 0 {
                    self.write(draws, (first + i as u32) * STRIDE, row);
                } else {
                    let buffer = self.batches.get(&batch).ok_or("Invalid instance range")?.buffer;
                    self.write(buffer, 0, row);
                }
            }
            let alpha = f32::from_bits(clear[3]);
            let color = [clear[0], clear[1], clear[2]].map(|bits| {
                let c = f32::from_bits(bits);
                (if linear || alpha == 1.0 { c * alpha } else { premultiplied(c, alpha) }).to_bits()
            });
            let depth = self.depth.map_or(0, |(_, view, ..)| view);
            let view = if linear { 2 } else { 3 };
            let depth_clear = if reversed != 0 { 0.0f32 } else { 1.0f32 };
            self.command(18, &[
                depth, 0, depth_clear.to_bits(), 0, 0, 0, 1, view, 0, 0, color[0], color[1], color[2], clear[3],
            ]);
            for i in 0..count {
                let [geometry, batch, instances] = words[ids + i * 3..ids + i * 3 + 3].try_into().unwrap();
                let blended = f32::from_bits(words[data + i * 20 + 19]) < 1.0;
                let geometry = self.geometries.get(&geometry).ok_or("Unknown geometry")?;
                let (vertices, indices, size) = (geometry.vertices, geometry.indices, geometry.count);
                let group = self.batches.get(&batch).map_or(draws_group, |batch| batch.group);
                let instanced = (batch != 0) as usize;
                self.command(21, &[self.pipelines[linear as usize][instanced][blended as usize][reversed as usize]]);
                self.command(22, &[0, group]);
                self.command(23, &[0, vertices, 0]);
                self.command(24, &[indices, 1, 0]);
                self.command(30, &[size, instances, 0, 0, if batch == 0 { first + i as u32 } else { 0 }]);
            }
            self.command(20, &[]);
            first += count as u32;
        }
        let result = exec.execute(&self.creates, &self.commands, &self.destroys, canvas);
        self.creates.clear();
        self.commands.clear();
        self.destroys.clear();
        result
    }
}
