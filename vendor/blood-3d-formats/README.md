# blood-3d-formats (pinned copy)

Copied from [needle-tools/blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) at commit
`743b8de1b84009b2f185819ad72fe412a41a4245` (MIT, see [LICENSE](LICENSE)) for PRD-029,
and the `draco` package of the same commit (Apache 2.0, see [draco/LICENSE](draco/LICENSE)) for PRD-030.

Copied: the `ktx2`, `zstd` and `deflate` packages, without their `cabi/` subpackages, without
`ktx2/write.blood`, `ktx2/write_tests.blood`, `zstd/encode.blood` and `zstd/zstd_tests.blood` (the writers
need `std.tasks.Tasks`, which a `caps: []` package has no right to, and the tests are not used here).
No entry of the upstream `NOTICE.md` names these packages: they are written from the KTX 2.0
specification, the Khronos Data Format Specification 1.4 and RFC 8878/1950/1951, so no part of it applies.

Copied: `draco/draco.blood`, `draco/package.blood` and `draco/LICENSE`, without the encoder
(`draco/encode.blood`), its `cabi/` subpackage and its tests (`draco/draco_tests.blood`). The upstream
`NOTICE.md` names Draco: Copyright The Draco Authors, the decoder rewritten in Blood and changed by
Needle Tools GmbH, Apache License 2.0.

Changes to copied files (nothing else was edited):

- `ktx2/package.blood`: `caps: []` added, `test_caps` removed, and `caps: []` added to both deps.
- `zstd/package.blood`: `caps: []` added and `test_caps` removed.
- `draco/package.blood`: unchanged (already `caps: []`).
- `draco/draco.blood`: three patches on top of the copied file:
  1. [needle-tools/blood-3d-formats#4](https://github.com/needle-tools/blood-3d-formats/pull/4): skips the
     metadata block of a file whose header flag says it has one (adds `pass` and `pass_metadata`).
  2. [needle-tools/blood-3d-formats#3](https://github.com/needle-tools/blood-3d-formats/pull/3), its
     `draco/draco.blood` part: refuses damaged files that would trap in `unlean`, loop on a merged vertex
     or a gap fill, or walk the same faces for many vertices (`MOST_TURNS`, `MOST_FIELDS`, the hole check
     in `surface`, the corner count in `points_of`, `sum > 0` in `unlean`).
  3. ours (PRD-030): keeps the normalized byte of an attribute in
     `DecodedAttribute.normalized` instead of dropping it, so the caller can scale it.
- `deflate/deflate.blood`: the `deflate/deflate.blood` part of
  [needle-tools/blood-3d-formats#3](https://github.com/needle-tools/blood-3d-formats/pull/3): the fixed
  Huffman tables are built once, not again for every block (`fixed`).
