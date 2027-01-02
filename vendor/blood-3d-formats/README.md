# blood-3d-formats (pinned copy)

Copied from [needle-tools/blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) at version 0.3.1, commit
`dc498c144ca6fd1dd58cad5f55a08ca2bd45f356` (MIT, see [LICENSE](LICENSE)) for PRD-029,
and the `draco` package of the same commit (Apache 2.0, see [draco/LICENSE](draco/LICENSE)) for PRD-030.

Copied: the `ktx2`, `zstd` and `deflate` packages, without their `cabi/` subpackages, without
their `parallel` files, `ktx2/write.blood`, `zstd/encode.blood` and their tests (the writers and the parallel
files need `std.tasks.Tasks`, which a `caps: []` package has no right to, and the tests are not used here).
No entry of the upstream `NOTICE.md` names these packages: they are written from the KTX 2.0
specification, the Khronos Data Format Specification 1.4 and RFC 8878/1950/1951, so no part of it applies.

Copied: `draco/draco.blood`, `draco/package.blood` and `draco/LICENSE`, without the encoder
(`draco/encode.blood`), its `cabi/` and `parallel/` subpackages and its tests. The upstream
`NOTICE.md` names Draco: Copyright The Draco Authors, the decoder rewritten in Blood and changed by
Needle Tools GmbH, Apache License 2.0.

Changes to copied files (nothing else was edited):

- `ktx2/package.blood`: `caps: []` added, `test_caps` removed, and `caps: []` added to both deps.
- `zstd/package.blood`: `caps: []` added and `test_caps` removed.
- `draco/draco.blood`, three changes of ours:
  1. `DecodedAttribute.normalized` keeps the normalized byte of an attribute, so the caller can scale it (PRD-030).
  2. `read_metadata` refuses a metadata value without bytes, as Google's decoder in r188 does.
  3. `put_varint` is copied from `draco/encode.blood`, because `with_metadata` needs it.

Copied for PRD-045, from commit `c198455` of version 0.3.1: the decoders of the `avif` and `exr` packages.

Copied: `avif/` without its encoder, its `cabi/` subpackages and its tests, with its `PATENTS.md` (AOM Patent License 1.0,
which goes with every program that holds the decoder). The upstream `NOTICE.md` names the AV1 specification of AOM.
`exr/` is `exr.blood`, `file.blood` and `dwa.blood`, cut down to what unpacks a chunk. `exr/LICENSE` has the OpenEXR
license text of the upstream `NOTICE.md`. Its `deflate` dependency is the copy above, which has the same bytes.

Changes to the avif and exr files:

- `avif/package.blood`: `caps: []`. The `needs { std.tasks.Tasks }` clauses are gone, and `share.blood`, `Boxes.pictures`
  and `File.images` do their parts one after the other. The decode workers of the native host are the threads.
- `exr/`: ThreeBlood reads the header, the channels and the texels itself, as r188 does, in `src/loaders/exr.blood`.
  So the file reader, the writer and the texel code are gone. Added: `Unpacker`, which unpacks one chunk, and
  `expansion`, the most bytes that a packed byte can give.
- `exr/dwa.blood` and the B44 logarithm in `exr/file.blood` use the arithmetic of EXRLoader of r188 (f64, stored as f32,
  with its light curve), so that the half floats are the same as in r188.

The earlier patches for metadata, damaged files and the fixed Huffman tables are gone: version 0.3.1 has its own.

Upstream asks for Blood 0.0.30. The copies also build and pass our tests with the pinned Blood 0.0.23. The `hdr` and
`gltf-compress` packages were changed for 0.0.30, so check them before you copy them.
