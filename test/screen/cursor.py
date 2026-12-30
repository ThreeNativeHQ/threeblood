# Prints the cursor picture of the X server: width height xhot yhot, then the number of opaque pixels and the first one.
import ctypes

class Image(ctypes.Structure):
    _fields_ = [('x', ctypes.c_short), ('y', ctypes.c_short), ('width', ctypes.c_ushort), ('height', ctypes.c_ushort),
                ('xhot', ctypes.c_ushort), ('yhot', ctypes.c_ushort), ('serial', ctypes.c_ulong),
                ('pixels', ctypes.POINTER(ctypes.c_ulong))]

x11, fixes = ctypes.CDLL('libX11.so.6'), ctypes.CDLL('libXfixes.so.3')
x11.XOpenDisplay.restype = ctypes.c_void_p
fixes.XFixesGetCursorImage.restype = ctypes.POINTER(Image)
fixes.XFixesGetCursorImage.argtypes = [ctypes.c_void_p]
image = fixes.XFixesGetCursorImage(x11.XOpenDisplay(None)).contents
pixels = [image.pixels[i] & 0xffffffff for i in range(image.width * image.height)]
opaque = [p for p in pixels if p >> 24]
print(image.width, image.height, image.xhot, image.yhot, len(opaque), '%08x' % opaque[0] if opaque else 0)
