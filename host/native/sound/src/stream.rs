//! A stream: a source of a voice that reads its file while it plays. It reads with the decoder of the buffers, so it gives
//! the same samples. A thread reads ahead, and the audio thread takes what has arrived.

use std::fs::File;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, SyncSender, TryRecvError, sync_channel};
use std::sync::{Arc, LazyLock, Mutex};

use symphonia::core::codecs::audio::{AudioDecoder, AudioDecoderOptions};
use symphonia::core::codecs::registry::CodecRegistry;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::{Hint, Probe};
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::units::Timestamp;
use symphonia::default::{codecs, formats, meta};
use web_audio_api::AudioBuffer;
use web_audio_api::context::{AudioContext, BaseAudioContext};
use web_audio_api::media_streams::{MediaStream, MediaStreamTrack};
use web_audio_api::node::MediaStreamAudioSourceNode;

/// Frames that the decoder reads before the place of a seek, so that the ones from that place are exact.
const PREROLL: u64 = 8192;
/// The reader sends at least this many frames at a time, and at most CHUNKS of them wait: about 0.3 s of sound.
const CHUNK: usize = 2048;
const CHUNKS: usize = 6;
const QUANTUM: usize = 128;

/// What the commands of a voice change while its stream plays.
pub struct Control {
    pub looping: AtomicBool,
    rate: AtomicU32,
    detune: AtomicU32,
    /// Output frames until a stop with a delay.
    stop_in: AtomicU64,
    /// Cleared by stop(), which reports no end in r188.
    pub report: AtomicBool,
}

impl Control {
    pub fn new(looping: bool, rate: f32, detune: f32) -> Arc<Self> {
        Arc::new(Self {
            looping: AtomicBool::new(looping),
            rate: AtomicU32::new(rate.to_bits()),
            detune: AtomicU32::new(detune.to_bits()),
            stop_in: AtomicU64::new(u64::MAX),
            report: AtomicBool::new(true),
        })
    }
    pub fn set_rate(&self, value: f32) {
        self.rate.store(value.to_bits(), Relaxed);
    }
    pub fn set_detune(&self, value: f32) {
        self.detune.store(value.to_bits(), Relaxed);
    }
    pub fn stop_after(&self, frames: u64) {
        self.report.store(false, Relaxed);
        self.stop_in.store(frames, Relaxed);
    }
    fn speed(&self) -> f64 {
        let (rate, detune) = (f32::from_bits(self.rate.load(Relaxed)), f32::from_bits(self.detune.load(Relaxed)));
        (f64::from(rate) * 2f64.powf(f64::from(detune) / 1200.0)).max(0.0)
    }
}

/// The part of a file that a play() plays, in seconds.
pub struct Part {
    pub delay: f64,
    pub offset: f64,
    pub duration: Option<f64>,
    pub loop_start: f64,
    pub loop_end: f64,
}

/// WAV, FLAC, OGG and MP3. The default lists of the library hold each format, and make each program larger.
static PROBE: LazyLock<Probe> = LazyLock::new(|| {
    let mut probe = Probe::default();
    probe.register_format::<formats::FlacReader<'_>>();
    probe.register_format::<formats::MpaReader<'_>>();
    probe.register_format::<formats::WavReader<'_>>();
    probe.register_format::<formats::OggReader<'_>>();
    // The tags at the start and at the end of an MP3.
    probe.register_metadata::<meta::ApeReader<'_>>();
    probe.register_metadata::<meta::Id3v1Reader<'_>>();
    probe.register_metadata::<meta::Id3v2Reader<'_>>();
    probe
});
static CODECS: LazyLock<CodecRegistry> = LazyLock::new(|| {
    let mut list = CodecRegistry::new();
    list.register_audio_decoder::<codecs::FlacDecoder>();
    list.register_audio_decoder::<codecs::MpaDecoder>();
    list.register_audio_decoder::<codecs::PcmDecoder>();
    list.register_audio_decoder::<codecs::VorbisDecoder>();
    list
});

/// An open file.
struct Track {
    format: Box<dyn FormatReader>,
    decoder: Box<dyn AudioDecoder>,
    id: u32,
    rate: u32,
    /// Playable frames, without the padding of the encoder.
    frames: Option<u64>,
    /// Frames for each tick of a timestamp.
    tick: f64,
}

