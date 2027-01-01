"""Read a macOS process's argument boundaries, which ps command= discards."""

import ctypes
import json
import os
import sys


def arguments(pid):
    # Darwin sys/sysctl.h. KERN_PROCARGS2 starts with argc, the executable
    # path and NUL padding. Read exactly argc strings and ignore the rest.
    ctl_kern, kern_procargs2 = 1, 49
    mib = (ctypes.c_int * 3)(ctl_kern, kern_procargs2, pid)
    buffer = ctypes.create_string_buffer(os.sysconf("SC_ARG_MAX"))
    size = ctypes.c_size_t(len(buffer))
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.sysctl(mib, len(mib), buffer, ctypes.byref(size), None, 0) != 0:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error))
    data = buffer.raw[:size.value]
    count = ctypes.c_int.from_buffer_copy(data).value
    if count < 1:
        raise ValueError("Missing process arguments")
    offset = data.index(b"\0", ctypes.sizeof(ctypes.c_int))
    while data[offset] == 0:
        offset += 1
    argv = []
    for _ in range(count):
        end = data.index(b"\0", offset)
        argv.append(data[offset:end].decode("utf-8"))
        offset = end + 1
    return argv[1:]


if __name__ == "__main__":
    print(json.dumps(arguments(int(sys.argv[1]))))
