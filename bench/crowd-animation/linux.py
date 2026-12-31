import ctypes as c, sys, time
lib = c.CDLL(sys.argv[1] if '/' in sys.argv[1] else './' + sys.argv[1])
glb = open(sys.argv[1] + '.assets/mannequin.glb', 'rb').read()
data = c.create_string_buffer(glb, len(glb))
lib.start.restype = c.c_uint64
lib.start.argtypes = [c.c_void_p, c.c_uint64, c.c_uint32, c.c_uint32, c.c_uint32]
lib.advance.argtypes = [c.c_uint64, c.c_double]
lib.pose.argtypes = [c.c_uint64]
for count, clip, files in ((120, 0, 1), (1000, 0, 1), (1000, 1000, 15), (5000, 1000, 15)):
    app = lib.start(data, len(glb), count, clip, files)
    assert app
    times = ([], [])
    for i in range(max(60, 60000 // count)):
        lib.set_enabled(i // 5 % 2)
        lib.advance(app, 1 / 60)
        t = time.perf_counter(); lib.pose(app); t = time.perf_counter() - t
        if i >= 10 and i % 5: times[i // 5 % 2].append(t * 1000)
    old, new = (sorted(t)[len(t) // 10] for t in times)
    print(f'linux   {count:5} characters {files * 7 if clip else 1:4} clips   tracks {old:7.3f} ms   packed {new:7.3f} ms   {new / old * 100:3.0f}%')
