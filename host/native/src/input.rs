//! Keyboard, pointer and wheel events for the next frame input. host/web/input.js sends the same
//! records from the DOM. This module owns kinds 16 to 31, see src/gpu/stream.blood.
//!   16 element box: 1, left, top, width, height, clientWidth, clientHeight
//!   17 pointerdown, 18 pointermove, 19 pointerup, 20 pointercancel:
//!      pointerId, pointerType (0 mouse, 1 pen, 2 touch), button, modifiers, clientX, clientY, pageX, pageY
//!   21 wheel: modifiers, deltaMode, deltaX, deltaY, deltaZ, clientX, clientY
//!   22 keydown, 23 keyup: modifiers, repeat, code, key
//!   24 contextmenu: modifiers, clientX, clientY
//!   25 movement of a locked or confined pointer: movementX, movementY, the raw motion of the device
//!   27 focus: 0 for a blur, 1 when the focus comes back. An app starts with the focus. Each held key and button gives
//!      its release before the blur.
//! winit has no WindowEvent for a context menu: a desktop window has no DOM context menu, so kind 24 is web only.

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;

use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::keyboard::{Key, KeyCode, NamedKey, PhysicalKey};

use crate::exec::Inbox;

#[derive(Clone, Copy)]
struct State {
    /// CSS pixels per physical pixel.
    scale: f64,
    width: f64,
    height: f64,
    cursor_x: f64,
    cursor_y: f64,
    modifiers: u32,
    /// 0 free, 1 confined, 2 locked, as the window has it now.
    mode: u32,
    focused: bool,
}

const INITIAL: State = State {
    scale: 1.0,
    width: 0.0,
    height: 0.0,
    cursor_x: 0.0,
    cursor_y: 0.0,
    modifiers: 0,
    focused: true,
    mode: 0,
};

/// What a blur releases.
#[derive(Default)]
struct Held {
    /// The key of each held code.
    keys: BTreeMap<String, String>,
    buttons: Vec<i32>,
    /// Buttons that a blur released. Their release is not a second one.
    taken: Vec<i32>,
}

thread_local! {
    static STATE: Cell<State> = const { Cell::new(INITIAL) };
    static HELD: RefCell<Held> = RefCell::default();
}

fn real(words: &mut Vec<u32>, value: f64) {
    let bits = value.to_bits();
    words.push(bits as u32);
    words.push((bits >> 32) as u32);
}

/// A byte length, then the bytes in words.
pub fn text(words: &mut Vec<u32>, value: &str) {
    let bytes = value.as_bytes();
    words.push(bytes.len() as u32);
    for chunk in bytes.chunks(4) {
        let mut word = [0u8; 4];
        word[..chunk.len()].copy_from_slice(chunk);
        words.push(u32::from_le_bytes(word));
    }
}

fn modifiers(ctrl: bool, shift: bool, alt: bool, meta: bool) -> u32 {
    (ctrl as u32) | ((shift as u32) << 1) | ((alt as u32) << 2) | ((meta as u32) << 3)
}

fn element_box(inbox: &Inbox, state: &State) {
    let mut payload = Vec::with_capacity(13);
    payload.push(1);
    real(&mut payload, 0.0);
    real(&mut payload, 0.0);
    real(&mut payload, state.width);
    real(&mut payload, state.height);
    real(&mut payload, state.width);
    real(&mut payload, state.height);
    inbox.push(16, &payload);
}

/// Initializes the input state from the window before the first frame, so the first pointer or
/// wheel event already has a scale and element box even if winit sends no resize event.
pub fn window_created(width: u32, height: u32, scale_factor: f64, inbox: &Inbox) {
    let scale = if scale_factor > 0.0 { scale_factor } else { 1.0 };
    let mut state = STATE.with(|cell| cell.get());
    state.scale = scale;
    state.width = width as f64 / scale;
    state.height = height as f64 / scale;
    STATE.with(|cell| cell.set(state));
    element_box(inbox, &state);
}

#[allow(clippy::too_many_arguments)]
fn pointer(
    inbox: &Inbox,
    kind: u32,
    id: u32,
    pointer_type: u32,
    button: i32,
    modifiers: u32,
    x: f64,
    y: f64,
) {
    let mut payload = Vec::with_capacity(12);
    payload.push(id);
    payload.push(pointer_type);
    payload.push(button as u32);
    payload.push(modifiers);
    real(&mut payload, x);
    real(&mut payload, y);
    real(&mut payload, x);
    real(&mut payload, y);
    inbox.push(kind, &payload);
}

