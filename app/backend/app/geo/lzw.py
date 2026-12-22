"""Pure-Python TIFF LZW decoder, used only when the faster `imagecodecs` package is not installed.

TIFF LZW (compression 5) is MSB-first with 9- to 12-bit codes, ClearCode 256 and EOI 257, and the
"early change" used by libtiff (code width grows one code early). Speed is roughly 5–10 MB/s, which
is fine for scene subsets and for previews; install imagecodecs for large rasters.
"""
from __future__ import annotations

import numpy as np


def decode(data: bytes) -> bytes:
    out = bytearray()
    table = [bytes([i]) for i in range(256)] + [b"", b""]
    width = 9
    bitbuf = 0
    bits = 0
    prev = None
    pos = 0
    n = len(data)
    append = table.append
    while True:
        while bits < width:
            if pos >= n:
                return bytes(out)
            bitbuf = (bitbuf << 8) | data[pos]
            pos += 1
            bits += 8
        bits -= width
        code = (bitbuf >> bits) & ((1 << width) - 1)
        bitbuf &= (1 << bits) - 1
        if code == 257:                                   # EOI
            break
        if code == 256:                                   # ClearCode
            del table[258:]
            width = 9
            prev = None
            continue
        if prev is None:
            entry = table[code]
            out += entry
            prev = entry
            continue
        size = len(table)
        if code < size:
            entry = table[code]
            append(prev + entry[:1])
        elif code == size:
            entry = prev + prev[:1]
            append(entry)
        else:
            raise ValueError("Corrupt LZW data")
        out += entry
        prev = entry
        size = len(table)
        if size >= 4094:      # table full: encoder must send ClearCode next; keep width at 12
            width = 12
        elif size + 1 >= (1 << width):
            width += 1
    return bytes(out)


def decode_segment(data: bytes, shape: tuple, dtype, predictor: int, byteorder: str = "<") -> np.ndarray:
    """Decode one strip/tile to an array of `shape` = (rows, cols, samples)."""
    raw = decode(data)
    dt = np.dtype(dtype).newbyteorder(byteorder)
    rows, cols, samples = shape
    need = rows * cols * samples * dt.itemsize
    if predictor == 3:                                   # floating-point predictor: byte planes, then delta
        buf = np.frombuffer(raw[:need].ljust(need, b"\0"), dtype=np.uint8).reshape(rows, cols * samples * dt.itemsize)
        buf = np.cumsum(buf, axis=1, dtype=np.uint8)
        buf = np.ascontiguousarray(buf.reshape(rows, dt.itemsize, cols * samples).transpose(0, 2, 1))
        arr = buf.view(np.dtype(dtype).newbyteorder(">")).reshape(rows, cols, samples)
        return arr.astype(np.dtype(dtype))
    arr = np.frombuffer(raw[:need].ljust(need, b"\0"), dtype=dt).reshape(rows, cols, samples)
    if predictor == 2:                                   # horizontal differencing
        arr = np.cumsum(arr, axis=1, dtype=arr.dtype)
    return arr.astype(np.dtype(dtype), copy=False)
