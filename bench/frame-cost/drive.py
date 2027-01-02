import ctypes as c
import sys
from pathlib import Path

lib = c.CDLL(sys.argv[1])
control = open(sys.argv[3], "w")
ack = open(sys.argv[4])

def counters(command):
    print(command, file=control, flush=True)
    assert ack.readline().lstrip("\0").strip() == "ack"

data = Path("examples/stress/assets/mannequin.glb").read_bytes() if sys.argv[2] == "rigs" else b"i" if sys.argv[2] == "instances" else b""
lib.setup.restype = c.c_uint64
app = c.c_uint64(lib.setup(data, c.c_uint64(len(data))))
assert app.value
words = (c.c_uint32 * 16)()
total = 0
for i in range(600):
    if i == 100:
        counters("enable")
    n = lib.frame(app, c.c_double(i / 60), words, c.c_uint64(len(words)))
    assert n == 16 and words[12] > 0
    if i >= 100:
        total += words[9] + words[12] + words[15]
counters("disable")
print(sys.argv[2], total, "command words")
