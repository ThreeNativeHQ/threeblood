// Validates WGSL files as wgpu does before it creates a shader module.
use naga::valid::{Capabilities, ValidationFlags, Validator};

fn main() {
    let mut failed = false;
    for path in std::env::args().skip(1) {
        let code = std::fs::read_to_string(&path).unwrap();
        let result = naga::front::wgsl::parse_str(&code)
            .map_err(|error| error.emit_to_string(&code))
            .and_then(|module| {
                Validator::new(ValidationFlags::all(), Capabilities::default())
                    .validate(&module)
                    .map_err(|error| error.emit_to_string(&code))
            });
        if let Err(error) = result {
            println!("{path}: {error}");
            failed = true;
        }
    }
    std::process::exit(failed as i32);
}