impl Track {
    fn open(path: &str) -> Result<Self, String> {
        let file = File::open(path).map_err(|error| error.to_string())?;
        let source = MediaSourceStream::new(Box::new(file), Default::default());
        let format = PROBE
            .probe(&Hint::new(), source, FormatOptions::default(), MetadataOptions::default())
            .map_err(|error| error.to_string())?;
        let track = format.default_track(TrackType::Audio).ok_or("no audio track")?;
        let params = track.codec_params.as_ref().and_then(|params| params.audio()).ok_or("no audio track")?;
        let rate = params.sample_rate.filter(|rate| *rate > 0).ok_or("no sample rate")?;
        let tick = track.time_base.map_or(1.0, |base| f64::from(base.numer.get()) * f64::from(rate) / f64::from(base.denom.get()));
        let (id, frames) = (track.id, track.num_frames);
        let decoder = CODECS
            .make_audio_decoder(params, &AudioDecoderOptions::default())
            .map_err(|error| error.to_string())?;
        Ok(Self { format, decoder, id, rate, frames, tick })
    }

    /// The next frames that decode() gives are at or before `frame`.
    fn seek(&mut self, path: &str, frame: u64) -> Result<(), String> {
        if frame <= PREROLL {
            *self = Self::open(path)?;
            return Ok(());
        }
        let ts = Timestamp::new(((frame - PREROLL) as f64 / self.tick) as i64);
        self.format.seek(SeekMode::Accurate, SeekTo::Timestamp { ts, track_id: self.id }).map_err(|error| error.to_string())?;
        self.decoder.reset();
        Ok(())
    }

    /// The frames of the next packet, and the place of the first one. None at the end of the file.
    fn decode(&mut self, planes: &mut Vec<Vec<f32>>) -> Result<Option<u64>, String> {
        loop {
            let packet = match self.format.next_packet() {
                Ok(Some(packet)) => packet,
                Ok(None) => return Ok(None),
                Err(Error::IoError(error)) if error.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(None),
                Err(error) => return Err(error.to_string()),
            };
            if packet.track_id != self.id {
                continue;
            }
            let ticks = packet.pts.get() + packet.trim_start.get() as i64;
            match self.decoder.decode(&packet) {
                Ok(decoded) => {
                    decoded.copy_to_vecs_planar(planes);
                    return Ok(Some((ticks as f64 * self.tick).round().max(0.0) as u64));
                }
                // As the decoder of the buffers, go on after a packet that it cannot read.
                Err(Error::DecodeError(_)) => {}
                Err(error) => return Err(error.to_string()),
            }
        }
    }
}

/// The length of a file in seconds, 0 when the file does not tell it.
pub fn length(path: &str) -> Result<f64, String> {
    let track = Track::open(path)?;
    Ok(track.frames.map_or(0.0, |frames| frames as f64 / f64::from(track.rate)))
}

/// Frames in the order of their play, at the rate of the file.
struct Chunk {
    rate: u32,
    planes: Vec<Vec<f32>>,
}

/// The reading thread. It gives the frames of the part in the order of their play, and ends when the part ends.
fn read(path: &str, part: &Part, control: &Control, send: SyncSender<Chunk>) -> Result<(), String> {
    let mut track = Track::open(path)?;
    let rate = f64::from(track.rate);
    let frame = |seconds: f64| (seconds.max(0.0) * rate).round() as u64;
    let total = track.frames.unwrap_or(u64::MAX);
    // Without a part of its own, Web Audio loops the whole sound.
    let (from, to) = if part.loop_end > part.loop_start && part.loop_start >= 0.0 {
        (frame(part.loop_start).min(total), frame(part.loop_end).min(total))
    } else {
        (0, total)
    };
    let mut left = part.duration.map_or(u64::MAX, frame);
    let mut at = frame(part.offset).min(total);
    if at > 0 {
        track.seek(path, at)?;
    }
    let mut planes = Vec::new();
    let mut chunk = Chunk { rate: track.rate, planes: Vec::new() };
    // Whether a frame came since the last jump back, so that an empty loop ends.
    let mut got = false;
    loop {
        let looping = control.looping.load(Relaxed) && from < to;
        let end = if looping { to } else { total };
        let mut over = left == 0;
        let mut jump = !over && looping && at >= end;
        if !over && !jump && at < end {
            match track.decode(&mut planes)? {
                Some(first) => {
                    let count = planes.first().map_or(0, Vec::len) as u64;
                    if first + count <= at {
                        continue;
                    }
                    at = at.max(first);
                    let skip = at - first;
                    let take = (count - skip).min(end.saturating_sub(at)).min(left);
                    chunk.planes.resize(planes.len(), Vec::new());
                    for (to, from) in chunk.planes.iter_mut().zip(&planes) {
                        to.extend_from_slice(&from[skip as usize..(skip + take) as usize]);
                    }
                    got |= take > 0;
                    at += take;
                    left -= take;
                }
                None => {
                    jump = looping && got;
                    over = !jump;
                }
            }
        } else if !jump {
            over = true;
        }
        let full = chunk.planes.first().map_or(0, Vec::len);
        if full >= CHUNK || (full > 0 && (over || jump || at >= end || left == 0)) {
            let next = Chunk { rate: track.rate, planes: Vec::new() };
            // The voice is gone.
            if send.send(std::mem::replace(&mut chunk, next)).is_err() {
                return Ok(());
            }
        }
        if over {
            return Ok(());
        }
        if jump {
            track.seek(path, from)?;
            at = from;
            got = false;
        }
    }
}

