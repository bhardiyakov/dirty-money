// PORTAS DOS CARROS (tools/carros3d/parts.js → assets/cars/carros3d.js; CarDoors._swing; CarArt3D slam):
//   • RIG de todos os modelos: nada da porta fica à frente da dobradiça (o triângulo comprido, o adesivo, a faixa do capô não vão
//     junto), nada dela no meio do carro, a porta tem a pele de dentro e o vão tem o batente (peça 0) — aberta, não se vê através;
//   • ABRIR: a trava solta (a folha pula um tico), a mão puxa, ela chega ao limitador, passa, volta e assenta aberta;
//   • FECHAR: o empurrão a acelera até o batente — a batida é rápida, a carroceria leva o tranco e só então whenShut avisa.
//   • PEÇA RÍGIDA: o retrovisor (braço, carcaça, espelho) é de uma peça só — inteiro na porta ou inteiro no pilar A —, e a dobradiça
//     fica na chapa da borda da frente da porta (a carcaça do retrovisor não a empurra para fora);
//   • RODA NO CHÃO (CarArt3D._writeSlope/_drop): nenhum pneu abaixo do chão desenhado (asfalto, calçada, meio-fio) e nenhuma caixa
//     de roda abaixo da folga com mergulho, rolagem e rebaixamento no máximo.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { boot, gameWait, ROOT } = require('./lib.cjs');

// o binário dos carros (o mesmo que CarArt3D._read lê): posições, material, peça e índices de cada modelo
function rigOf() {
    const V = new Function(fs.readFileSync(path.join(ROOT, 'assets/cars/carros3d.js'), 'utf8') + ';return CAR3D')();
    const raw = zlib.inflateSync(Buffer.from(V.z, 'base64')), buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), al = (n) => (n + 3) & ~3;
    const out = [];
    for (const [id, D] of Object.entries(V.models)) {
        const sec = D.body, nv = sec.nv;
        let o = sec.at;
        const P = new Int16Array(buf, o, nv * 3); o += al(nv * 6); o += al(nv * 3);
        const M = new Uint8Array(buf, o, nv); o += al(nv);
        const T = new Uint8Array(buf, o, nv); o += al(nv);
        const I = sec.i32 ? new Uint32Array(buf, o, sec.ni) : new Uint16Array(buf, o, sec.ni);
        out.push({ id, D, P, M, T, I, nb: sec.nb, q: D.q });
    }
    return out;
}

