#!/usr/bin/env python3
# ============================================================================
# tools/prop_glb/reduz.py — reduz um GLB de MILHÕES de triângulos (malha única do Tripo) a um objeto de cenário do jogo:
#   1. junta os vértices repetidos e corta a malha em GRUPOS por região (spec);
#   2. simplifica cada grupo até o alvo de triângulos (erro quadrático);
#   3. abre UVs novos (xatlas) e ASSA a cor do modelo cheio na folha nova (o ponto mais perto da superfície original);
#   4. escreve o GLB enxuto (posição, normal, UV, índices, uma imagem JPEG) + um .json com as caixas — o formato de art/PropGLB.js.
#
#   pip install numpy scipy pillow fast-simplification xatlas
#   python3 tools/prop_glb/reduz.py <entrada.glb> <saída.glb> tools/prop_glb/spec/bomba.json
#
# spec: { "height": m, "atlas": px, "groups": { nome: { "tris": n, "keep": [caixas], "drop": [caixas] } } } — caixa = [x0, y0, z0, x1, y1, z1]
# no espaço do modelo; "abs": true na caixa por |x| e |z| = { "abs": [ax0, y0, az0, ax1, y1, az1] }. Grupo sem keep = a malha toda.
# ============================================================================
import io, json, struct, sys
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
import fast_simplification, xatlas


