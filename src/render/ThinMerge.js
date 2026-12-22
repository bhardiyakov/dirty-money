// ============================================================================
// ThinMerge — malhas de instâncias (thin instances) do MESMO modelo, em células diferentes do mapa, num desenho só.
// As plantas são uma malha por espécie, célula e nível de detalhe (Trees3D): bom para o LOD, a sombra e o streaming, mas na tela a mesma
// espécie em cinco células eram cinco desenhos. Medido no Centro: 45 dos 133 desenhos do Mínimo e 56 dos 278 do Médio eram árvores.
// Aqui, na lista de candidatas do quadro (core/Spatial.js), as que estão no frustum e dividem os buffers do modelo saem da lista e entram
// num lote com as matrizes delas. As malhas das células não mudam: LOD, sombra e descarte seguem donos delas.
//   • só entra malha com até MAX instâncias: acima disso o desenho próprio já compensa, e copiar as matrizes custaria mais que ele;
//   • malha sozinha no modelo dela segue como estava, e a de zero instâncias não é desenhada;
//   • o lote só sobe para a placa quando muda quem está nele (m._tiRev: o conteúdo de cada malha — touch).
// `?juntar=0` desliga (comparar).
//   ThinMerge.join(mesh, fonte)   (fonte: o objeto dos buffers do modelo, um por modelo e detalhe — Trees3D._gpu)
//   ThinMerge.touch(mesh)         (as instâncias da malha mudaram)
//   ThinMerge.collect(scene, candidatas) → a lista do quadro
// ============================================================================
const ThinMerge = {
    MAX: 256,
    on: !(typeof location !== 'undefined' && /[?&]juntar=0\b/.test(location.search)),
    stats: { joined: 0, batches: 0, uploads: 0 },
    _out: { data: [], length: 0 },
    _used: [],

    join(mesh, source) { mesh._tiSource = source; },
    touch(mesh) { mesh._tiRev = (mesh._tiRev | 0) + 1; },

    collect(scene, list) {
        const cam = scene.activeCamera, planes = scene.frustumPlanes;
        if (!cam || !planes) return list;
        const on = this.on, out = this._out.data, used = this._used, mask = cam.layerMask, A = list.data, st = this.stats;
        out.length = 0; used.length = 0; st.joined = 0; st.batches = 0;
        for (let i = 0; i < list.length; i++) {
            const m = A[i], S = m._tiSource;
            if (m._tiBatch) continue;                                        // (os lotes entram só por aqui, no quadro em que têm quem desenhar)
            if (!S || !on) { out.push(m); continue; }
            const n = m.thinInstanceCount;
            if (!n || !m.isVisible || !(m.layerMask & mask) || !m.isEnabled() || !m.isInFrustum(planes)) continue;
            if (n > this.MAX || m.visibility < 1) { out.push(m); continue; }
            if (!S.members) S.members = [];
            if (!S.members.length) used.push(S);
            S.members.push(m);
        }
        for (const S of used) {
            if (S.members.length === 1) out.push(S.members[0]);
            else { out.push(this._batch(scene, S)); st.joined += S.members.length; st.batches++; }
            S.members.length = 0;
        }
        this._out.length = out.length;
        return this._out;
    },

    _batch(scene, S) {
        const M = S.members, B = S.batch || (S.batch = { mesh: null, data: null, who: [], revs: [] });
        let same = !!B.mesh && B.who.length === M.length, total = 0;
        for (let i = 0; i < M.length; i++) {
            total += M[i].thinInstanceCount;
            if (same && (B.who[i] !== M[i].uniqueId || B.revs[i] !== (M[i]._tiRev | 0))) same = false;
        }
        if (same && B.mesh.thinInstanceCount === total) return B.mesh;
        if (!B.mesh) B.mesh = this._mesh(scene, S, M[0]);
        const grow = !B.data || B.data.length < total * 16;
        if (grow) B.data = new Float32Array(16 * Math.max(64, 2 ** Math.ceil(Math.log2(total))));
        B.who.length = B.revs.length = M.length;
        let o = 0;
        for (let i = 0; i < M.length; i++) {
            const m = M[i], k = m.thinInstanceCount * 16, src = m._thinInstanceDataStorage.matrixData;
            B.data.set(src.length === k ? src : src.subarray(0, k), o); o += k;
            B.who[i] = m.uniqueId; B.revs[i] = m._tiRev | 0;
        }
        if (grow) B.mesh.thinInstanceSetBuffer('matrix', B.data, 16, false);
        else B.mesh.thinInstancePartialBufferUpdate('matrix', B.data.subarray(0, o), 0);
        B.mesh.thinInstanceCount = total;
        this.stats.uploads++;
        return B.mesh;
    },

    _mesh(scene, S, like) {
        const mesh = new BABYLON.Mesh('lote_' + like.name, scene);
        mesh._tiBatch = true;
        mesh._phCat = like._phCat;
        Trees3D._share(mesh, S);
        mesh.material = like.material;
        mesh.useVertexColors = true;
        mesh.receiveShadows = like.receiveShadows;
        mesh.isPickable = false;
        mesh.alwaysSelectAsActiveMesh = true;                                // (quem está nele já passou pelo frustum)
        mesh.doNotSyncBoundingInfo = true;
        mesh.freezeWorldMatrix();
        return mesh;
    },
};
