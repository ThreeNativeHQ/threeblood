//! Gamepads for input record 28, with the standard layout of the Gamepad API in host/web/input.js. gilrs reads the
//! devices with the mappings of SDL.

use gilrs::ev::filter::axis_dpad_to_button;
use gilrs::{Axis, Button, Filter, GamepadId, Gilrs, GilrsBuilder, MappingSource};

use crate::exec::Inbox;

const GAMEPAD: u32 = 28;
/// The buttons of the standard layout, in its order.
const BUTTONS: [Button; 17] = [
    Button::South, Button::East, Button::West, Button::North, Button::LeftTrigger, Button::RightTrigger,
    Button::LeftTrigger2, Button::RightTrigger2, Button::Select, Button::Start, Button::LeftThumb, Button::RightThumb,
    Button::DPadUp, Button::DPadDown, Button::DPadLeft, Button::DPadRight, Button::Mode,
];
/// Each axis and its sign: the standard layout has +y down.
const AXES: [(Axis, f64); 4] = [(Axis::LeftStickX, 1.0), (Axis::LeftStickY, -1.0), (Axis::RightStickX, 1.0), (Axis::RightStickY, -1.0)];

pub struct Gamepads {
    gilrs: Gilrs,
    changed: Vec<GamepadId>,
}

impl Gamepads {
    pub fn new() -> Option<Self> {
        Self::open(GilrsBuilder::new())
    }

    fn open(builder: GilrsBuilder) -> Option<Self> {
        // The filters of gilrs would add a dead zone, which a browser does not have.
        match builder.with_default_filters(false).with_force_feedback(false).build() {
            Ok(gilrs) => {
                let changed = gilrs.gamepads().map(|(id, _)| id).collect();
                Some(Self { gilrs, changed })
            }
            Err(error) => {
                eprintln!("threeblood-host: no gamepads: {error}");
                None
            }
        }
    }

    /// Sends one record for each gamepad that changed since the last frame.
    pub fn poll(&mut self, inbox: &Inbox) {
        while let Some(event) = self.gilrs.next_event() {
            if !self.changed.contains(&event.id) {
                self.changed.push(event.id);
            }
            // Some pads report the direction pad as axes.
            if let Some(button) = Some(event).filter_ev(&axis_dpad_to_button, &mut self.gilrs) {
                self.gilrs.update(&button);
            }
        }
        for id in std::mem::take(&mut self.changed) {
            inbox.push(GAMEPAD, &self.record(id));
        }
    }

    /// index, connected, standard layout, axis count, button count, pressed bits, axes, button values, name.
    fn record(&self, id: GamepadId) -> Vec<u32> {
        let pad = self.gilrs.gamepad(id);
        let mut pressed = 0;
        let mut values = Vec::with_capacity(AXES.len() + BUTTONS.len());
        values.extend(AXES.map(|(axis, sign)| f64::from(pad.value(axis)) * sign));
        for (i, button) in BUTTONS.into_iter().enumerate() {
            let data = pad.button_data(button);
            pressed |= u32::from(data.is_some_and(|data| data.is_pressed())) << i;
            values.push(f64::from(data.map_or(0.0, |data| data.value())));
        }
        let mut words = vec![
            usize::from(id) as u32,
            u32::from(pad.is_connected()),
            u32::from(pad.mapping_source() != MappingSource::None),
            AXES.len() as u32,
            BUTTONS.len() as u32,
            pressed,
        ];
        for value in values {
            let bits = value.to_bits();
            words.extend([bits as u32, (bits >> 32) as u32]);
        }
        let name = pad.name().as_bytes();
        words.push(name.len() as u32);
        words.extend(name.chunks(4).map(|chunk| {
            let mut word = [0u8; 4];
            word[..chunk.len()].copy_from_slice(chunk);
            u32::from_le_bytes(word)
        }));
        words
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    /// The layout of an Xbox 360 pad for the made up USB ids of the virtual pad. With real ids, Steam on the same machine
    /// could turn the presses of the pad into clicks.
    const MAPPING: &str = "03000000091200000100000010010000,ThreeBlood test pad,a:b0,b:b1,x:b2,y:b3,back:b6,guide:b8,\
        start:b7,leftstick:b9,rightstick:b10,leftshoulder:b4,rightshoulder:b5,dpup:h0.1,dpright:h0.2,dpdown:h0.4,\
        dpleft:h0.8,leftx:a0,lefty:a1,rightx:a3,righty:a4,lefttrigger:a2,righttrigger:a5,platform:Linux,";

    /// A virtual pad of test/screen/gamepad.py, which needs write access to /dev/uinput.
    #[test]
    fn a_virtual_gamepad_gives_records() {
        let Some(script) = std::env::var_os("GAMEPAD_SCRIPT") else { return };
        let mut pads = Gamepads::open(GilrsBuilder::new().add_mappings(MAPPING)).expect("gilrs");
        let mut child = std::process::Command::new("python3").arg(script).spawn().unwrap();
        let inbox = Inbox::default();
        let name = b"ThreeBlood test pad";
        let real = |record: &[u32], at: usize| f64::from_bits(u64::from(record[at]) | u64::from(record[at + 1]) << 32);
        let mut seen: Vec<Vec<u32>> = Vec::new();
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(12) {
            pads.poll(&inbox);
            let mut out = vec![0u32; 4096];
            inbox.feed(&mut out);
            let mut at = 2;
            while out[0] != 0 && at < out[1] as usize {
                let (kind, length) = (out[at], out[at + 1] as usize);
                // Only the test pad: a real one can be on this machine.
                let record = &out[at + 2..at + length];
                let text = record[6 + 2 * 21..].first().map_or(0, |count| *count as usize);
                if kind == GAMEPAD && text == name.len() && record[record.len() - text.div_ceil(4)..].iter().flat_map(|w| w.to_le_bytes()).take(text).eq(name.iter().copied()) {
                    seen.push(record.to_vec());
                }
                at += length;
            }
            if seen.last().is_some_and(|record| record[1] == 0) {
                break;
            }
            std::thread::sleep(Duration::from_millis(16));
        }
        assert!(child.wait().unwrap().success(), "the virtual pad failed");
        let held = seen.iter().rev().find(|record| record[1] == 1).expect("a record of the pad");
        assert_eq!(&held[1..5], [1, 1, 4, 17], "connected, standard layout, 4 axes, 17 buttons");
        // South, West, the right trigger and the direction pad up.
        assert_eq!(held[5], 1 | 1 << 2 | 1 << 7 | 1 << 12, "pressed bits {:b}", held[5]);
        let axes: Vec<f64> = (0..4).map(|i| real(held, 6 + 2 * i)).collect();
        assert!((axes[0] - 1.0).abs() < 0.01 && (axes[1] + 1.0).abs() < 0.01, "stick to the right and up: {axes:?}");
        assert_eq!(real(held, 6 + 2 * (4 + 7)), 1.0, "the value of the right trigger");
        assert_eq!(seen.last().unwrap()[1], 0, "the pad leaves");
    }
}
