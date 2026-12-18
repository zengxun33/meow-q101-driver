"""Check the patch against a user-provided v3.1.0 image. No writing or HID."""
from pathlib import Path
import hashlib
import json
import re
import sys
import zlib

def check(image, size, digest, crc):
    if (len(image) != size or int.from_bytes(image[24:28], 'little') != size or
            hashlib.sha256(image).hexdigest() != digest or
            int.from_bytes(image[-4:], 'little') != crc or
            zlib.crc32(image[:-4]) ^ 0xffffffff != crc):
        raise ValueError("Unexpected image, length, SHA-256 or CRC")

base = Path(sys.argv[1]).read_bytes()
check(base, 129732, '5757c625adf427a4932a9fb9e8e7be0e5a4a88311e4484278d771c5c1b29cf0a', 0xf2979115)
tool = Path(__file__).with_name('Meow-Q101-RGB-v0.4.4.html').read_text('utf-8')
changes = json.loads(re.search(r'^const delta = (.+);$', tool, re.M)[1])
image = bytearray(131060)
image[:len(base)] = base
end = 0
for offset, data in changes:
    payload = bytes.fromhex(data)
    if offset < end or offset + len(payload) > len(image):
        raise ValueError("Overlapping or out-of-range patch")
    end = offset + len(payload)
    image[offset:end] = payload
check(image, 131060, '084ba157ca62008f8ca95dd54e42af3af11835f4215a7d4130fb402920572a78', 0x7a1501eb)
print('PASS Meow RGB 0.4.4  CRC 7A1501EB')
