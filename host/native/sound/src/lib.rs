//! The sound graph and the connections as a C library.

mod audio;
mod effect;
mod net;
mod stream;

use std::sync::{Arc, Mutex};

use audio::{Audio, Push};
use net::Net;

pub struct Sound {
    audio: Audio,
    queue: Arc<Mutex<Vec<u32>>>,
}

#[unsafe(no_mangle)]
pub extern "C" fn threeblood_sound_new() -> *mut Sound {
    let queue = Arc::new(Mutex::new(Vec::new()));
    let shared = queue.clone();
    let push: Push = Arc::new(move |kind, payload| {
        let mut words = shared.lock().unwrap();
        words.push(kind);
        words.push(payload.len() as u32 + 2);
        words.extend_from_slice(payload);
    });
    Box::into_raw(Box::new(Sound { audio: Audio::new(push), queue }))
}

/// # Safety
/// `sound` must be a live pointer from `threeblood_sound_new`.
/// `words` must point to `count` words when `count` is not zero.
/// `error` must point to `capacity` writable bytes when `capacity` is not zero.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_sound_run(
    sound: *mut Sound,
    code: u32,
    words: *const u32,
    count: u64,
    error: *mut u8,
    capacity: u64,
) -> u64 {
    let sound = unsafe { &mut *sound };
    let input = if count == 0 {
        &[]
    } else {
        unsafe { std::slice::from_raw_parts(words, count as usize) }
    };
    let Err(message) = sound.audio.run(code, input) else {
        return 0;
    };
    let bytes = message.as_bytes();
    let mut end = bytes.len().min(usize::try_from(capacity).unwrap_or(usize::MAX));
    while end > 0 && !message.is_char_boundary(end) {
        end -= 1;
    }
    if end > 0 && !error.is_null() {
        unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), error, end) };
    }
    bytes.len() as u64
}

/// Command 88 of src/audio/commands.blood, with the file that the host chose.
///
/// # Safety
/// `sound` must be a live pointer from `threeblood_sound_new`.
/// `path` must point to `count` bytes when `count` is not zero.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_sound_stream(sound: *mut Sound, id: u32, context: u32, path: *const u8, count: u64) {
    let sound = unsafe { &mut *sound };
    let bytes = if count == 0 { &[] } else { unsafe { std::slice::from_raw_parts(path, count as usize) } };
    sound.audio.stream(id, context, &String::from_utf8_lossy(bytes));
}

/// # Safety
/// `sound` must be a live pointer from `threeblood_sound_new`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_sound_sample(sound: *mut Sound) {
    let sound = unsafe { &mut *sound };
    sound.audio.sample();
}

/// # Safety
/// `sound` must be a live pointer from `threeblood_sound_new`.
/// `words` must point to `capacity` writable words when `capacity` is not zero.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_sound_take(
    sound: *mut Sound,
    words: *mut u32,
    capacity: u64,
) -> u64 {
    let sound = unsafe { &mut *sound };
    let capacity = usize::try_from(capacity).unwrap_or(usize::MAX);
    let mut queue = sound.queue.lock().unwrap();
    let mut take = 0;
    while take + 2 <= queue.len() {
        let size = queue[take + 1] as usize;
        if size < 2 || size > queue.len() - take || size > capacity - take {
            break;
        }
        take += size;
    }
    if take > 0 {
        unsafe { std::ptr::copy_nonoverlapping(queue.as_ptr(), words, take) };
        queue.drain(..take);
    }
    take as u64
}

/// # Safety
/// `sound` must be a pointer from `threeblood_sound_new` that is not freed yet, or null.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_sound_free(sound: *mut Sound) {
    if !sound.is_null() {
        drop(unsafe { Box::from_raw(sound) });
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn threeblood_net_new() -> *mut Net {
    Box::into_raw(Box::default())
}

/// The result is 0 for words that are not a call of src/gpu/net.blood.
///
/// # Safety
/// `net` must be a live pointer from `threeblood_net_new`, and `words` must point to `count` words.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_net_run(net: *mut Net, code: u32, words: *const u32, count: u64) -> u32 {
    let input = if count == 0 { &[] } else { unsafe { std::slice::from_raw_parts(words, count as usize) } };
    unsafe { &mut *net }.run(code, input).is_some() as u32
}

