//! Keyboard, pointer and wheel events for the next frame input. PRD-017 fills this module.
//! `inbox.push(kind, words)` adds one record. This module owns kinds 16 to 31, see src/gpu/stream.blood.

pub fn window_event(_event: &winit::event::WindowEvent, _inbox: &crate::exec::Inbox) {}
