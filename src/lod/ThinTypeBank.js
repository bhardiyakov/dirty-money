// ============================================================================
// ThinTypeBank — UMA malha com THIN INSTANCES para várias ESPÉCIES (tipos) de uma coisa que, de longe, tem a mesma geometria a menos
// de uma caixa: o impostor (dois quads cruzados — lod/ImpostorBank.js) e o manto de copas (uma bolha — lod/MantoBank.js). Cada tipo
// entra com a sua CAIXA (escala e deslocamento da peça unitária, aplicados na matriz de cada instância) e o seu VALOR por instância
// (a casa do atlas, a cor da copa: o atributo `attr`). Todas as instâncias de todos os tipos saem num desenho só.
//
// Quem tem instâncias (um "dono": a entrada do LOD de uma célula) avisa com set(dono, tipo, matrizes, quantas); remove(dono) tira.
// O lote é remontado no máximo a cada `flushMs` (flush, todo quadro) e só se algo mudou. Cada tipo tem uma FAIXA FIXA no buffer, com
// folga (≥ 1,25 × o que usa; o resto fica com matrizes zeradas — peças de tamanho zero): um flush remonta e envia só as faixas dos
// tipos que mudaram. Um tipo que passa da faixa refaz a divisão toda (raro: a folga cresce junto).
//
// A subclasse cria `this.mesh` (a peça unitária, com o material) e chama _addType; `attr` = { kind, size } do atributo por instância.
//   bank.has(tipo) · bank.set(dono, tipo, matrizes, n) · bank.remove(dono) · bank.flush(agoraMs) · bank.dispose()
// ============================================================================
class ThinTypeBank {
    static FLOATS_PER_MATRIX = 16;

    constructor(scene, { flushMs = 200, attr }) {
        this.scene = scene;
        this.flushMs = flushMs;
        this.attr = attr;                   // { kind, size }: o atributo por instância (o valor é o do tipo)
        this.mesh = null;
        this.types = new Map();             // tipo → { index, box, value, total, start, cap, fill, dirty, mesh }
        this.order = [];                    // os tipos na ordem das faixas do buffer
        this.owners = new Map();            // dono → { key, data, count }
        this.dirty = false;
        this.lastFlush = 0;
        this.data = null; this.values = null; this.capacity = 0;
        this.stats = { types: 0, instances: 0, flushes: 0 };
    }

    has(typeKey) { return this.types.has(typeKey); }

    // box: a peça unitária vira a do tipo — escala (sx, sy, sz) e depois o deslocamento (tx, ty, tz), no espaço da planta.
    _addType(typeKey, box, value) {
        const type = { index: this.order.length, box, value, total: 0, start: 0, cap: 0, fill: 0, dirty: false, mesh: this.mesh };
        this.types.set(typeKey, type);
        this.order.push(type);
        this.stats.types++;
        return type;
    }

    set(owner, typeKey, matrices, count) {
        if (count <= 0 || !this.types.has(typeKey)) { this.remove(owner); return; }
        let rec = this.owners.get(owner);
        if (!rec) this.owners.set(owner, rec = { key: typeKey, data: null, count: 0 });
        else if (rec.key !== typeKey) { this._mark(rec.key); rec.key = typeKey; }
        this._mark(typeKey);
        rec.data = matrices;
        rec.count = count;
        this.dirty = true;
    }

    remove(owner) {
        const rec = this.owners.get(owner);
        if (!rec) return;
        this._mark(rec.key);
        this.owners.delete(owner);
        this.dirty = true;
    }

    _mark(typeKey) { const t = this.types.get(typeKey); if (t) t.dirty = true; }

    flush(nowMs) {
        if (!this.dirty || nowMs - this.lastFlush < this.flushMs) return false;
        this.dirty = false;
        this.lastFlush = nowMs;
        const O = this.order;
        const count = () => {
            for (const t of O) if (t.dirty) t.total = 0;
            for (const r of this.owners.values()) { const t = this.types.get(r.key); if (t.dirty) t.total += r.count; }
        };
        count();
        if (O.some((t) => t.dirty && t.total > t.cap)) { for (const t of O) t.dirty = true; count(); this._layout(); }
        for (const t of O) if (t.dirty) t.fill = t.start;
        for (const r of this.owners.values()) { const t = this.types.get(r.key); if (t.dirty) this._append(t, r); }
        const F = ThinTypeBank.FLOATS_PER_MATRIX, m = this.mesh;
        let instances = 0;
        for (const t of O) {
            instances += t.total;
            if (!t.dirty || !t.cap) continue;
            t.dirty = false;
            const a = t.start * F, b = (t.start + t.cap) * F;
            this.data.fill(0, (t.start + t.total) * F, b);
            m.thinInstancePartialBufferUpdate('matrix', this.data.subarray(a, b), a);
        }
        m.isVisible = instances > 0;
        this.stats.instances = instances;
        this.stats.flushes++;
        return true;
    }

    dispose() {
        if (this.mesh) { this.mesh.dispose(); this.mesh = null; }
        this.types.clear(); this.order.length = 0;
        this.owners.clear();
    }

    // A divisão do buffer em faixas (uma por tipo, na ordem), com folga; o buffer cresce se precisar. O valor por instância é fixo na
    // faixa: escrito aqui, uma vez.
    _layout() {
        let at = 0;
        for (const t of this.order) { t.start = at; t.cap = t.total ? Math.max(32, Math.ceil(t.total * 1.25)) : 0; at += t.cap; }
        const F = ThinTypeBank.FLOATS_PER_MATRIX, S = this.attr.size;
        if (at * F > this.capacity) {
            const n = Math.ceil(at * 1.25);
            this.data = new Float32Array(n * F); this.values = new Float32Array(n * S); this.capacity = this.data.length;
            this.mesh.thinInstanceSetBuffer('matrix', this.data, F, false);
            this.mesh.thinInstanceSetBuffer(this.attr.kind, this.values, S, false);
        }
        for (const t of this.order) for (let i = t.start; i < t.start + t.cap; i++) for (let k = 0; k < S; k++) this.values[i * S + k] = t.value[k];
        this.mesh.thinInstancePartialBufferUpdate(this.attr.kind, this.values.subarray(0, at * S), 0);
        this.mesh.thinInstanceCount = at;
    }

    // As matrizes do dono com a caixa do tipo na frente: L × M, com L = escala (sx, sy, sz) e o deslocamento (tx, ty, tz) — as linhas
    // 0, 1 e 2 de M vezes a escala, a translação + tx × a linha 0 + ty × a 1 + tz × a 2.
    _append(type, rec) {
        const src = rec.data, dst = this.data, F = ThinTypeBank.FLOATS_PER_MATRIX, b = type.box;
        let o = type.fill * F;
        for (let i = 0; i < rec.count; i++, o += F) {
            const s = i * F;
            for (let k = 0; k < 4; k++) {
                const r0 = src[s + k], r1 = src[s + 4 + k], r2 = src[s + 8 + k];
                dst[o + k] = r0 * b.sx; dst[o + 4 + k] = r1 * b.sy; dst[o + 8 + k] = r2 * b.sz;
                dst[o + 12 + k] = src[s + 12 + k] + b.tx * r0 + b.ty * r1 + b.tz * r2;
            }
        }
        type.fill += rec.count;
    }
}