/// # Safety
/// `net` must be a live pointer from `threeblood_net_new`, and `words` must point to `capacity` writable words.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_net_take(net: *mut Net, words: *mut u32, capacity: u64) -> u64 {
    unsafe { (*net).take(std::slice::from_raw_parts_mut(words, capacity as usize)) as u64 }
}

/// # Safety
/// `net` must be a live pointer from `threeblood_net_new`, and `bytes` must point to `capacity` writable bytes.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_net_block(net: *mut Net, bytes: *mut u8, capacity: u64) {
    unsafe { (*net).block(std::slice::from_raw_parts_mut(bytes, capacity as usize)) }
}

/// # Safety
/// `net` must be a pointer from `threeblood_net_new` that is not freed yet.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_net_free(net: *mut Net) {
    drop(unsafe { Box::from_raw(net) });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn c_interface_runs_commands_and_reports_errors() {
        let sound = threeblood_sound_new();
        let context = [1u32];
        assert_eq!(
            unsafe { threeblood_sound_run(sound, 40, context.as_ptr(), 1, std::ptr::null_mut(), 0) },
            0
        );
        let mut error = [0u8; 64];
        let len = unsafe {
            threeblood_sound_run(sound, 99, std::ptr::null(), 0, error.as_mut_ptr(), error.len() as u64)
        };
        assert!(len > 0);
        assert_eq!(
            std::str::from_utf8(&error[..len as usize]).unwrap(),
            "Invalid audio command 99"
        );
        let mut words = [0u32; 16];
        assert_eq!(
            unsafe { threeblood_sound_take(sound, words.as_mut_ptr(), words.len() as u64) },
            0
        );
        unsafe { threeblood_sound_sample(sound) };
        unsafe { threeblood_sound_free(sound) };
    }
}

/// Android reaches its sound devices through Java. SDL gives the environment of this thread and the activity.
///
/// # Safety
/// `env` is a JNIEnv of this thread and `activity` a reference to the activity.
#[cfg(target_os = "android")]
#[unsafe(no_mangle)]
pub unsafe extern "C" fn threeblood_sound_android(env: *mut std::ffi::c_void, activity: *mut std::ffi::c_void) {
    use std::ffi::c_void;
    use std::mem::transmute;
    // Safety: the table of JNI has NewGlobalRef at 21 and GetJavaVM at 219.
    unsafe {
        let table = *(env as *const *const *const c_void);
        let keep: extern "C" fn(*mut c_void, *mut c_void) -> *mut c_void = transmute(*table.add(21));
        let machine: extern "C" fn(*mut c_void, *mut *mut c_void) -> i32 = transmute(*table.add(219));
        let mut vm = std::ptr::null_mut();
        machine(env, &mut vm);
        if translated() {
            vm = refusing_machine();
        }
        ndk_context::initialize_android_context(vm, keep(env, activity));
    }
}

/// ARM64 code that a translator runs, as on the emulator of a PC. There the first Java call of the Rust bindings aborts
/// the app: "Expected an exception after ExceptionCheck", in jni 0.22.5 under cpal 0.18.2.
#[cfg(target_os = "android")]
fn translated() -> bool {
    unsafe extern "C" {
        fn __system_property_get(name: *const std::ffi::c_char, value: *mut u8) -> i32;
    }
    // PROP_VALUE_MAX is 92.
    let mut value = [0u8; 92];
    unsafe { __system_property_get(c"ro.dalvik.vm.isa.arm64".as_ptr(), value.as_mut_ptr()) > 0 }
}

/// A Java machine that refuses each thread. cpal asks Java only for a value that tunes the buffer of a stream, and takes
/// its own default when Java refuses.
#[cfg(target_os = "android")]
fn refusing_machine() -> *mut std::ffi::c_void {
    use std::ffi::c_void;
    // JNI_ERR.
    extern "C" fn get_env(_: *mut c_void, _: *mut *mut c_void, _: i32) -> i32 {
        -1
    }
    // The invoke interface of JNI has GetEnv at 6. Nothing calls the other entries after GetEnv fails.
    let table: &'static mut [*const c_void; 8] = Box::leak(Box::new([std::ptr::null(); 8]));
    table[6] = get_env as *const c_void;
    Box::into_raw(Box::new(table.as_ptr())).cast()
}
