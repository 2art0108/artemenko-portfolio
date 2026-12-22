"""Rebuild the web version of the character GLB (textures only).

Usage: python3 tools/optimize-character.py SRC.glb OUT.glb IMG0.webp IMG1.webp IMG2.webp
Swaps the embedded PNGs for the given WebP files (EXT_texture_webp) and drops
the embedded animation clips (not played: CONFIG.character.animation.mode is
'pose'). Mesh, skin, skeleton and material values are copied byte for byte.
WebPs are made with e.g.: cwebp -resize 2048 2048 -q 95 -m 6 -sharp_yuv in.png -o out.webp
"""
import json, struct, sys

src, out, *imgs = sys.argv[1:]
b = open(src, 'rb').read()
n = struct.unpack('<I', b[12:16])[0]
g = json.loads(b[20:20 + n]); bin0 = 28 + n
assert len(imgs) == len(g['images'])
assert all('sparse' not in a for a in g['accessors'])
g.pop('animations', None)
new = {im['bufferView']: open(p, 'rb').read() for im, p in zip(g['images'], imgs)}

# accessors still in use (mesh + skin), renumbered
used = []
def use(i):
    if i not in used: used.append(i)
    return used.index(i)
for m in g['meshes']:
    for p in m['primitives']:
        assert not p.get('targets')
        p['attributes'] = {k: use(i) for k, i in p['attributes'].items()}
        if 'indices' in p: p['indices'] = use(p['indices'])
for s in g.get('skins', []):
    if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = use(s['inverseBindMatrices'])
g['accessors'] = [g['accessors'][i] for i in used]

views, data, seen = [], bytearray(), {}
def view(i):
    if i in seen: return seen[i]
    v = dict(g['bufferViews'][i]); o = bin0 + v.get('byteOffset', 0)
    d = new.get(i) or b[o:o + v['byteLength']]
    while len(data) % 4: data.append(0)
    v.update(byteOffset=len(data), byteLength=len(d)); data.extend(d)
    views.append(v); seen[i] = len(views) - 1
    return seen[i]
for a in g['accessors']: a['bufferView'] = view(a['bufferView'])
for im in g['images']: im['bufferView'] = view(im['bufferView']); im['mimeType'] = 'image/webp'
for t in g['textures']: t['extensions'] = {'EXT_texture_webp': {'source': t.pop('source')}}
for k in ('extensionsUsed', 'extensionsRequired'):
    g[k] = sorted(set(g.get(k, [])) | {'EXT_texture_webp'})
while len(data) % 4: data.append(0)
g['bufferViews'] = views; g['buffers'] = [{'byteLength': len(data)}]
j = json.dumps(g, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
open(out, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(data))
    + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(data), b'BIN\0') + data)
print(out, 28 + len(j) + len(data))
