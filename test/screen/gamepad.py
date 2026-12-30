# A virtual pad on /dev/uinput for a few seconds: two buttons, the right trigger, the direction pad and a stick. It has the
# controls of an Xbox 360 pad and made up USB ids.
import fcntl, os, struct, time

UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_ABSBIT = 0x40045564, 0x40045565, 0x40045567
UI_DEV_SETUP, UI_ABS_SETUP, UI_DEV_CREATE, UI_DEV_DESTROY = 0x405c5503, 0x401c5504, 0x5501, 0x5502
EV_SYN, EV_KEY, EV_ABS = 0, 1, 3

pad = os.open('/dev/uinput', os.O_WRONLY)
fcntl.ioctl(pad, UI_SET_EVBIT, EV_KEY)
fcntl.ioctl(pad, UI_SET_EVBIT, EV_ABS)
for key in (0x130, 0x131, 0x133, 0x134, 0x136, 0x137, 0x13a, 0x13b, 0x13c, 0x13d, 0x13e):
    fcntl.ioctl(pad, UI_SET_KEYBIT, key)
# Sticks, triggers and the direction pad, with their ranges.
for axis, low, high in ((0, -32768, 32767), (1, -32768, 32767), (2, 0, 255), (3, -32768, 32767), (4, -32768, 32767),
                        (5, 0, 255), (16, -1, 1), (17, -1, 1)):
    fcntl.ioctl(pad, UI_SET_ABSBIT, axis)
    fcntl.ioctl(pad, UI_ABS_SETUP, struct.pack('H2x6i', axis, 0, low, high, 0, 0, 0))
fcntl.ioctl(pad, UI_DEV_SETUP, struct.pack('4H80sI', 3, 0x1209, 0x0001, 0x110, b'ThreeBlood test pad', 0))
fcntl.ioctl(pad, UI_DEV_CREATE)

def send(kind, code, value):
    os.write(pad, struct.pack('llHHi', 0, 0, kind, code, value))

# udev gives the new device to the user first.
time.sleep(1.5)
for code, value in ((0x130, 1), (0x133, 1)):
    send(EV_KEY, code, value)
for code, value in ((0, 32767), (1, -32768), (5, 255), (17, -1)):
    send(EV_ABS, code, value)
send(EV_SYN, 0, 0)
time.sleep(2)
fcntl.ioctl(pad, UI_DEV_DESTROY)
os.close(pad)