fn button_number(button: MouseButton) -> i32 {
    match button {
        MouseButton::Left => 0,
        MouseButton::Middle => 1,
        MouseButton::Right => 2,
        MouseButton::Back => 3,
        MouseButton::Forward => 4,
        MouseButton::Other(value) => value as i32,
    }
}

// DOM KeyboardEvent.code for the common physical keys. winit's Debug name is the DOM code for
// most keys; the Super keys are Meta in the DOM.
fn code_name(code: KeyCode) -> String {
    match code {
        KeyCode::SuperLeft => "MetaLeft".into(),
        KeyCode::SuperRight => "MetaRight".into(),
        other => format!("{other:?}"),
    }
}

fn key_name(key: &Key) -> String {
    match key {
        Key::Named(named) => match named {
            NamedKey::Control => "Control".into(),
            NamedKey::Shift => "Shift".into(),
            NamedKey::Alt => "Alt".into(),
            NamedKey::Super => "Meta".into(),
            NamedKey::ArrowUp => "ArrowUp".into(),
            NamedKey::ArrowDown => "ArrowDown".into(),
            NamedKey::ArrowLeft => "ArrowLeft".into(),
            NamedKey::ArrowRight => "ArrowRight".into(),
            NamedKey::Space => " ".into(),
            NamedKey::Enter => "Enter".into(),
            NamedKey::Escape => "Escape".into(),
            NamedKey::Tab => "Tab".into(),
            NamedKey::Backspace => "Backspace".into(),
            NamedKey::Delete => "Delete".into(),
            NamedKey::Home => "Home".into(),
            NamedKey::End => "End".into(),
            NamedKey::PageUp => "PageUp".into(),
            NamedKey::PageDown => "PageDown".into(),
            NamedKey::Insert => "Insert".into(),
            other => format!("{other:?}"),
        },
        Key::Character(text) => text.to_string(),
        Key::Dead(_) | Key::Unidentified(_) => "Unidentified".into(),
    }
}

fn push_key(
    inbox: &Inbox,
    modifiers: u32,
    state: ElementState,
    repeat: bool,
    physical: &PhysicalKey,
    logical: &Key,
) {
    let code = match physical {
        PhysicalKey::Code(code) => code_name(*code),
        PhysicalKey::Unidentified(_) => String::new(),
    };
    let key = key_name(logical);
    let down = state == ElementState::Pressed;
    HELD.with_borrow_mut(|held| {
        let name = if code.is_empty() { key.clone() } else { code.clone() };
        if down { held.keys.insert(name, key.clone()); } else { held.keys.remove(&name); }
    });
    key_record(inbox, if down { 22 } else { 23 }, modifiers, repeat, &code, &key);
}

fn key_record(inbox: &Inbox, kind: u32, modifiers: u32, repeat: bool, code: &str, key: &str) {
    let mut payload = vec![modifiers, repeat as u32];
    text(&mut payload, code);
    text(&mut payload, key);
    inbox.push(kind, &payload);
}

/// A window without the focus gets no releases, so the blur gives them.
fn focus(focused: bool, state: &mut State, inbox: &Inbox) {
    if !focused {
        HELD.with_borrow_mut(|held| {
            for (code, key) in std::mem::take(&mut held.keys) {
                key_record(inbox, 23, 0, false, &code, &key);
            }
            for button in std::mem::take(&mut held.buttons) {
                pointer(inbox, 20, 1, 0, button, 0, state.cursor_x, state.cursor_y);
                held.taken.push(button);
            }
        });
        state.modifiers = 0;
    }
    if focused != state.focused {
        state.focused = focused;
        inbox.push(27, &[focused as u32]);
    }
}

pub fn pointer_mode(mode: u32) {
    STATE.with(|cell| cell.set(State { mode, ..cell.get() }));
}

/// Raw motion of the mouse. The app gets it only while the pointer is locked or confined.
pub fn motion(dx: f64, dy: f64, inbox: &Inbox) {
    let state = STATE.with(|cell| cell.get());
    if state.mode == 0 {
        return;
    }
    // As a browser, a locked pointer gives a pointermove with its old position.
    if state.mode == 2 {
        pointer(inbox, 18, 1, 0, -1, state.modifiers, state.cursor_x, state.cursor_y);
    }
    let mut payload = Vec::with_capacity(4);
    real(&mut payload, dx);
    real(&mut payload, dy);
    inbox.push(25, &payload);
}

