#!/usr/bin/env python3
import importlib.util
import tempfile
import unittest
import random
import zipfile
from pathlib import Path

spec=importlib.util.spec_from_file_location("apk_delta",Path(__file__).with_name("apk-delta.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class DeltaTests(unittest.TestCase):
    def test_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            old,new,patch=[root/name for name in ("old.apk","new.apk","delta.gz")]
            payload=random.Random(123).randbytes(2*1024*1024)
            for path,changed in ((old,b"old"),(new,b"new version")):
                with zipfile.ZipFile(path,"w") as z:
                    z.writestr("assets/unchanged",payload)
                    z.writestr("assets/changed",changed)
                    z.writestr("assets/compressed",payload,compress_type=zipfile.ZIP_DEFLATED)
            delta,total=m.generate(old,new,patch)
            self.assertLess(delta,total//10)
            self.assertEqual(m.apply(old.read_bytes(),patch),new.read_bytes())
            with self.assertRaises((AssertionError,ValueError)):
                m.apply(b"wrong base",patch)
            data=patch.read_bytes()
            patch.write_bytes(data[:len(data)//2])
            with self.assertRaises((EOFError,AssertionError,ValueError,OSError)):
                m.apply(old.read_bytes(),patch)

if __name__=="__main__":
    unittest.main()
