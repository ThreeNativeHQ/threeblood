# blood-3d-formats (pinned copy)

Copied from [needle-tools/blood-3d-formats](https://github.com/needle-tools/blood-3d-formats) at commit
`743b8de1b84009b2f185819ad72fe412a41a4245` (MIT, see [LICENSE](LICENSE)) for PRD-029.

Copied: the `ktx2`, `zstd` and `deflate` packages, without their `cabi/` subpackages, without
`ktx2/write.blood`, `ktx2/write_tests.blood`, `zstd/encode.blood` and `zstd/zstd_tests.blood` (the writers
need `std.tasks.Tasks`, which a `caps: []` package has no right to, and the tests are not used here).
No entry of the upstream `NOTICE.md` names these packages: they are written from the KTX 2.0
specification, the Khronos Data Format Specification 1.4 and RFC 8878/1950/1951, so no part of it applies.

Changes to copied files (nothing else was edited):

- `ktx2/package.blood`: `caps: []` added, `test_caps` removed, and `caps: []` added to both deps.
- `zstd/package.blood`: `caps: []` added and `test_caps` removed.
