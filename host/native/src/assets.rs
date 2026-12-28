//! Files and images for the next frame input. This module owns input kinds 32 to 35, see
//! src/gpu/stream.blood and src/loaders/image.blood for the request block that comes with command 65.
//! The browser host decodes with createImageBitmap and sends the same records; host/web/assets/index.js.
//! An image is delivered in chunks so that a large picture never becomes one huge record.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use image::ImageDecoder;

use crate::exec::Inbox;

const CHUNK: usize = 4096;

struct Request {
    kind: u32,
    ticket: u32,
    premultiply: u32,
    orientation: u32,
    url: String,
    /// The file of the picture, for a request without a url.
    data: Vec<u8>,
    stopped: bool,
}

static ROOT: OnceLock<PathBuf> = OnceLock::new();
static QUEUE: Mutex<VecDeque<Request>> = Mutex::new(VecDeque::new());

/// The folder that a relative url is read from. The app is started with it.
pub fn set_root(path: &Path) {
    let _ = ROOT.set(path.to_path_buf());
}

/// Reads the request block of command 65 out of the memory of the app. The requests run in the next poll.
pub fn request(address: u64, words: u32) {
    if address == 0 || words == 0 {
        return;
    }
    let view = unsafe { std::slice::from_raw_parts(address as *const u32, words as usize) };
    let mut at = 0usize;
    while at + 6 <= view.len() {
        // The fetch options after the url are for HTTP. A file has no headers, credentials, priority or cache mode.
        let (kind, ticket, premultiply, orientation, length, options) = (
            view[at],
            view[at + 1],
            view[at + 2],
            view[at + 3],
            view[at + 4] as usize,
            view[at + 5] as usize,
        );
        at += 6;
        if at + length + options > view.len() {
            break;
        }
        let mut data: Vec<u8> = view[at..at + length].iter().map(|word| *word as u8).collect();
        let url = if kind == 4 { String::from("image") } else { std::mem::take(&mut data).into_iter().map(char::from).collect() };
        at += length + options;
        let mut queue = QUEUE.lock().unwrap();
        if kind == 3 {
            queue.iter_mut().filter(|request| request.ticket == ticket).for_each(|request| request.stopped = true);
        } else {
            queue.push_back(Request { kind, ticket, premultiply, orientation, url, data, stopped: false });
        }
    }
}

/// The rules of the app side: a relative path of plain characters inside the assets folder.
fn safe_path(url: &str) -> bool {
    !url.is_empty()
        && url.len() <= 512
        && !url.starts_with('/')
        && !url.contains("..")
        && url.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'.' | b'/' | b'_'))
}

fn read(url: &str) -> Result<Vec<u8>, String> {
    if !safe_path(url) {
        return Err(format!("Refused asset path {url}"));
    }
    let root = ROOT.get().ok_or("No assets folder")?;
    std::fs::read(root.join(url)).map_err(|error| format!("{url}: {error}"))
}

/// Decodes PNG, JPEG or WebP to straight alpha RGBA8 in image orientation, then applies the options.
fn decode(request: &Request) -> Result<(u32, u32, Vec<u8>), String> {
    let file = if request.kind == 4 { Vec::new() } else { read(&request.url)? };
    let bytes = if request.kind == 4 { &request.data } else { &file };
    let reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|error| format!("{}: {error}", request.url))?;
    let mut decoder = reader.into_decoder().map_err(|error| format!("{}: {error}", request.url))?;
    let orientation = decoder.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut image = image::DynamicImage::from_decoder(decoder).map_err(|error| format!("{}: {error}", request.url))?;
    image.apply_orientation(orientation);
    let rgba = image.to_rgba8();
    let (width, height) = (rgba.width(), rgba.height());
    let mut pixels = rgba.into_raw();
    if request.orientation == 1 {
        let row = width as usize * 4;
        let rows = height as usize;
        for y in 0..rows / 2 {
            let (top, bottom) = (y * row, (rows - 1 - y) * row);
            for i in 0..row {
                pixels.swap(top + i, bottom + i);
            }
        }
    }
    if request.premultiply == 1 {
        for texel in pixels.chunks_mut(4) {
            let a = texel[3] as u32;
            if a != 255 {
                texel[0] = ((texel[0] as u32 * a + 127) / 255) as u8;
                texel[1] = ((texel[1] as u32 * a + 127) / 255) as u8;
                texel[2] = ((texel[2] as u32 * a + 127) / 255) as u8;
            }
        }
    }
    Ok((width, height, pixels))
}

fn pack(bytes: &[u8], offset: usize, count: usize) -> Vec<u32> {
    let mut words = vec![0u32; count.div_ceil(4)];
    for (i, word) in words.iter_mut().enumerate() {
        let mut value = 0u32;
        for b in 0..4 {
            let at = i * 4 + b;
            if at < count {
                value |= (bytes[offset + at] as u32) << (b * 8);
            }
        }
        *word = value;
    }
    words
}

fn send_image(inbox: &Inbox, ticket: u32, width: u32, height: u32, bytes: &[u8]) {
    let total = bytes.len();
    let mut offset = 0usize;
    while offset < total {
        let count = (total - offset).min(CHUNK * 4);
        let mut payload = vec![ticket, width, height, total as u32, offset as u32];
        payload.extend(pack(bytes, offset, count));
        inbox.push(32, &payload);
        offset += count;
    }
}

fn send_file(inbox: &Inbox, ticket: u32, bytes: &[u8]) {
    let total = bytes.len();
    if total == 0 {
        inbox.push(34, &[ticket, 0, 0]);
        return;
    }
    let mut offset = 0usize;
    while offset < total {
        let count = (total - offset).min(CHUNK * 4);
        let mut payload = vec![ticket, total as u32, offset as u32];
        payload.extend(pack(bytes, offset, count));
        inbox.push(34, &payload);
        offset += count;
    }
}

fn fail(inbox: &Inbox, kind: u32, ticket: u32, message: &str) {
    let text: String = message.chars().take(1000).collect();
    let mut payload = vec![ticket, text.len() as u32];
    for chunk in text.as_bytes().chunks(4) {
        let mut word = [0u8; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        payload.push(u32::from_le_bytes(word));
    }
    inbox.push(if kind == 2 { 35 } else { 33 }, &payload);
}

/// Runs the requests of the last frame and adds their records for the next one.
pub fn poll(inbox: &Inbox) {
    let requests: Vec<Request> = {
        let mut queue = QUEUE.lock().unwrap();
        queue.drain(..).collect()
    };
    for request in requests {
        let result = match request.kind {
            _ if request.stopped => Err(String::from("Stopped")),
            1 | 4 => decode(&request).map(|(width, height, bytes)| {
                send_image(inbox, request.ticket, width, height, &bytes);
            }),
            _ => read(&request.url).map(|bytes| send_file(inbox, request.ticket, &bytes)),
        };
        if let Err(text) = result {
            fail(inbox, request.kind, request.ticket, &text);
        }
    }
}