module.exports = {
    name: 'portas_carro',
    async run(ctx, c) {
        // 1) o rig de cada modelo (sem navegador)
        const bad = { front: [], mid: [], inner: [], jamb: [], mirror: [], hinge: [] };
        let doors = 0;
        for (const R of rigOf()) {
            const { D, P, M, T, I, nb, q } = R;
            // o retrovisor de cada lado: o espelho numa peça só
            const esp = D.mats.findIndex((m) => m.n === 'espelho');
            for (const sd of [-1, 1]) {
                const parts = new Set();
                for (let i = 0; i < P.length / 3; i++) if (M[i] === esp && Math.sign(P[i * 3]) === sd) parts.add(T[i]);
                if (parts.size > 1) bad.mirror.push(`${R.id}/${sd}:${[...parts].join('+')}`);
            }
            for (const code of [9, 10, 11, 12]) {
                const pa = D.parts && D.parts[code];
                if (!pa || pa.t !== 0) continue;
                doors++;
                const side = Math.sign(pa.p[0]), hw = D.wid / 2;
                let ahead = 0, mid = 0, inner = 0, jamb = 0;
                for (let t = 0; t < I.length / 3; t++) {
                    const i = I[t * 3], part = T[i];
                    if (part !== code && !(part === 0 && t >= nb)) continue;
                    let x = 0, y = 0, z = 0;
                    for (let k = 0; k < 3; k++) { const j = I[t * 3 + k]; x += P[j * 3] * q / 3; y += P[j * 3 + 1] * q / 3; z += P[j * 3 + 2] * q / 3; }
                    if (part === 0) {                                                   // batente: o lado de dentro do vão desta porta
                        if (Math.sign(x) === side && Math.abs(z - pa.c[2]) < pa.h[2] + 0.02 && Math.abs(y - pa.c[1]) < pa.h[1] + 0.02 && Math.abs(x) > hw * 0.55) jamb++;
                        continue;
                    }
                    if (t >= nb) { inner++; continue; }
                    if (z > pa.p[2] + 0.04) ahead++;
                    if (Math.abs(x) < hw * 0.3) mid++;
                }
                // a dobradiça na chapa: o |x| do pivô = o da porta junto da fresta da frente, na metade de baixo (longe do retrovisor)
                const em = [0, 0, 0];
                let en = 0, xe = 0;
                for (let i = 0; i < P.length / 3; i++) if (M[i] === esp && Math.sign(P[i * 3]) === side) { for (let a = 0; a < 3; a++) em[a] += P[i * 3 + a] * q; en++; }
                const nearMirror = (i) => en > 0 && Math.hypot(P[i * 3] * q - em[0] / en, P[i * 3 + 1] * q - em[1] / en, P[i * 3 + 2] * q - em[2] / en) < 0.25;
                for (let i = 0; i < P.length / 3; i++) if (T[i] === code && Math.abs(P[i * 3 + 2] * q - pa.p[2]) < 0.12 && P[i * 3 + 1] * q < pa.c[1] && !nearMirror(i)) xe = Math.max(xe, Math.abs(P[i * 3] * q));
                if (Math.abs(Math.abs(pa.p[0]) - xe) > 0.03) bad.hinge.push(`${R.id}/${code}:${Math.abs(pa.p[0]).toFixed(2)}≠${xe.toFixed(2)}`);
                if (ahead) bad.front.push(`${R.id}/${code}:${ahead}`);
                if (mid) bad.mid.push(`${R.id}/${code}:${mid}`);
                if (inner < 8) bad.inner.push(`${R.id}/${code}:${inner}`);
                if (jamb < 8) bad.jamb.push(`${R.id}/${code}:${jamb}`);
            }
        }
        c.ok(doors > 100, `${doors} portas com dobradiça nos modelos`);
        c.ok(!bad.front.length, `nada da porta à frente da dobradiça ${bad.front.slice(0, 4).join(' ')}`);
        c.ok(!bad.mid.length, `nada da porta no meio do carro (faixa do capô, teto) ${bad.mid.slice(0, 4).join(' ')}`);
        c.ok(!bad.inner.length && !bad.jamb.length, `toda porta tem a pele de dentro e o vão tem batente ${bad.inner.concat(bad.jamb).slice(0, 4).join(' ')}`);
        c.ok(!bad.mirror.length, `retrovisor inteiro (na porta ou no pilar A, nunca partido) ${bad.mirror.slice(0, 4).join(' ')}`);
        c.ok(!bad.hinge.length, `dobradiça na chapa da borda da frente (± 3 cm) ${bad.hinge.slice(0, 4).join(' ')}`);

        // 2) a animação no jogo
        const { page, errors, close } = await boot(ctx, { query: 'gfx=high' });
        page.setDefaultTimeout(0);
        await page.evaluate(() => {
            Tutorial.skip(); Interiors.autoEnter = () => {}; game.player.invulnerable = true;
            Config.time.cycleSeconds = 1e12; game.dayNight.hour = 13; game.dayNight.apply();
            if (game.autoQuality) game.autoQuality.off = true;
            game.player.teleport(new BABYLON.Vector3(-145.35, 0, -634.18)); game.camera.snapTo(game.player.position);
        });
        await gameWait(page, 2, 120000);
        await page.evaluate(() => {
            const T = game.traffic, P = game.player.position;
            for (const v of game.vehicleManager.vehicles.slice()) if (Math.hypot(v.position.x - P.x, v.position.z - P.z) < 30 && !v.controlled) v.teleport(v.position.x + 400, v.position.z + 400, 0);
            const car = new TrafficCar(T.scene, T.physics, new BABYLON.Vector3(P.x + 5, 0, P.z), 93000, T.carLib.sheet('sedan_medio'), 0, 0, T);
            game.vehicleManager.vehicles.push(car); car.park();
            window._t = { car };
        });
        await gameWait(page, 1, 120000);
        // passa `secs` s da física da porta a 60 quadros por segundo (o código de verdade, CarDoors.update) e amostra a abertura (t),
        // a velocidade da folha e o balanço da carroceria a cada quadro — o navegador sem placa de vídeo roda a poucos quadros
        // por segundo, então o passo é dado aqui, de uma vez, e não pelo relógio da parede
        const sample = (open, secs) => page.evaluate(([open, secs]) => {
            const car = window._t.car, D = game.doors, out = [];
            let ms = 0, shut = null;
            D.set(car, -1, open);
            if (!open) D.whenShut(car, () => { shut = ms; });
            for (let i = 0; i < secs * 60; i++) {
                D.update(1 / 60);
                ms += 1000 / 60;
                const s = D.state.get(car);
                out.push({ ms, t: s ? s.t : 0, v: s ? s.v : 0, vr: car.visual._vr, pa: car.visual.pa[0] });
            }
            return { out, shut };
        }, [open, secs]);

        const O = await sample(true, 1.6);
        const first = O.out.find((p) => p.t > 0.001), latchT = O.out.find((p) => p.t > 0.08);
        const peak = O.out.findIndex((p) => p.t >= 0.999), afterPeak = peak >= 0 ? Math.min(...O.out.slice(peak).map((p) => p.t)) : 1, end = O.out[O.out.length - 1];
        c.ok(first && first.t < 0.06 && latchT && latchT.ms > first.ms + 40, `abrindo: a trava solta e a folha pula um tico (${first ? first.t.toFixed(3) : '-'}) antes de embalar (${latchT ? (latchT.ms - first.ms).toFixed(0) : '-'} ms depois)`);
        c.ok(peak >= 0 && O.out[peak].ms < 700, `a mão puxa e ela chega ao limitador em ${peak >= 0 ? O.out[peak].ms.toFixed(0) : '-'} ms`);
        c.ok(afterPeak < 0.985 && end.t > 0.95, `no limitador ela volta um pouco (${afterPeak.toFixed(3)}) e assenta aberta (${end.t.toFixed(3)}; ângulo ${end.pa.toFixed(2)} rad)`);

        const vr0 = await page.evaluate(() => window._t.car.visual._vr);
        const C = await sample(false, 1.2);
        const vs = C.out.filter((p) => p.t > 0.02).map((p) => -p.v), fast = Math.max(...vs, 0);
        const accel = vs.length > 3 && vs[vs.length - 1] > vs[1] * 1.5;
        const jolt = Math.max(...C.out.map((p) => Math.abs(p.vr - vr0)));
        c.ok(accel && fast > 2, `fechando: o empurrão acelera a folha até o batente (${vs.length > 1 ? vs[1].toFixed(2) : '-'} → ${fast.toFixed(2)} /s)`);
        c.ok(C.shut != null && C.shut > 250 && C.shut < 900, `bate e trava: whenShut só depois da batida (${C.shut != null ? C.shut.toFixed(0) : '-'} ms)`);
        c.ok(jolt > 0.1, `a batida dá o tranco na carroceria (balanço ${jolt.toFixed(2)})`);
        // 3) a roda no chão: o lado direito do carro em cima da calçada (+0,18 m), o esquerdo no asfalto (+0,02 m) — Relief.floor de mentira;
        // e o batente da suspensão: mergulho, rolagem e rebaixamento no máximo
        const G = await page.evaluate(() => {
            const a = window._t.car.visual, R = Relief, fl = R.floor, on = Object.getOwnPropertyDescriptor(R, 'on');
            const x0 = a.x, z0 = a.z;
            R.floor = (x) => (x > x0 ? 0.18 : 0.02);
            Object.defineProperty(R, 'on', { get: () => true, configurable: true });
            const M = new Float32Array(16), s = Math.sin(0), c = Math.cos(0), out = { tires: [] };
            a._gw = null; a.heading = 0;
            a._writeSlope(M, 0, s, c, a.k);
            const D = CarArt3D._defs[a.modelId], k = 1;                          // (as colunas da matriz já levam a escala)
            for (const w of D.wheels) {
                const px = w[0], py = 0, pz = w[2];                              // o ponto do pneu no chão (m sem a escala)
                const wx = M[0] * px + M[4] * py + M[8] * pz + M[12], wy = M[1] * px + M[5] * py + M[9] * pz + M[13] - (a.y - 1.5);
                out.tires.push({ gap: wy - R.floor(wx, z0) * k });
            }
            R.floor = fl; Object.defineProperty(R, 'on', on); a._gw = null;
            const keep = [a.pitch, a.roll, a.heave, a.lower];
            a.pitch = 0.05; a.roll = 0.07; a.heave = -0.12; a.lower = 0.075;
            const d = a._drop();
            out.well = a.well.map((w) => (d - w.z * Math.sin(a.pitch) + w.x * Math.sin(a.roll)) + w.c);
            out.raw = a.well.map((w) => (a.heave - a.lower - w.z * Math.sin(a.pitch) + w.x * Math.sin(a.roll)) + w.c);
            [a.pitch, a.roll, a.heave, a.lower] = keep;
            return out;
        });
        const gaps = G.tires.map((t) => t.gap), wl = Math.min(...G.well), raw = Math.min(...G.raw);
        c.ok(Math.min(...gaps) > -0.005 && Math.min(...gaps) < 0.01, `pneus em cima do chão, um lado no meio-fio (folgas ${gaps.map((g) => g.toFixed(3)).join(' ')} m)`);
        c.ok(raw < 0 && wl > -0.001, `batente: sem ele a caixa de roda entraria ${(-raw * 100).toFixed(0)} cm no pneu; com ele, folga ${(wl * 100).toFixed(1)} cm`);
        c.ok(errors.length === 0, `sem erros de JS (${errors.slice(0, 2).join(' | ')})`);
        await close();
    },
};
