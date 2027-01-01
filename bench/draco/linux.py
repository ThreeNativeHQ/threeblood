# Times the four Draco meshes of IridescentDishWithOlives.glb through decodeDracoFile with the old and the new path, seven alternating pairs.
import ctypes as c, json, os, sys, time
old_path, new_path, folder = sys.argv[1:4]
specs = json.load(open(os.path.join(folder, 'specs.json')))
codes = {'position': 0, 'normal': 1, 'color': 2, 'uv': 3}
files = [open(os.path.join(folder, f'{i}.drc'), 'rb').read() for i in range(4)]
def load(path):
    lib = c.CDLL(path)
    lib.decode.restype = c.c_uint32
    lib.decode.argtypes = [c.c_void_p, c.c_uint64, c.c_void_p, c.c_uint64]
    bufs = [c.create_string_buffer(data, len(data)) for data in files]
    words = []
    for spec in specs:
        flat = [v for a in spec for v in (codes[a['name']], a['id'], a['componentType'])]
        words.append((c.c_uint32 * len(flat))(*flat))
    values = [lib.decode(buf, len(data), words[i], len(words[i])) for i, (buf, data) in enumerate(zip(bufs, files))]
    assert all(v > 0 for v in values), 'decode failed'
    return lib, bufs, words, values
old, old_bufs, old_words, old_values = load(old_path)
new, new_bufs, new_words, new_values = load(new_path)
assert old_values == new_values, f'the two paths returned different geometry: {old_values} vs {new_values}'
def round(lib, bufs, words, values):
    t = time.perf_counter()
    for i, (buf, data) in enumerate(zip(bufs, files)):
        assert lib.decode(buf, len(data), words[i], len(words[i])) == values[i], 'decode failed'
    return (time.perf_counter() - t) * 1000
pairs = []
for p in range(7):
    if p % 2 == 0:
        a = round(old, old_bufs, old_words, old_values); b = round(new, new_bufs, new_words, new_values)
    else:
        b = round(new, new_bufs, new_words, new_values); a = round(old, old_bufs, old_words, old_values)
    pairs.append((a, b))
olds = sorted(a for a, _ in pairs); news = sorted(b for _, b in pairs)
print(f'linux     old {olds[0]:7.1f} ms   new {news[0]:7.1f} ms   {news[0] / olds[0] * 100:3.0f}%   median {olds[3]:7.1f} / {news[3]:7.1f} ms   load {os.getloadavg()[0]:.1f}')
