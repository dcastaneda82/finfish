"""
Generates a custom FinFish .ico file
Run once: python make_icon.py
Requires: pip install pillow
"""

import struct
import zlib
import os

def make_finfish_icon():
    """Generate a FinFish icon as a .ico file using raw PNG data"""
    
    # We'll create icon at multiple sizes: 256, 48, 32, 16
    sizes = [256, 48, 32, 16]
    png_images = []
    
    for size in sizes:
        png_data = create_png(size)
        png_images.append(png_data)
    
    # Write .ico file
    ico_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "finfish.ico")
    write_ico(ico_path, sizes, png_images)
    print(f"[FinFish] Icon created: {ico_path}")
    return ico_path


def create_png(size):
    """Create a PNG image of given size as bytes"""
    # Draw a simple fish icon in FinFish colors
    # Background: #070B14 (dark navy)
    # Fish: #00E5FF (cyan accent) with gold (#FFB800) details
    
    pixels = []
    cx, cy = size // 2, size // 2
    r = size // 2 - 2
    
    for y in range(size):
        row = []
        for x in range(size):
            dx = x - cx
            dy = y - cy
            
            # Background color (dark navy)
            bg = (7, 11, 20, 255)
            
            # Outer circle (border glow)
            dist = (dx*dx + dy*dy) ** 0.5
            
            if dist > r:
                row.append(bg)
                continue
            
            # Determine pixel color based on fish shape
            color = draw_fish(x, y, size, dist, r, dx, dy)
            row.append(color)
        
        pixels.append(row)
    
    return encode_png(pixels, size)


def draw_fish(x, y, size, dist, r, dx, dy):
    """Draw a stylized fish shape"""
    bg   = (7,   11,  20,  255)   # dark bg
    cyan = (0,   229, 255, 255)   # accent
    gold = (255, 184, 0,   255)   # gold
    dim  = (0,   168, 189, 255)   # dim cyan
    dark = (13,  21,  37,  255)   # surface
    
    s = size
    cx, cy = s // 2, s // 2
    
    # Normalize to 0-1
    nx = x / s
    ny = y / s
    
    # ── Outer ring ────────────────────────────────────────
    if dist > r - 1 and dist <= r:
        return cyan
    
    if dist > r - max(2, s//32):
        return dim
    
    # ── Fish body (oval, offset left) ────────────────────
    body_cx = cx - s * 0.05
    body_cy = cy
    body_rx = s * 0.28
    body_ry = s * 0.20
    
    in_body = ((x - body_cx)**2 / body_rx**2 + (y - body_cy)**2 / body_ry**2) <= 1.0
    
    # ── Tail (triangle on the right) ──────────────────────
    tail_x = cx + s * 0.22
    in_tail = (
        x >= tail_x and
        x <= cx + s * 0.40 and
        abs(y - cy) <= (x - tail_x) * 0.9
    )
    
    # ── Fin (top) ──────────────────────────────────────────
    fin_cx = cx - s * 0.05
    in_fin = (
        y >= cy - s * 0.30 and
        y <= cy - s * 0.18 and
        abs(x - fin_cx) <= s * 0.12
    )
    
    # ── Eye ───────────────────────────────────────────────
    eye_x = cx - s * 0.18
    eye_y = cy - s * 0.03
    eye_r = max(2, s * 0.04)
    in_eye = ((x - eye_x)**2 + (y - eye_y)**2) <= eye_r**2
    
    # ── Eye pupil ─────────────────────────────────────────
    pupil_r = max(1, s * 0.02)
    in_pupil = ((x - eye_x)**2 + (y - eye_y)**2) <= pupil_r**2
    
    # ── Render ────────────────────────────────────────────
    if in_pupil:
        return (7, 11, 20, 255)
    if in_eye:
        return gold
    if in_fin:
        return dim
    if in_body:
        # Subtle gradient — lighter toward top-left
        brightness = max(0, 1.0 - ((x - (cx - s*0.15))**2 + (y - (cy - s*0.08))**2) / (s*0.18)**2)
        b = int(min(255, 229 + brightness * 26))
        return (0, b, 255, 255)
    if in_tail:
        return dim
    
    # Inside circle but not fish — dark bg
    if dist <= r - max(2, s//32):
        return dark
    
    return bg


def encode_png(pixels, size):
    """Encode pixel array as PNG bytes"""
    def pack_chunk(name, data):
        c = zlib.crc32(name + data) & 0xffffffff
        return struct.pack('>I', len(data)) + name + data + struct.pack('>I', c)
    
    # PNG signature
    sig = b'\x89PNG\r\n\x1a\n'
    
    # IHDR
    ihdr_data = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    # Use color type 6 (RGBA)
    ihdr_data = struct.pack('>II', size, size) + bytes([8, 6, 0, 0, 0])
    ihdr = pack_chunk(b'IHDR', ihdr_data)
    
    # IDAT — raw pixel data
    raw = b''
    for row in pixels:
        raw += b'\x00'  # filter type none
        for px in row:
            raw += bytes(px)
    
    compressed = zlib.compress(raw, 9)
    idat = pack_chunk(b'IDAT', compressed)
    
    # IEND
    iend = pack_chunk(b'IEND', b'')
    
    return sig + ihdr + idat + iend


def write_ico(path, sizes, png_images):
    """Write ICO file with multiple PNG images"""
    num = len(sizes)
    
    # ICO header
    header = struct.pack('<HHH', 0, 1, num)  # reserved, type=1, count
    
    # Calculate offsets
    dir_size = 16 * num
    header_size = 6
    offset = header_size + dir_size
    
    entries = b''
    for i, (size, png) in enumerate(zip(sizes, png_images)):
        w = size if size < 256 else 0
        h = size if size < 256 else 0
        entries += struct.pack('<BBBBHHII',
            w, h,       # width, height (0 = 256)
            0,          # color count
            0,          # reserved
            1,          # color planes
            32,         # bits per pixel
            len(png),   # size of image data
            offset      # offset of image data
        )
        offset += len(png)
    
    with open(path, 'wb') as f:
        f.write(header + entries)
        for png in png_images:
            f.write(png)


if __name__ == "__main__":
    try:
        path = make_finfish_icon()
        print(f"Success! Icon saved to: {path}")
    except Exception as e:
        print(f"Icon generation failed: {e}")
        print("FinFish will use a default system icon instead.")
