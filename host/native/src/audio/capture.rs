// ALSA capture runs independently of playback. Only start opens a PCM.
use super::{HashMap, Push};
use alsa::pcm::{Access, Format, HwParams, PCM};
use alsa::{Direction, ValueOr};
use std::sync::mpsc::{Sender, channel};
use std::thread::{JoinHandle, spawn};
use std::time::{Duration, Instant};

fn names() -> impl Iterator<Item = String> {
    std::iter::once("default".to_owned()).chain(
        alsa::device_name::HintIter::new(None, c"pcm").into_iter().flatten()
            .filter(|hint| hint.direction != Some(Direction::Playback))
            .filter_map(|hint| hint.name)
            .filter(|name| name != "default" && name != "null"),
    )
}

pub fn list(push: &Push) {
    for name in names() {
        let mut words = vec![0, 0];
        crate::input::text(&mut words, &name);
        push(8, &words);
    }
    push(8, &[]);
}

pub struct Capture {
    stop: Sender<()>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for Capture {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

fn open(name: &str, rate: u32) -> alsa::Result<PCM> {
    let pcm = PCM::new(&format!("plug:\"{name}\""), Direction::Capture, true)?;
    let params = HwParams::any(&pcm)?;
    params.set_access(Access::RWInterleaved)?;
    params.set_format(Format::float())?;
    params.set_channels(1)?;
    params.set_rate(rate, ValueOr::Nearest)?;
    params.set_period_size_near(512, ValueOr::Nearest)?;
    params.set_buffer_size_near(4096)?;
    pcm.hw_params(&params)?;
    drop(params);
    pcm.start()?;
    Ok(pcm)
}

pub fn run(active: &mut HashMap<u32, Capture>, push: &Push, code: u32, words: &[u32]) -> Result<(), String> {
    let Some(&id) = words.first() else { return Err("Missing capture id".into()) };
    if code == 87 {
        active.remove(&id);
        return Ok(());
    }
    let &[_, rate, len, ref data @ ..] = words else { return Err("Invalid capture start".into()) };
    let bytes = bytemuck::cast_slice::<u32, u8>(data).get(..len as usize).ok_or("Invalid device length")?;
    let name = std::str::from_utf8(bytes).map_err(|_| "Invalid device name")?;
    active.remove(&id);
    // ALSA accepts configuration strings as device names. Only pass names from its own list.
    let device = if name.is_empty() { Some("default".to_owned()) } else { names().find(|n| n == name) };
    let Some(pcm) = device.filter(|_| rate > 0).and_then(|n| open(&n, rate).ok()) else {
        push(9, &[id, 3, rate]);
        return Ok(());
    };
    let (stop, stopped) = channel();
    let push = push.clone();
    let thread = spawn(move || {
        let io = pcm.io_f32().unwrap();
        let mut block = [0u32; 515];
        block[0] = id;
        let mut offset = 0u64;
        push(9, &[id, 1, rate]);
        let start = Instant::now();
        while stopped.try_recv().is_err() {
            match pcm.wait(Some(20)) {
                Ok(false) => continue,
                Ok(true) => (),
                Err(error) if pcm.try_recover(error, true).is_ok() && pcm.start().is_ok() => continue,
                Err(_) => break,
            }
            let Ok(count) = io.readi(bytemuck::cast_slice_mut(&mut block[3..])) else { break };
            if count == 0 { break; }
            block[1] = offset as u32;
            block[2] = (offset >> 32) as u32;
            push(10, &block[..3 + count]);
            offset += count as u64;
            // Virtual devices such as file and null have no hardware clock.
            let delay = Duration::from_secs_f64(offset as f64 / rate as f64).saturating_sub(start.elapsed());
            if !delay.is_zero() && stopped.recv_timeout(delay).is_ok() { break; }
        }
        drop(io);
        drop(pcm);
        push(9, &[id, 2, rate]);
    });
    active.insert(id, Capture { stop, thread: Some(thread) });
    Ok(())
}