pub fn window_event(event: &WindowEvent, inbox: &Inbox) {
    let mut state = STATE.with(|cell| cell.get());
    match event {
        WindowEvent::Resized(size) => {
            let width = size.width as f64 / state.scale;
            let height = size.height as f64 / state.scale;
            if width != state.width || height != state.height {
                state.width = width;
                state.height = height;
                STATE.with(|cell| cell.set(state));
                element_box(inbox, &state);
            }
        }
        WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
            if *scale_factor > 0.0 && *scale_factor != state.scale {
                // The physical size is unchanged; the CSS size is not.
                state.width = state.width * state.scale / *scale_factor;
                state.height = state.height * state.scale / *scale_factor;
                state.scale = *scale_factor;
                STATE.with(|cell| cell.set(state));
                element_box(inbox, &state);
            }
        }
        WindowEvent::ModifiersChanged(changed) => {
            let m = changed.state();
            state.modifiers = modifiers(m.control_key(), m.shift_key(), m.alt_key(), m.super_key());
            STATE.with(|cell| cell.set(state));
        }
        // A locked pointer keeps its position, as in the DOM. Its movement comes from motion().
        WindowEvent::CursorMoved { position, .. } if state.mode != 2 => {
            state.cursor_x = position.x / state.scale;
            state.cursor_y = position.y / state.scale;
            STATE.with(|cell| cell.set(state));
            pointer(inbox, 18, 1, 0, -1, state.modifiers, state.cursor_x, state.cursor_y);
        }
        WindowEvent::MouseInput { state: pressed, button, .. } => {
            let down = *pressed == ElementState::Pressed;
            let button = button_number(*button);
            let taken = HELD.with_borrow_mut(|held| {
                held.buttons.retain(|held| *held != button);
                let taken = held.taken.iter().position(|taken| *taken == button).map(|at| held.taken.remove(at));
                if down {
                    held.buttons.push(button);
                }
                taken.is_some() && !down
            });
            if !taken {
                pointer(inbox, if down { 17 } else { 19 }, 1, 0, button, state.modifiers, state.cursor_x, state.cursor_y);
            }
        }
        WindowEvent::Focused(focused) => {
            focus(*focused, &mut state, inbox);
            STATE.with(|cell| cell.set(state));
        }
        WindowEvent::MouseWheel { delta, .. } => {
            // Winit reports wheel motion in the opposite direction of DOM WheelEvent.deltaY.
            let (mode, dx, dy) = match delta {
                MouseScrollDelta::LineDelta(x, y) => (1, 0.0 - *x as f64, 0.0 - *y as f64),
                MouseScrollDelta::PixelDelta(position) => {
                    (0, 0.0 - position.x / state.scale, 0.0 - position.y / state.scale)
                }
            };
            let mut payload = Vec::with_capacity(12);
            payload.push(state.modifiers);
            payload.push(mode);
            real(&mut payload, dx);
            real(&mut payload, dy);
            real(&mut payload, 0.0);
            real(&mut payload, state.cursor_x);
            real(&mut payload, state.cursor_y);
            inbox.push(21, &payload);
        }
        WindowEvent::Touch(touch) => {
            use winit::event::TouchPhase;
            let kind = match touch.phase {
                TouchPhase::Started => 17,
                TouchPhase::Moved => 18,
                TouchPhase::Ended => 19,
                TouchPhase::Cancelled => 20,
            };
            let button = if matches!(touch.phase, TouchPhase::Moved) { -1 } else { 0 };
            let x = touch.location.x / state.scale;
            let y = touch.location.y / state.scale;
            pointer(inbox, kind, touch.id as u32, 2, button, state.modifiers, x, y);
        }
        // winit makes up presses and releases when the focus changes. The DOM has none, and focus() gives the releases.
        WindowEvent::KeyboardInput { event, is_synthetic: false, .. } => {
            push_key(
                inbox,
                state.modifiers,
                event.state,
                event.repeat,
                &event.physical_key,
                &event.logical_key,
            );
        }
        _ => {}
    }
}


#[cfg(test)]
mod tests {
    use super::*;
    use winit::dpi::PhysicalPosition;
    use winit::event::{DeviceId, Touch, TouchPhase};
    use winit::keyboard::NamedKey;

    const INPUT_MARK: u32 = 0x4e494254;

    fn take_frame(inbox: &Inbox) -> Vec<u32> {
        let mut out = vec![0u32; 8192];
        inbox.feed(&mut out);
        if out[0] != INPUT_MARK {
            return Vec::new();
        }
        let end = out[1] as usize;
        out[2..end].to_vec()
    }

