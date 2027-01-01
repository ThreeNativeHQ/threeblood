import ctypes as c
import sys
from pathlib import Path

lib = c.CDLL(sys.argv[1])
scene = sys.argv[2]
control = open(sys.argv[3], "w")
ack = open(sys.argv[4])

def counters(command):
    print(command, file=control, flush=True)
    assert ack.readline().lstrip("\0").strip() == "ack"

lib.setup.restype = c.c_uint64
if scene == 'stress':
    mannequin, meshes = (Path(f'examples/stress/assets/{name}.glb').read_bytes()
                          for name in ('mannequin', 'meshes'))
    app = lib.setup(mannequin, c.c_uint64(len(mannequin)), meshes, c.c_uint64(len(meshes)))
else:
    code = 0 if scene == 'cubes' else int(scene)
    app = lib.setup(b'x'*code, c.c_uint64(code))
assert app
words = (c.c_uint32 * 16)()
for i in range(300):
    if i == 60:
        counters('enable')
    n = lib.frame(c.c_uint64(app), c.c_double(i/60), words, c.c_uint64(len(words)))
    assert n == 16 and words[12] > 0
counters('disable')
