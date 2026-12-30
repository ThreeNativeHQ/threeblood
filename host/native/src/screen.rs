//! The pointer, cursor and window calls 90 to 99 of src/gpu/window.blood, with their answers in the frame input.
//! host/web/gpu/screen.js is the same for the browser.

use std::time::{Duration, Instant};

use winit::dpi::{PhysicalPosition, PhysicalSize};
use winit::error::ExternalError;
use winit::event_loop::ActiveEventLoop;
#[cfg(target_os = "linux")]
use winit::raw_window_handle::{HasDisplayHandle, HasWindowHandle, RawDisplayHandle, RawWindowHandle};
use winit::window::{CursorGrabMode, CursorIcon, CustomCursor, Fullscreen, Window};

use crate::exec::Inbox;
use crate::input;

const POINTER: u32 = 90;
const VISIBLE: u32 = 91;
const PICTURE: u32 = 92;
const SIZE: u32 = 93;
const FULL: u32 = 94;
const POSITION: u32 = 95;
const OPEN: u32 = 96;
const REPORT: u32 = 97;
const RATE: u32 = 98;
pub const SYNC: u32 = 99;
const WINDOW: u32 = 29;

pub struct Screen {
    /// The pointer mode that the app asked for.
    mode: u32,
    visible: bool,
    blurred: bool,
    /// The words of the last window record, after the app asked for one.
    reported: Option<Vec<u32>>,
    /// The limit of the frames in a second, and the time of the next frame under it.
    rate: i32,
    alternate: Option<Duration>,
    next: Option<Instant>,
}

impl Default for Screen {
    fn default() -> Self {
        Self { mode: 0, visible: true, blurred: false, reported: None, rate: 0, alternate: None, next: None }
    }
}

// wgpu offers FIFO but no swap interval of two. Pace submissions using the current monitor.
fn alternate_period(window: &Window) -> Duration {
    let mhz = window.current_monitor().and_then(|m| m.refresh_rate_millihertz()).filter(|&hz| hz > 0).unwrap_or(60000);
    Duration::from_secs_f64(2000.0 / f64::from(mhz))
}

impl Screen {
    pub fn run(&mut self, code: u32, args: &[u32], window: &Window, event_loop: &ActiveEventLoop, inbox: &Inbox) {
        match (code, args) {
            (POINTER, &[mode, ..]) => {
                self.mode = mode;
                self.grab(window, inbox);
            }
            (VISIBLE, &[visible, ..]) => {
                self.visible = visible != 0;
                self.show(window, if self.mode == 2 { 2 } else { 0 });
            }
            (PICTURE, &[width, height, x, y, ref pixels @ ..]) => {
                if width == 0 || height == 0 {
                    window.set_cursor(CursorIcon::Default);
                    return;
                }
                let rgba: Vec<u8> = pixels.iter().flat_map(|word| word.to_le_bytes()).collect();
                let side = |value: u32| value.min(u16::MAX.into()) as u16;
                match CustomCursor::from_rgba(rgba, side(width), side(height), side(x.min(width - 1)), side(y.min(height - 1))) {
                    Ok(source) => window.set_cursor(event_loop.create_custom_cursor(source)),
                    Err(error) => eprintln!("threeblood-host: cursor picture: {error}"),
                }
            }
            (SIZE, &[width, height, ..]) => {
                let _ = window.request_inner_size(PhysicalSize::new(width.max(1), height.max(1)));
            }
            (FULL, &[on, ..]) => window.set_fullscreen((on != 0).then_some(Fullscreen::Borderless(None))),
            (POSITION, &[x, y, ..]) => window.set_outer_position(PhysicalPosition::new(x as i32, y as i32)),
            (OPEN, &[length, ref bytes @ ..]) => {
                let bytes: Vec<u8> = bytes.iter().flat_map(|word| word.to_le_bytes()).take(length as usize).collect();
                open(&String::from_utf8_lossy(&bytes));
            }
            (REPORT, _) => {
                self.reported = Some(Vec::new());
                self.changed(window, inbox);
            }
            (SYNC, &[count, ..]) => {
                if self.alternate.is_some() != (count == 2) {
                    self.alternate = (count == 2).then(|| alternate_period(window));
                    self.next = None;
                }
            }
            (RATE, &[rate, ..]) => {
                self.rate = rate as i32;
                self.next = None;
            }
            _ => eprintln!("threeblood-host: invalid window command {code}"),
        }
    }

    /// A window without the focus frees the pointer, and takes it again with the focus.
    pub fn focus(&mut self, focused: bool, window: &Window, inbox: &Inbox) {
        self.blurred = !focused;
        if self.mode != 0 {
            self.grab(window, inbox);
        }
    }

    /// Sends record 29 when the window or its monitor changed, after the app asked for it.
    pub fn changed(&mut self, window: &Window, inbox: &Inbox) {
        if self.alternate.is_some() {
            self.alternate = Some(alternate_period(window));
        }
        let Some(reported) = &mut self.reported else { return };
        let words = report(window);
        if *reported != words {
            inbox.push(WINDOW, &words);
            *reported = words;
        }
    }