    fn touch(phase: TouchPhase, id: u64, x: f64, y: f64) -> WindowEvent {
        WindowEvent::Touch(Touch {
            device_id: DeviceId::dummy(),
            phase,
            location: PhysicalPosition::new(x, y),
            force: None,
            id,
        })
    }

    fn key(code: KeyCode, named: NamedKey, state: ElementState, inbox: &Inbox) {
        push_key(
            inbox,
            0,
            state,
            false,
            &PhysicalKey::Code(code),
            &Key::Named(named),
        );
    }

    #[test]
    fn key_names_match_the_dom() {
        assert_eq!(code_name(KeyCode::SuperLeft), "MetaLeft");
        assert_eq!(code_name(KeyCode::KeyW), "KeyW");
        assert_eq!(code_name(KeyCode::ArrowUp), "ArrowUp");
        assert_eq!(key_name(&Key::Named(NamedKey::Control)), "Control");
        assert_eq!(key_name(&Key::Named(NamedKey::ArrowUp)), "ArrowUp");
    }

    #[test]
    fn scripted_frames() {
        let inbox = Inbox::default();
        let mut frames: Vec<Vec<u32>> = Vec::new();
        // Frame 0: element size of a 2x HiDPI window initialized before any event.
        window_created(1600, 1200, 2.0, &inbox);
        frames.push(take_frame(&inbox));
        // Frame 1: mouse drag in physical pixels of the 2x window.
        window_event(
            &WindowEvent::CursorMoved { device_id: DeviceId::dummy(), position: PhysicalPosition::new(800.0, 600.0) },
            &inbox,
        );
        window_event(
            &WindowEvent::MouseInput { device_id: DeviceId::dummy(), state: ElementState::Pressed, button: MouseButton::Left },
            &inbox,
        );
        window_event(
            &WindowEvent::CursorMoved { device_id: DeviceId::dummy(), position: PhysicalPosition::new(920.0, 680.0) },
            &inbox,
        );
        window_event(
            &WindowEvent::MouseInput { device_id: DeviceId::dummy(), state: ElementState::Released, button: MouseButton::Left },
            &inbox,
        );
        frames.push(take_frame(&inbox));
        // Frame 2: wheel at CSS 500,250; pixel deltas are physical and scale to CSS pixels.
        window_event(
            &WindowEvent::CursorMoved { device_id: DeviceId::dummy(), position: PhysicalPosition::new(1000.0, 500.0) },
            &inbox,
        );
        window_event(
            &WindowEvent::MouseWheel {
                device_id: DeviceId::dummy(),
                delta: MouseScrollDelta::LineDelta(0.0, 3.0),
                phase: TouchPhase::Moved,
            },
            &inbox,
        );
        window_event(
            &WindowEvent::MouseWheel {
                device_id: DeviceId::dummy(),
                delta: MouseScrollDelta::PixelDelta(PhysicalPosition::new(0.0, 3840.0)),
                phase: TouchPhase::Moved,
            },
            &inbox,
        );
        frames.push(take_frame(&inbox));
        // Frame 3: arrow key down and up.
        key(KeyCode::ArrowUp, NamedKey::ArrowUp, ElementState::Pressed, &inbox);
        key(KeyCode::ArrowUp, NamedKey::ArrowUp, ElementState::Released, &inbox);
        frames.push(take_frame(&inbox));
        for _ in 0..6 {
            frames.push(take_frame(&inbox));
        }
        // Two-finger touch in physical pixels of the 2x window: start, move both, end both.
        window_event(&touch(TouchPhase::Started, 11, 600.0, 600.0), &inbox);
        window_event(&touch(TouchPhase::Started, 12, 840.0, 600.0), &inbox);
        window_event(&touch(TouchPhase::Moved, 12, 1000.0, 640.0), &inbox);
        window_event(&touch(TouchPhase::Moved, 11, 560.0, 560.0), &inbox);
        window_event(&touch(TouchPhase::Ended, 12, 1000.0, 640.0), &inbox);
        window_event(&touch(TouchPhase::Ended, 11, 560.0, 560.0), &inbox);
        frames.push(take_frame(&inbox));
        for _ in 0..8 {
            frames.push(take_frame(&inbox));
        }
        assert_eq!(frames.len(), 19);
        for frame in frames {
            let words: Vec<String> = frame.iter().map(|word| word.to_string()).collect();
            println!("NATIVE_FRAME {}", words.join(" "));
        }
    }
}
