"""Pure-Python Argon2id (RFC 9106) password hashing.

No native bcrypt/argon2 package is installable in this offline environment, so
this module implements the RFC 9106 reference algorithm on BLAKE2b and is
validated against the published Argon2id test vector.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
import struct

MASK = (1 << 64) - 1
VERSION = 0x13
TYPE_ID = 2
_ROUNDS = (
    (0, 4, 8, 12), (1, 5, 9, 13), (2, 6, 10, 14), (3, 7, 11, 15),
    (0, 5, 10, 15), (1, 6, 11, 12), (2, 7, 8, 13), (3, 4, 9, 14),
)
_ZERO_WORDS = [0] * 128


def le32(n: int) -> bytes:
    return struct.pack("<I", n & 0xFFFFFFFF)


def le64(n: int) -> bytes:
    return struct.pack("<Q", n & MASK)


def _hash(data: bytes, size: int) -> bytes:
    return hashlib.blake2b(data, digest_size=size).digest()


def h_prime(data: bytes, outlen: int) -> bytes:
    if outlen <= 64:
        return _hash(le32(outlen) + data, outlen)
    r = (outlen + 31) // 32 - 2
    v = [_hash(le32(outlen) + data, 64)]
    for _ in range(1, r):
        v.append(_hash(v[-1], 64))
    return b"".join(block[:32] for block in v) + _hash(v[-1], outlen - 32 * r)


def _gb(v: list[int], ai: int, bi: int, ci: int, di: int) -> None:
    a, b, c, d = v[ai], v[bi], v[ci], v[di]

    def fused(x: int, y: int) -> int:
        return (x + y + 2 * (x & 0xFFFFFFFF) * (y & 0xFFFFFFFF)) & MASK

    def rotr(x: int, n: int) -> int:
        return ((x >> n) | (x << (64 - n))) & MASK

    a = fused(a, b); d = rotr(d ^ a, 32)
    c = fused(c, d); b = rotr(b ^ c, 24)
    a = fused(a, b); d = rotr(d ^ a, 16)
    c = fused(c, d); b = rotr(b ^ c, 63)
    v[ai], v[bi], v[ci], v[di] = a, b, c, d


def _permute(words: list[int]) -> list[int]:
    v = list(words)
    for idx in _ROUNDS:
        _gb(v, *idx)
    return v


def fill_block(prev: list[int], ref: list[int]) -> list[int]:
    r = [a ^ b for a, b in zip(prev, ref)]
    q = [0] * 128
    for row in range(8):
        q[row * 16:(row + 1) * 16] = _permute(r[row * 16:(row + 1) * 16])
    z = [0] * 128
    for col in range(8):
        # Each column holds 8 registers x 2 words = 16 words; P operates on 16 words.
        segment: list[int] = []
        for row in range(8):
            segment.extend(q[row * 16 + col * 2:row * 16 + col * 2 + 2])
        out = _permute(segment)
        for row in range(8):
            z[row * 16 + col * 2:row * 16 + col * 2 + 2] = out[row * 2:row * 2 + 2]
    return [z[i] ^ r[i] for i in range(128)]


def _words_to_bytes(words: list[int]) -> bytes:
    return struct.pack("<128Q", *words)


def _addresses(q: int, seg: int, r: int, lane: int, sl: int,
               m_prime: int, t: int) -> list[tuple[int, int]]:
    z = le64(r) + le64(lane) + le64(sl) + le64(m_prime) + le64(t) + le64(TYPE_ID)
    nblocks = max(1, (seg + 127) // 128)
    out: list[tuple[int, int]] = []
    for k in range(1, nblocks + 1):
        block_input = z + le64(k) + bytes(968)
        inner = fill_block(_ZERO_WORDS, list(struct.unpack("<128Q", block_input)))
        block = fill_block(_ZERO_WORDS, inner)
        for w in block:
            out.append((w & 0xFFFFFFFF, (w >> 32) & 0xFFFFFFFF))
    return out[:seg]


def _reference(i: int, j: int, r: int, sl: int, p: int, q: int, seg: int,
               prev: list[int], addr: tuple[int, int] | None):
    abs_idx = sl * seg + j
    j1, j2 = addr if addr is not None else (prev[0] & 0xFFFFFFFF, (prev[0] >> 32) & 0xFFFFFFFF)
    ref_lane = i if (r == 0 and sl == 0) else j2 % p

    if r == 0:
        if ref_lane == i:
            candidates = list(range(0, abs_idx - 1))
        else:
            candidates = list(range(0, sl * seg))
            if j == 0 and candidates:
                candidates = candidates[:-1]
    else:
        start = (sl * seg - 3 * seg) % q
        candidates = [(start + k) % q for k in range(3 * seg)]
        if ref_lane == i:
            candidates += list(range(sl * seg, abs_idx - 1))
        elif j == 0 and candidates:
            candidates = candidates[:-1]
    # The block just consumed as X cannot also be the reference block.
    prev_idx = (abs_idx - 1) % q
    if ref_lane == i and prev_idx in candidates:
        candidates = [c for c in candidates if c != prev_idx]
    if not candidates:
        candidates = [0]
    x = (j1 * j1) >> 32
    y = (len(candidates) * x) >> 32
    z = max(0, min(len(candidates) - 1, len(candidates) - 1 - y))
    return ref_lane, candidates[z]


def _core(password: bytes, salt: bytes, *, m: int, t: int, p: int,
          tag_len: int, secret: bytes = b"", ad: bytes = b"") -> bytes:
    if p < 1 or t < 1 or tag_len < 4 or m < 8 * p:
        raise ValueError("invalid Argon2id parameters")
    m_prime = 4 * p * (m // (4 * p))
    q = m_prime // p
    seg = q // 4
    if seg < 2:
        raise ValueError("memory too small")

    h0 = _hash(
        le32(p) + le32(tag_len) + le32(m) + le32(t) + le32(VERSION) + le32(TYPE_ID)
        + le32(len(password)) + password
        + le32(len(salt)) + salt
        + le32(len(secret)) + secret
        + le32(len(ad)) + ad,
        64,
    )
    blocks: list[list[list[int] | None]] = [[None] * q for _ in range(p)]
    for lane in range(p):
        blocks[lane][0] = list(struct.unpack("<128Q", h_prime(h0 + le32(0) + le32(lane), 1024)))
        blocks[lane][1] = list(struct.unpack("<128Q", h_prime(h0 + le32(1) + le32(lane), 1024)))

    for r in range(t):
        for sl in range(4):
            for lane in range(p):
                addresses = _addresses(q, seg, r, lane, sl, m_prime, t) if (r == 0 and sl < 2) else None
                for j in range(seg):
                    abs_idx = sl * seg + j
                    if r == 0 and sl == 0 and abs_idx < 2:
                        continue
                    prev = blocks[lane][(abs_idx - 1) % q]
                    assert prev is not None
                    addr = addresses[j] if addresses else None
                    ref_lane, ref_idx = _reference(lane, j, r, sl, p, q, seg, prev, addr)
                    ref = blocks[ref_lane][ref_idx]
                    assert ref is not None
                    new = fill_block(prev, ref)
                    if r > 0:
                        old = blocks[lane][abs_idx]
                        assert old is not None
                        new = [a ^ b for a, b in zip(new, old)]
                    blocks[lane][abs_idx] = new

    final = [0] * 128
    for lane in range(p):
        last = blocks[lane][q - 1]
        assert last is not None
        final = [a ^ b for a, b in zip(final, last)]
    return h_prime(_words_to_bytes(final), tag_len)


def argon2id_raw(password: bytes, salt: bytes, *, m: int = 64, t: int = 2,
                 p: int = 1, tag_len: int = 32) -> bytes:
    return _core(password, salt, m=m, t=t, p=p, tag_len=tag_len)


_ENCODED = re.compile(
    r"^\$argon2id\$v=(\d+)\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$"
)


def _b64e(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii").rstrip("=")


def _b64d(text: str) -> bytes:
    return base64.b64decode(text + "=" * (-len(text) % 4))


def hash_password(password: str, *, m: int = 64, t: int = 2, p: int = 1,
                  tag_len: int = 32) -> str:
    salt = secrets.token_bytes(16)
    raw = argon2id_raw(password.encode("utf-8"), salt, m=m, t=t, p=p, tag_len=tag_len)
    return f"$argon2id$v=19$m={m},t={t},p={p}${_b64e(salt)}${_b64e(raw)}"


def verify_password(encoded: str, password: str) -> bool:
    match = _ENCODED.match(encoded)
    if not match or int(match.group(1)) != VERSION:
        return False
    try:
        m, t, p = int(match.group(2)), int(match.group(3)), int(match.group(4))
        salt, expected = _b64d(match.group(5)), _b64d(match.group(6))
        actual = argon2id_raw(password.encode("utf-8"), salt, m=m, t=t, p=p, tag_len=len(expected))
    except Exception:
        return False
    return hmac.compare_digest(actual, expected)


def rfc9106_selftest() -> bool:
    """RFC 9106 section 5.3 Argon2id vector (m=32, t=3, p=4, tag=32)."""
    expect = "0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659"
    actual = _core(
        b"\x01" * 32, b"\x02" * 16, m=32, t=3, p=4, tag_len=32,
        secret=b"\x03" * 8, ad=b"\x04" * 12,
    )
    return actual.hex() == expect


if __name__ == "__main__":
    assert rfc9106_selftest(), "RFC 9106 Argon2id self-test failed"
    demo = hash_password("self-test-password")
    assert verify_password(demo, "self-test-password")
    assert not verify_password(demo, "wrong-password")
    print("ARGON2ID_OK", demo[:52] + "...")
