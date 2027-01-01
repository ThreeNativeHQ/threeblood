# Times the five KTX2 images of coffeemat.glb with the old and the new decode, seven alternating pairs.
import ctypes as c, os, sys, time
old_path, new_path, folder = sys.argv[1:4]
files = [open(os.path.join(folder, f'{i}.ktx2'), 'rb').read() for i in range(5)]
def load(path):
    lib = c.CDLL(path)
    lib.decode.restype = c.c_uint32
    lib.decode.argtypes = [c.c_void_p, c.c_uint64]
    lib.setFeatures.argtypes = [c.c_uint32]
    lib.setFeatures(0)
    bufs = [c.create_string_buffer(data, len(data)) for data in files]
    for buf, data in zip(bufs, files):
        assert lib.decode(buf, len(data)) == 1023, 'RGBA decode failed'
    return lib, bufs
old, old_bufs = load(old_path)
new, new_bufs = load(new_path)
def round(lib, bufs):
    t = time.perf_counter()
    for buf, data in zip(bufs, files):
        assert lib.decode(buf, len(data)) == 1023
    return (time.perf_counter() - t) * 1000
pairs = []
for p in range(7):
    if p % 2 == 0:
        a = round(old, old_bufs); b = round(new, new_bufs)
    else:
        b = round(new, new_bufs); a = round(old, old_bufs)
    pairs.append((a, b))
olds = sorted(a for a, _ in pairs); news = sorted(b for _, b in pairs)
print(f'linux     old {olds[0]:7.1f} ms   new {news[0]:7.1f} ms   {news[0] / olds[0] * 100:3.0f}%   median {olds[3]:7.1f} / {news[3]:7.1f} ms   load {os.getloadavg()[0]:.1f}')