    /// The time to wait for, when targetFrameRate does not allow a frame now.
    pub fn wait(&mut self, now: Instant) -> Option<Instant> {
        let period = if self.rate > 0 {
            Duration::from_secs_f64(1.0 / f64::from(self.rate)).max(self.alternate.unwrap_or_default())
        } else {
            self.alternate?
        };
        let next = self.next.unwrap_or(now);
        if now < next {
            return Some(next);
        }
        self.next = Some((next + period).max(now));
        None
    }

    fn show(&self, window: &Window, mode: u32) {
        window.set_cursor_visible(self.visible && mode != 2);
    }

    /// Takes or frees the pointer as the app asked, and tells the app the mode that the window has now.
    pub fn grab(&mut self, window: &Window, inbox: &Inbox) {
        let mut mode = if self.blurred { 0 } else { self.mode };
        let grabbed = match mode {
            // X11 has no lock: the pointer goes to the middle and stays in the window, and the movement is raw.
            2 => window.set_cursor_grab(CursorGrabMode::Locked).or_else(|_| {
                let size = window.inner_size();
                let _ = window.set_cursor_position(PhysicalPosition::new(size.width / 2, size.height / 2));
                confine(window, true)
            }),
            1 => confine(window, true),
            _ => confine(window, false),
        };
        if let Err(error) = grabbed {
            eprintln!("threeblood-host: pointer grab: {error}");
            mode = 0;
        }
        self.show(window, mode);
        input::pointer_mode(mode);
        inbox.push(26, &[mode]);
    }
}

/// x, y, width, height, full screen, scale x 1000, then the monitor: width, height, refresh rate in mHz, mode count and
/// each mode.
fn report(window: &Window) -> Vec<u32> {
    let position = window.outer_position().unwrap_or_default();
    let size = window.inner_size();
    let monitor = window.current_monitor();
    let mut words = vec![
        position.x as u32,
        position.y as u32,
        size.width,
        size.height,
        window.fullscreen().is_some() as u32,
        (window.scale_factor() * 1000.0).round() as u32,
    ];
    let screen = monitor.as_ref().map(|monitor| monitor.size()).unwrap_or_default();
    let refresh = monitor.as_ref().and_then(|monitor| monitor.refresh_rate_millihertz()).unwrap_or(0);
    let mut modes: Vec<[u32; 3]> = monitor
        .iter()
        .flat_map(|monitor| monitor.video_modes())
        .map(|mode| [mode.size().width, mode.size().height, mode.refresh_rate_millihertz()])
        .collect();
    // One mode can come once for each color depth.
    modes.sort_unstable();
    modes.dedup();
    words.extend([screen.width, screen.height, refresh, modes.len() as u32]);
    words.extend(modes.into_iter().flatten());
    input::text(&mut words, &monitor.as_ref().and_then(|monitor| monitor.name()).unwrap_or_default());
    words
}

/// Keeps the pointer in the window, or frees it. On X11, winit grabs its own window, and the server then sends each raw
/// movement twice to this client: for the grab, and for the selection on the root. A grab of the root that is confined to
/// the window gives each movement once.
fn confine(window: &Window, on: bool) -> Result<(), ExternalError> {
    #[cfg(target_os = "linux")]
    if let (Ok(display), Ok(handle)) = (window.display_handle(), window.window_handle())
        && let (RawDisplayHandle::Xlib(display), RawWindowHandle::Xlib(handle)) = (display.as_raw(), handle.as_raw())
        && let Some(display) = display.display
    {
        let x = x11_dl::xlib::Xlib::open().map_err(|_| ExternalError::Ignored)?;
        let display = display.as_ptr().cast();
        // SAFETY: the display and the window are live ones of winit, on the thread of its event loop.
        let status = unsafe {
            let status = if on {
                let events = x11_dl::xlib::ButtonPressMask | x11_dl::xlib::ButtonReleaseMask | x11_dl::xlib::PointerMotionMask;
                (x.XGrabPointer)(display, (x.XDefaultRootWindow)(display), 1, events as u32, x11_dl::xlib::GrabModeAsync,
                    x11_dl::xlib::GrabModeAsync, handle.window, 0, x11_dl::xlib::CurrentTime)
            } else {
                (x.XUngrabPointer)(display, x11_dl::xlib::CurrentTime);
                x11_dl::xlib::GrabSuccess
            };
            (x.XFlush)(display);
            status
        };
        return if status == x11_dl::xlib::GrabSuccess { Ok(()) } else { Err(ExternalError::Ignored) };
    }
    window.set_cursor_grab(if on { CursorGrabMode::Confined } else { CursorGrabMode::None })
}

/// A system opener also runs local files, so only these addresses reach it.
fn open(address: &str) {
    let lower = address.to_ascii_lowercase();
    if !["http://", "https://", "mailto:"].iter().any(|scheme| lower.starts_with(scheme)) {
        eprintln!("threeblood-host: openURL takes http, https and mailto, not {address}");
        return;
    }
    match std::process::Command::new("xdg-open").arg(address).spawn() {
        // The wait takes the finished process away, on its own thread.
        Ok(mut child) => drop(std::thread::spawn(move || child.wait())),
        Err(error) => eprintln!("threeblood-host: openURL: {error}"),
    }
}