/// The audio thread: 128 frames at the rate of the context, with linear interpolation as a buffer source has.
struct Reader {
    chunks: Receiver<Chunk>,
    control: Arc<Control>,
    context_rate: f64,
    file_rate: f64,
    delay: u64,
    planes: Vec<Vec<f32>>,
    /// The index in `planes` of the next output frame.
    at: f64,
    closed: bool,
    done: bool,
    end: Option<Box<dyn FnOnce(bool) + Send>>,
}

impl Reader {
    fn len(&self) -> usize {
        self.planes.first().map_or(0, Vec::len)
    }

    /// Takes chunks until the frame after `at` is here, or no more have arrived.
    fn fill(&mut self) {
        while !self.closed && self.at as usize + 1 >= self.len() {
            match self.chunks.try_recv() {
                Ok(chunk) => {
                    self.file_rate = f64::from(chunk.rate);
                    self.planes.resize(chunk.planes.len(), Vec::new());
                    for (to, from) in self.planes.iter_mut().zip(chunk.planes) {
                        to.extend(from);
                    }
                }
                Err(TryRecvError::Empty) => return,
                Err(TryRecvError::Disconnected) => self.closed = true,
            }
        }
    }

    fn next(&mut self) -> Option<AudioBuffer> {
        if self.done {
            return None;
        }
        let mut out = vec![vec![0.0f32; QUANTUM]; self.planes.len().max(1)];
        let speed = self.control.speed();
        let mut stop_in = self.control.stop_in.load(Relaxed);
        for i in 0..QUANTUM {
            if stop_in == 0 {
                self.done = true;
                break;
            }
            if self.delay > 0 {
                self.delay -= 1;
                continue;
            }
            self.fill();
            let (low, len) = (self.at as usize, self.len());
            if low >= len {
                self.done = self.closed;
                break;
            }
            // The frame after the last one is the last one. Before the end, wait for it.
            if low + 1 >= len && !self.closed {
                break;
            }
            out.resize(self.planes.len(), vec![0.0; QUANTUM]);
            let mix = (self.at - low as f64) as f32;
            for (to, from) in out.iter_mut().zip(&self.planes) {
                let next = from.get(low + 1).copied().unwrap_or(from[low]);
                to[i] = from[low] * (1.0 - mix) + next * mix;
            }
            self.at += self.file_rate / self.context_rate * speed;
            if stop_in != u64::MAX {
                stop_in -= 1;
            }
        }
        // A stop that came during these frames stays.
        if stop_in != u64::MAX {
            self.control.stop_in.store(stop_in, Relaxed);
        }
        let used = (self.at as usize).min(self.len());
        if used >= CHUNK {
            self.planes.iter_mut().for_each(|plane| drop(plane.drain(..used)));
            self.at -= used as f64;
        }
        if self.done {
            if let Some(end) = self.end.take() {
                end(self.control.report.load(Relaxed));
            }
        }
        Some(AudioBuffer::from(out, self.context_rate as f32))
    }
}

/// A source node that plays the part of the file. `end` runs once on the audio thread, with false after stop().
pub fn node(context: &AudioContext, path: &str, part: Part, control: Arc<Control>, end: impl FnOnce(bool) + Send + 'static) -> MediaStreamAudioSourceNode {
    let (send, chunks) = sync_channel(CHUNKS);
    let context_rate = f64::from(context.sample_rate());
    let delay = (part.delay.max(0.0) * context_rate).round() as u64;
    let reader = Reader {
        chunks,
        control: control.clone(),
        context_rate,
        file_rate: context_rate,
        delay,
        planes: Vec::new(),
        at: 0.0,
        closed: false,
        done: false,
        end: Some(Box::new(end)),
    };
    let path = path.to_string();
    std::thread::spawn(move || {
        if let Err(error) = read(&path, &part, &control, send) {
            eprintln!("threeblood-host: stream {path}: {error}");
        }
    });
    // Only the audio thread locks it. The lock makes the reader shareable, which the track asks for.
    let reader = Mutex::new(reader);
    let track = MediaStreamTrack::from_iter(std::iter::from_fn(move || reader.lock().unwrap().next().map(Ok)));
    context.create_media_stream_source(&MediaStream::from_tracks(vec![track]))
}
