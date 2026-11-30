#!/usr/bin/env python3
"""Generate and validate a binary copy/literal delta of two *signed* APKs.
Format: gzip(NELDIF01, base SHA256, target SHA256, u64 target size,
records: 1/u32 length/u64 base offset or 2/u32 length/literal bytes, 0 end).
All integers are big-endian. Rebuild exact target bytes, never re-sign.
"""
import argparse
import gzip
import hashlib
import struct
import zipfile
from pathlib import Path

MAGIC = b"NELDIF01"
BLOCK = 65536
MAX = 512 * 1024 * 1024

def sha(data):
    return hashlib.sha256(data).digest()

def spans(path, data):
    """Split at ZIP payload boundaries; preserve every byte including signing block."""
    with zipfile.ZipFile(path) as archive:
        cursor = 0
        for item in sorted(archive.infolist(), key=lambda x: x.header_offset):
            pos = item.header_offset
            assert data[pos:pos+4] == b"PK\x03\x04"
            name, extra = struct.unpack_from("<HH", data, pos+26)
            start = pos+30+name+extra
            end = start+item.compress_size
            assert cursor <= start <= end <= len(data)
            if cursor < start:
                yield cursor, start
            if start < end:
                yield start, end
            cursor = end
        if cursor < len(data):
            yield cursor, len(data)

def blocks(path, data):
    for start, end in spans(path, data):
        for off in range(start, end, BLOCK):
            yield off, min(end, off+BLOCK)

def generate(old_path, new_path, dest):
    old, new = old_path.read_bytes(), new_path.read_bytes()
    assert 0 < len(old) <= MAX and 0 < len(new) <= MAX
    index = {}
    for a,b in blocks(old_path, old):
        index.setdefault(sha(old[a:b]), (a,b-a))
    with gzip.open(dest, "wb", compresslevel=6) as out:
        out.write(MAGIC+sha(old)+sha(new)+struct.pack(">Q",len(new)))
        pending = bytearray()
        copy = None
        def flush_literal():
            if pending:
                out.write(b"\x02"+struct.pack(">I",len(pending)))
                out.write(pending)
                pending.clear()
        def flush_copy():
            nonlocal copy
            if copy:
                off,n = copy
                out.write(b"\x01"+struct.pack(">IQ",n,off))
                copy = None
        for a,b in blocks(new_path,new):
            chunk = new[a:b]
            match = index.get(sha(chunk))
            if match and match[1] == len(chunk) and old[match[0]:match[0]+match[1]] == chunk:
                flush_literal()
                off,n = match
                if copy and copy[0]+copy[1] == off:
                    copy = (copy[0],copy[1]+n)
                else:
                    flush_copy()
                    copy = (off,n)
            else:
                flush_copy()
                pending.extend(chunk)
                if len(pending) >= 1024*1024:
                    flush_literal()
        flush_copy()
        flush_literal()
        out.write(b"\x00")
    # Verify an independently parsed reconstruction against every byte.
    assert apply(old, dest) == new
    return dest.stat().st_size, len(new)

def exact(stream,n):
    value=stream.read(n)
    if len(value)!=n:
        raise ValueError("truncated delta")
    return value

def apply(old,patch):
    with gzip.open(patch,"rb") as f:
        assert exact(f,8)==MAGIC
        assert exact(f,32)==sha(old)
        expected=exact(f,32)
        size=struct.unpack(">Q",exact(f,8))[0]
        assert 0<size<=MAX
        result=bytearray()
        while True:
            op=exact(f,1)
            if op==b"\x00":
                break
            n=struct.unpack(">I",exact(f,4))[0]
            assert 0<n<=size-len(result)
            if op==b"\x01":
                offset=struct.unpack(">Q",exact(f,8))[0]
                assert offset+n<=len(old)
                result.extend(old[offset:offset+n])
            elif op==b"\x02":
                result.extend(exact(f,n))
            else:
                raise ValueError("unknown delta record")
        assert not f.read(1) and len(result)==size and sha(result)==expected
        return result

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("old",type=Path)
    parser.add_argument("new",type=Path)
    parser.add_argument("patch",type=Path)
    args=parser.parse_args()
    patch,full=generate(args.old,args.new,args.patch)
    print(f"Verified delta: {patch} / {full} bytes ({100*patch/full:.2f}%)")
    if patch >= full * .85:
        args.patch.unlink()
        print("Delta not worthwhile; full APK remains available.")
