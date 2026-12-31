# Writes the rows of the Linux build for the steps that test/crowd-animation.mjs runs in Wasm.
import ctypes as c, sys
lib = c.CDLL(sys.argv[1])
glb = open(sys.argv[1] + '.assets/mannequin.glb', 'rb').read()
data = c.create_string_buffer(glb, len(glb))
lib.start.restype = c.c_uint64
lib.start.argtypes = [c.c_void_p, c.c_uint64, c.c_uint32, c.c_uint32, c.c_uint32]
lib.frame.argtypes = [c.c_uint64, c.c_double]
lib.rows.argtypes = [c.c_uint64, c.c_uint32, c.c_void_p, c.c_uint64]
out = (c.c_float * 780)()
for clip in range(int(sys.argv[2])):
    app = lib.start(data, len(glb), 5, clip, 1)
    assert app
    for step in range(40):
        lib.frame(app, 0.0317)
        for i in (0, 4):
            assert lib.rows(app, i, out, 780) == 780
            sys.stdout.buffer.write(bytes(out))