def read(path):
    d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20 + n]); b = d[28 + n:]
    def acc(i, w):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; t = {5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']]
        return np.frombuffer(b, t, a['count'] * w, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, w)
    pr = j['meshes'][0]['primitives'][0]; A = pr['attributes']; mat = j['materials'][pr['material']]['pbrMetallicRoughness']
    v = j['bufferViews'][j['images'][j['textures'][mat['baseColorTexture']['index']]['source']]['bufferView']]
    o = v.get('byteOffset', 0)
    img = np.asarray(Image.open(io.BytesIO(b[o:o + v['byteLength']])).convert('RGB'))
    return acc(A['POSITION'], 3).astype(np.float64), acc(A['NORMAL'], 3), acc(A['TEXCOORD_0'], 2), acc(pr['indices'], 1).reshape(-1, 3).astype(np.int64), img


def inside(C, box):
    if isinstance(box, dict): C = np.c_[abs(C[:, 0]), C[:, 1], abs(C[:, 2])]; box = box['abs']
    return ((C >= box[:3]) & (C <= box[3:])).all(1)


def normals(V, F, ang=38):
    """normais por canto: a média das faces vizinhas que viram menos que `ang` (quina viva fica viva)"""
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; n = np.cross(b - a, c - a); area = np.linalg.norm(n, axis=1, keepdims=True); u = n / np.maximum(area, 1e-12)
    by = [[] for _ in range(len(V))]
    for t, f in enumerate(F):
        for k in f: by[k].append(t)
    out = np.zeros((len(F), 3, 3)); lim = np.cos(np.radians(ang))
    for t, f in enumerate(F):
        for k in range(3):
            nb = by[f[k]]; s = sum(n[q] for q in nb if u[q] @ u[t] > lim); out[t, k] = s / max(np.linalg.norm(s), 1e-12)
    return out


def main():
    src, dst, spec = sys.argv[1], sys.argv[2], json.load(open(sys.argv[3]))
    P, PN, U, I, img = read(src); h, w = img.shape[:2]
    col = img[np.clip((U[:, 1] % 1 * h).astype(int), 0, h - 1), np.clip((U[:, 0] % 1 * w).astype(int), 0, w - 1)]
    tree = cKDTree(P)
    q = np.round(P * 20000).astype(np.int64) + 2 ** 19; _, first, inv = np.unique(q[:, 0] << 40 | q[:, 1] << 20 | q[:, 2], return_index=True, return_inverse=True)
    V, F = P[first], inv.reshape(-1)[I]; F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])]; C = V[F].mean(1)
    groups, atlas = [], xatlas.Atlas()
    for name, g in spec['groups'].items():
        m = np.ones(len(F), bool)
        if g.get('keep'): m = np.any([inside(C, b) for b in g['keep']], 0)
        for b in g.get('drop', []): m &= ~inside(C, b)
        used, f = np.unique(F[m], return_inverse=True); f = f.reshape(-1, 3); v = V[used]
        while len(f) > g['tris'] * 1.02:                      # (em etapas: o alvo direto de milhões para poucos mil entorta as quinas)
            alvo = max(g['tris'], len(f) // 8); v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=int(alvo), agg=3); v = v.astype(np.float64)
            if alvo == g['tris']: break
        N = normals(v, f); groups.append((name, v, f, N)); atlas.add_mesh(v.astype(np.float32), f.astype(np.uint32)); print(name, len(f), 'triângulos')
    S = spec.get('atlas', 1024); po = xatlas.PackOptions(); po.resolution = S; po.padding = 3; po.bilinear = True; po.bruteForce = True
    atlas.generate(xatlas.ChartOptions(), po); W, H = atlas.width, atlas.height; print('folha', W, H)
    tex = np.zeros((H, W, 3)); mask = np.zeros((H, W), bool); k = spec['height'] / (V[:, 1].max() - V[:, 1].min()); y0 = V[:, 1].min(); out = []
    for gi, (name, v, f, N) in enumerate(groups):
        vm, fi, uv = atlas[gi]
        seen, vm2, uv2, nn, fi2 = {}, [], [], [], np.zeros_like(fi)      # (quina viva: o mesmo vértice, uma cópia por normal)
        for t in range(len(fi)):
            for c in range(3):
                i = fi[t, c]; n = N[t, list(f[t]).index(vm[i])]; key = (int(i), *np.round(n * 6).astype(int).tolist())
                if key not in seen: seen[key] = len(vm2); vm2.append(vm[i]); uv2.append(uv[i]); nn.append(n)
                fi2[t, c] = seen[key]
        vm, uv, nn, fi = np.array(vm2), np.array(uv2), np.array(nn), fi2
        pts, px, face = [], [], []
        for t in fi:                                          # (rasteriza cada triângulo na folha: ponto 3D de cada texel, 2×2 amostras)
            a = uv[t] * [W, H]; lo = np.maximum(np.floor(a.min(0)).astype(int) - 1, 0); hi = np.minimum(np.ceil(a.max(0)).astype(int) + 1, [W, H])
            X, Y = np.meshgrid(np.arange(lo[0], hi[0]), np.arange(lo[1], hi[1])); d = (a[1, 1] - a[2, 1]) * (a[0, 0] - a[2, 0]) + (a[2, 0] - a[1, 0]) * (a[0, 1] - a[2, 1])
            if abs(d) < 1e-9: continue
            b0 = ((a[1, 1] - a[2, 1]) * (X + .5 - a[2, 0]) + (a[2, 0] - a[1, 0]) * (Y + .5 - a[2, 1])) / d; b1 = ((a[2, 1] - a[0, 1]) * (X + .5 - a[2, 0]) + (a[0, 0] - a[2, 0]) * (Y + .5 - a[2, 1])) / d
            B = np.stack([b0, b1, 1 - b0 - b1], -1); ok = (B > -0.02).all(-1); p = B[ok] @ v[vm[t]]; pts.append(p); px.append(np.c_[Y[ok], X[ok]])
            fn = np.cross(v[vm[t[1]]] - v[vm[t[0]]], v[vm[t[2]]] - v[vm[t[0]]]); face.append(np.repeat([fn / max(np.linalg.norm(fn), 1e-12)], ok.sum(), 0))
        # a cor: a média dos pontos mais próximos do original virados para o mesmo lado
        pts, px, face = np.concatenate(pts), np.concatenate(px), np.concatenate(face); dist, near = tree.query(pts, k=16, workers=-1)
        score = -dist - np.where(np.einsum('ijk,ik->ij', PN[near], face) > 0.4, 0, 1.0); best = np.take_along_axis(near, np.argsort(-score, 1)[:, :4], 1)
        tex[px[:, 0], px[:, 1]] = col[best].mean(1); mask[px[:, 0], px[:, 1]] = True
        out.append((name, (v[vm] - [0, y0, 0]) * k, nn, uv, fi))
    for _ in range(6):                                        # margem: espalha a cor das ilhas para fora (sem linha escura no mip)
        s = np.zeros_like(tex); c = np.zeros((H, W)); t = tex * mask[..., None]
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)): s += np.roll(t, (dy, dx), (0, 1)); c += np.roll(mask, (dy, dx), (0, 1))
        n = ~mask & (c > 0); tex[n] = s[n] / c[n][:, None]; mask |= n
    tex[~mask] = tex[mask].mean(0); buf = io.BytesIO(); Image.fromarray(tex.clip(0, 255).astype(np.uint8)).save(buf, 'JPEG', quality=spec.get('quality', 84))
    J = {'asset': {'version': '2.0', 'generator': 'dirty-money reduz.py'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(out)))}], 'nodes': [], 'meshes': [], 'accessors': [], 'bufferViews': [], 'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}}}], 'textures': [{'source': 0}], 'images': []}
    B = bytearray()
    def view(b):
        while len(B) % 4: B.append(0)
        J['bufferViews'].append({'buffer': 0, 'byteOffset': len(B), 'byteLength': len(b)}); B.extend(b); return len(J['bufferViews']) - 1
    def acc(a, t, c):
        r = {'bufferView': view(a.tobytes()), 'componentType': c, 'count': a.size if t == 'SCALAR' else len(a), 'type': t}
        if t == 'VEC3': r['min'], r['max'] = a.min(0).tolist(), a.max(0).tolist()
        J['accessors'].append(r); return len(J['accessors']) - 1
    info = {'source': src.split('/')[-1], 'atlas': [W, H], 'height': spec['height'], 'groups': {}}
    for name, v, n, uv, f in out:
        J['nodes'].append({'mesh': len(J['meshes']), 'name': name})
        at = {'POSITION': acc(v.astype('<f4'), 'VEC3', 5126), 'NORMAL': acc(n.astype('<f4'), 'VEC3', 5126), 'TEXCOORD_0': acc(uv.astype('<f4'), 'VEC2', 5126)}
        J['meshes'].append({'name': name, 'primitives': [{'attributes': at, 'indices': acc(f.astype('<u2').reshape(-1), 'SCALAR', 5123), 'material': 0}]})
        info['groups'][name] = {'tris': len(f), 'verts': len(v), 'min': v.min(0).round(3).tolist(), 'max': v.max(0).round(3).tolist()}
    J['images'].append({'mimeType': 'image/jpeg', 'bufferView': view(buf.getvalue())})
    while len(B) % 4: B.append(0)
    J['buffers'] = [{'byteLength': len(B)}]; js = json.dumps(J, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    open(dst, 'wb').write(struct.pack('<III', 0x46546c67, 2, 28 + len(js) + len(B)) + struct.pack('<II', len(js), 0x4e4f534a) + js + struct.pack('<II', len(B), 0x004e4942) + bytes(B))
    json.dump(info, open(dst.replace('.glb', '.json'), 'w'), indent=1); print(json.dumps(info))


main()
