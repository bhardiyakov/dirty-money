// ============================================================================
// CompassCamera — A CÂMERA DO JOGO, de TERCEIRA PESSOA (o jogo é todo em 3D): atrás e um pouco acima de quem anda ou dirige, olhando
// de leve para baixo (Config.camera.chase.tilt / a altura do olhar da FootCamera), com o HORIZONTE no alto da tela.
//
// GEOMETRIA (_applyFov): `back` m atrás do alvo, quem ela segue `drop` graus abaixo do centro da tela — a altura sai daí
// (back × tan(tilt + drop), nunca abaixo do teto do veículo + 1,5 m; a pé, logo atrás e um pouco acima da cabeça — ~2,3 m com o olhar
// padrão, 3,5 m atrás, o personagem grande no centro de baixo da tela; nunca abaixo de footEyeMin). `focus` é o ponto do chão no centro da tela (à frente do alvo:
// _chLead) e `dist` a distância da câmera até ele, ao longo do raio do olhar. Em velocidade ela recua e abre o campo de visão.
//
// ATÉ ONDE SE VÊ — dois alcances, de propósito separados:
//   • o HORIZONTE (_horizon: lod/Horizon.js — pelo aparelho, regulado pelo ritmo dos quadros; no voo cresce com a altitude e a
//     velocidade): o fim da névoa de distância (da cor do céu) e o recorte da câmera (maxZ) logo depois. O detalhe de verdade vai até
//     a faixa big do lod/Horizon; dali ao horizonte, o mapa de longe (lod/FarProxy.js, ligado pelo lod/AirLod.js);
//   • o RAIO DA VIDA (_chaseFar: Config.camera.chase.far, por nível): o chão "à vista" para quem vive nele — groundHalf, a bolha do
//     trânsito e dos pedestres (core/Spatial.js), as luzes da noite, o recorte do RenderCuller. A paisagem passa dele; a vida, não.
//
// NÃO ATRAVESSA PAREDE (_collide, Config.camera.chase.collide): o segmento da cabeça de quem ela segue até ela é testado contra os
// sólidos do mapa (CityGrid) — ou as paredes da sala 3D —; bateu, ela vem para a frente do sólido na hora e volta devagar quando libera.
// Também não entra no terreno nem no morro do Cristo (sobe por cima e mira para baixo).
//
// DIRIGINDO: a câmera gira atrás do veículo, suave (Config.camera.carSmooth: acompanha a direção dele aos poucos, conforme a
// velocidade; derrapando olha para onde ele vai, na curva se adianta — _aimYaw) ou em passos de 90° (carTurnTrigger). O giro atual
// fica em CompassCamera.yaw (rad, 0 = olhando para o norte, +X = leste): o minimapa e quem desenha pela câmera acompanham.
//
// A PÉ, a órbita da FootCamera (core/FootCamera.js: giro e altura do olhar, seguir devagar às costas, movimento relativo a ela) — este
// arquivo só a posiciona (follow lê FootCamera.yaw, tiltDeg o pitch).
//
// GIRO 360° PELO JOGADOR (turn; Game._look: analógico direito, botão direito do mouse arrastando, dois dedos torcidos no
// celular): a pé, a câmera fica para onde ele a virou (userYaw — começa no norte; ao descer de um veículo, fica a direção de onde ela
// estava). Dirigindo, o giro do jogador TOMA a câmera (manual: ela fica parada no mundo, em manYaw, como a pé — o giro automático do
// veículo para de mexer nela) e só a DEVOLVE depois de lookHold s sem mexer e com o giro solto (lookHeld: botão do mouse, dedo ou
// analógico ainda segurando; Config.camera): aí ela anda suave até a direção atrás do veículo e o automático volta. O giro do jogador
// entra na hora, sem a suavização.
//
// BALANÇO ao dirigir (_bounce, Config.camera.bounce; desliga em Ajustes): a câmera vai presa ao veículo por uma MOLA — arrancando ela
// fica para trás, freando passa à frente, nas curvas é jogada para fora e inclina um pouco junto, e quando a força some passa do ponto
// e assenta. Em velocidade o asfalto ainda dá trancos e trepida. Batida forte = solavanco (somado ao tremor).
//
// INTERIORES PINTADOS (lojas, a safe house) e o modo de decorar: a câmera DE CIMA (setFlat — a arte deles é pintada para ela, norte em
// cima, a Config.camera.height u; o zoom e o zoom automático valem só nela). As salas 3D usam a de 3ª pessoa, como a rua.
// ============================================================================

class CompassCamera {
	constructor(scene, engine, targetPos) {
		this.scene = scene;
		this.engine = engine;
		this.viewHalf = Config.camera.viewHalf;
		this.target = targetPos.clone();
		this.yaw = 0;              // giro da bússola (rad; 0 = norte em cima)
		this.userYaw = 0;          // a pé: para onde o jogador virou a câmera (turn)
		this.manual = false;       // dirigindo: o jogador girou a câmera — ela fica em manYaw, parada no mundo (devolvida depois)
		this.manYaw = 0;           // dirigindo, manual: a direção que o jogador deu à câmera (rad)
		this._lookIdle = 0;        // s desde o último giro do jogador (a câmera volta para trás do veículo depois de Config.camera.lookHold)
		this.carPitch = 0;         // dirigindo: graus a mais (+ = mais de cima) que o jogador deu ao olhar (pitchBy); volta com o giro
		this.lookHeld = false;     // o jogador segura o giro (botão do mouse, dedo ou analógico): a olhada não volta (Game._look)
		this.lead = 0;             // (da câmera alta de antes: sempre 0 — o adianto da 3ª pessoa é _chLead)
		this.autoMul = 1;          // zoom automático (a pé aproxima, veículo rápido afasta): ver setAutoZoom
		this._trauma = 0; this._qt = 0; this._qp = this._qw = this._qr = this._qy = 0;      // o tremor de explosão (quake)
		this._rk = 0; this._rkv = 0;        // o coice do tiro (recoil): arfagem (rad, − = o cano sobe) e a velocidade dela
		this.shoulderOn = false;   // a pé com arma de fogo na mão (Aim, a cada quadro): a câmera vai para o OMBRO — Config.camera.shoulder
		this.ads = false;          // mirando (botão direito / LT / MIRA do celular): mais perto do ombro e o campo de visão fechado
		this._sh = 0; this._adsK = 0;       // (as passagens órbita → ombro e quadril → mira, 0..1, suaves)
		this.bounceMul = 1;        // pulso do zoom pelos trancos do asfalto (balanço ao dirigir)
		this.roll = 0;             // inclinação (rad) somada ao giro nas curvas (balanço ao dirigir)
		this._bs = { x: 0, z: 0, vx: 0, vz: 0, ax: 0, az: 0, pvx: 0, pvz: 0, ph: 0, h: 0, vh: 0, r: 0, vr: 0, yr: 0, bumpT: 0, t: 0, veh: null };
		this.chase = 1;            // 1 = a câmera de 3ª pessoa (lá fora e nas salas 3D); 0 = a de cima dos interiores pintados (setFlat)
		this._chS = 0;             // velocidade do veículo na perseguição (0..1 de speedRef, suavizada)
		this._chBike = false;      // moto/bicicleta: a câmera mais perto e mais baixa
		this._chLead = 0;          // quanto à frente do alvo fica o centro da tela (m)
		this._chFoot = true;       // a pé (as medidas da FootCamera) ou num veículo
		this._chRoof = Config.camera.chase.footRoof; this._chLen = 0;
		this._coll = 1;            // colisão: fração da distância até a câmera que está livre (1 = nenhum sólido no caminho)
		CompassCamera.yaw = 0;

		const c = Config.camera;
		this.camera = new BABYLON.FreeCamera('compassCamera',
			new BABYLON.Vector3(this.target.x, c.height, this.target.z), scene);
		this.camera.inputs.clear();            // câmera TRAVADA: nenhum input mexe nela.
		this.focus = { x: this.target.x, z: this.target.z };      // ground point at the centre of the screen (shake and bounce included)
		this.flat = false;                     // interiores pintados / safe house: a câmera de cima (setFlat)
		this._tilted = null;
		CompassCamera.current = this;

		scene.activeCamera = this.camera;
		this._applyMode();
	}

	// A câmera de 3ª pessoa agora? (false só nos interiores pintados: a de cima — setFlat.) "tilted"/"persp": os nomes de quando havia a
	// câmera alta 2,5D e a de cima; quem desenha pela câmera (SpriteActor, Aim, WaterFx) ainda pergunta por eles.
	get tilted() { return !this.flat; }
	get persp() { return !this.flat; }
	// Distância da câmera ao ponto do chão no centro da tela (m), ao longo do raio do olhar (_applyFov).
	get dist() { return this._dist || 12; }
	// Quantos graus abaixo do horizonte ela olha: a pé, a altura do olhar da FootCamera; no veículo, a do Config (no voo, subindo).
	get tiltDeg() { return this.chaseTilt; }
	get chaseTilt() { const H = Config.camera.chase; if (this._chFoot && typeof FootCamera !== 'undefined' && FootCamera.on) return FootCamera.pitchDeg; return H.tilt + (this._chBike ? H.bikeTilt : 0) + (this.carPitch || 0) + ((this.airTilt || H.tilt) - H.tilt) * (this.airK || 0); }
	// VOO (Game: pilotando avião ou helicóptero; o paraquedas): a câmera olha mais de cima e o horizonte se afasta com a altitude e a
	// velocidade — lá de cima se vê a paisagem (o longe é o mapa de longe: lod/FarProxy.js). k: 0..1 (entra e sai suave), alt: m acima do
	// chão, spd: m/s. Refaz o campo de visão e a névoa (barato: só números).
	setAir(k, alt = 0, spd = 0) {
		const kk = Math.max(0, Math.min(1, k)), a = Math.max(0, alt), v = Math.max(0, spd);
		if (kk === (this.airK || 0) && Math.abs(a - (this.airAlt || 0)) < 0.5 && Math.abs(v - (this.airSpd || 0)) < 2) return;
		this.airK = kk; this.airAlt = a; this.airSpd = v;
		this.airTilt = 20 + Math.min(14, a / 14);
		this._applyFov();
	}
	// Quanto da distância de visão sobra: o clima (Weather.fogMul — no chão pesa menos, a rua continua dirigível) e DENTRO de uma nuvem
	// (render/CloudField.js: quase nada, o branco fecha). 1 = céu limpo.
	_vis() {
		const W = typeof Weather !== 'undefined' && Weather.cur, k = this.airK || 0;
		const w = W ? 1 - (1 - W.fogMul) * (0.6 + 0.4 * k) : 1, c = typeof CloudField !== 'undefined' ? CloudField.inside : 0;
		return w * (1 - 0.82 * c);
	}
	// O RAIO DA VIDA (m, do olho): até onde o chão conta como "à vista" para pessoas, trânsito e luzes (no voo, bem mais longe).
	_chaseFar() { const H = Config.camera.chase, k = this.airK || 0; return (H.far + k * (260 + (this.airAlt || 0) * 2.4 + (this.airSpd || 0) * 1.6)) * this._vis(); }
	// O HORIZONTE (m, do olho): o fim da névoa — o do aparelho (lod/Horizon.js) e, no voo, mais longe com a altitude e a velocidade.
	_horizon() {
		const k = this.airK || 0, F = typeof Horizon !== 'undefined' ? Horizon.effective() : Config.camera.chase.far;
		return Math.max(this._chaseFar(), (F + k * (260 + (this.airAlt || 0) * 2.4 + (this.airSpd || 0) * 1.6)) * this._vis());
	}
	// O TETO DA NÉVOA no horizonte (0..1): com céu limpo ela não chega a cobrir tudo (Config.camera.chase.haze) — o longe fica à mostra
	// como silhueta esmaecida (só o mapa de verdade: depois do recorte, o céu). Com o tempo
	// fechado (Weather) ou dentro de uma nuvem, o teto sobe até 1 (o branco fecha tudo, como antes).
	haze() {
		const base = Math.max(0, Math.min(1, Config.camera.chase.haze !== undefined ? Config.camera.chase.haze : 0.76));
		return base + (1 - base) * Math.max(0, Math.min(1, 1 - this._vis()));
	}
	// Onde a névoa começa: 40% do horizonte (no voo, mais longe; dentro de uma nuvem, bem perto).
	_horizonNear() {
		const k = this.airK || 0, c = typeof CloudField !== 'undefined' ? CloudField.inside : 0, F = typeof Horizon !== 'undefined' ? Horizon.effective() : Config.camera.chase.far;
		return (F * 0.4 + k * (90 + (this.airAlt || 0) * 1.5)) * this._vis() * (1 - 0.6 * c);
	}
	// Interior pintado (lojas, safe house, decorar): a câmera de cima; saindo, a de 3ª pessoa NA HORA (sem passagem pela de cima).
	setFlat(on) {
		if (on === this.flat) return;
		this.flat = on;
		this.chase = on ? 0 : 1; CompassCamera.chase = this.chase;
		this._collD = null; this._coll = 1;
		// (a câmera de cima não tem a névoa de distância: lida pelos personagens (NpcArt) e pelo céu (DayNight) em CompassCamera.chase, ela
		// apagaria todo mundo na cor do céu — a câmera de cima fica a 150 m)
		if (on && typeof NpcArt !== 'undefined' && NpcArt._fogSync) NpcArt._fogSync();
		this._applyMode();
	}

	// Projeção e pose fixa de cada modo. De cima: perspectiva olhando reto para baixo, norte (+Z) para o alto da tela (daí o upVector,
	// senão o lookAt degenera). 3ª pessoa: pose escrita a cada quadro por _pose.
	_applyMode() {
		const tilted = this.tilted, cam = this.camera;
		if (tilted === this._tilted) return;
		this._tilted = tilted;
		CompassCamera.tilted = tilted;
		cam.mode = BABYLON.Camera.PERSPECTIVE_CAMERA;
		if (tilted) {
			cam.upVector = new BABYLON.Vector3(0, 1, 0);
			cam.minZ = Config.camera.chase.minZ;
		} else {
			cam.upVector = new BABYLON.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
			cam.rotation = new BABYLON.Vector3(Math.PI / 2, 0, 0);
			cam.position.y = Config.camera.height;
			cam.minZ = 20;
			cam.maxZ = 400;
		}
		this._applyFov();
		this._pose(this.focus.x, this.focus.z);
	}

	// Projeção. De cima: o campo de visão vertical que mostra `view` u de chão acima e abaixo do alvo. 3ª pessoa: ver o topo (GEOMETRIA).
	_applyFov() {
		const cam = this.camera;
		if (!this.tilted) { cam.fov = 2 * Math.atan(this.view / Config.camera.height); this._applyFog(); return; }
		const C = Config.camera, H = C.chase, ec = Math.max(2, this.chaseTilt) * Math.PI / 180, s = this._chS, bk = this._chBike;
		const back = this._chFoot ? (H.footBack + H.footRunBack * s) * Math.max(H.footZoomMin, Math.min(H.footZoomMax, this.zoomMul || 1))
			: H.back + H.speedBack * s + (bk ? H.bikeBack : 0) + Math.max(0, (this._chLen || 0) - 5.6) * 0.8;
		const drop = (this._chFoot ? H.footDrop : H.drop) * Math.PI / 180;
		// (a pé: um pouco acima da cabeça — Config.camera.chase.footEyeMin é o piso; no veículo, acima do teto dele)
		const hgt = Math.max(back * Math.tan(Math.min(1.45, ec + drop)), this._chFoot ? H.footEyeMin || 1.25 : (this._chRoof || 0) + 1.5) * this.bounceMul;
		const D = hgt / Math.sin(ec), fc = (H.fov + H.speedFov * s) * Math.PI / 180, top = ec - fc / 2;
		// até onde se vê o chão (m à frente do centro da tela): o raio do alto da tela — acima do horizonte, até a vida; no voo, mais
		this._chReach = (top > 0.02 ? Math.min(this._chaseFar(), hgt / Math.tan(top) - hgt / Math.tan(ec)) : this._chaseFar()) + (this.airAlt || 0) * (this.airK || 0) * 2 + 10;
		this._chLead = hgt / Math.tan(ec) - back;
		this._dist = D;
		cam.fov = fc * (typeof GunFeel !== 'undefined' ? GunFeel.fovMul() : 1) * (1 + (C.shoulder.adsFov - 1) * this._adsK);
		// (perto de uma parede — _collide — o plano de corte encolhe junto: a câmera chega a ~1 m da cabeça dele)
		cam.minZ = Math.max(0.15, Math.min(H.minZ, (this._collNear || H.minZ)));
		// (voando: o avião fica a 6+ m da câmera — o plano de perto em 4 m triplica a precisão da profundidade lá a 1–2 km, onde o mapa
		// inteiro aparece: sem z-fighting entre chão, quadra e prédio de longe)
		if (this.airK > 0) cam.minZ = Math.max(cam.minZ, 1.4 + 2.6 * this.airK);
		// o recorte termina logo depois do horizonte: a névoa mede a distância do OLHO e o que passa do fim dela sai inteiro na cor do céu
		// (o céu — SkyDome — é desenhado no fundo de qualquer jeito)
		// Far clip a margin past the fog end (1.6 km horizon -> 1.8 km): the fog fades the far ring out before the clip plane cuts it.
		const hz = this._horizon();
		cam.maxZ = hz + Math.max(15 + hz * 0.03, hz * CompassCamera.CLIP_MARGIN) + (this.airAlt || 0) * (this.airK || 0);
		// no voo, o MAPA INTEIRO dentro do recorte: o mapa de longe (lod/FarProxy.js) é barato e as luzes da noite (lod/CityLights.js) vão
		// até a borda dele
		if (this.airK > 0) {
			const W = Config.world, p = cam.position, fx = Math.max(Math.abs(p.x - W.minX), Math.abs(p.x - W.maxX)), fz = Math.max(Math.abs(p.z - W.minZ), Math.abs(p.z - W.maxZ));
			cam.maxZ = Math.max(cam.maxZ, (Math.hypot(fx, fz, p.y) + 80) * Math.min(1, this.airK * 1.5));
		}
		this._applyFog();
		this._pose(this.focus.x, this.focus.z);
	}

	// A névoa de DISTÂNCIA do olho (da cor do céu — DayNight): do começo ao fim do horizonte, até o teto (haze). O modo LINEAR fica
	// sempre ligado (os materiais congelados guardam o define com que foram compilados): na câmera de cima ela só é levada para fora de
	// alcance. (A densidade −1000 diz ao EDGE_FOG, abaixo, para medir a distância do olho; o que passa de −1000, em centésimos, é o
	// quanto da cor de verdade sobra no fim: −1020 = a névoa para em 80%.)
	static get NO_FOG() { return 1e7; }
	_applyFog() {
		const sc = this.scene;
		if (sc.fogMode !== BABYLON.Scene.FOGMODE_LINEAR) sc.fogMode = BABYLON.Scene.FOGMODE_LINEAR;
		if (!this.tilted) { sc.fogStart = CompassCamera.NO_FOG; sc.fogEnd = CompassCamera.NO_FOG + 1; return; }
		sc.fogStart = this._horizonNear(); sc.fogEnd = this._horizon(); sc.fogDensity = -1000 - Math.round((1 - this.haze()) * 100);
		CompassCamera.hazeMax = this.haze();
	}

	// Altura do chão em (x, z): o relevo e, em cima do platô, o morro do Cristo (a câmera passa por cima dos dois).
	_groundAt(x, z) {
		let h = Relief.at(x, z);
		if (typeof Corcovado !== 'undefined' && Corcovado.built) h += Corcovado.hmWorld(x, z);
		return h;
	}
	// Põe a câmera de modo que o ponto do chão (x, z) fique no centro da tela.
	_pose(x, z) {
		const cam = this.camera;
		this.focus.x = x; this.focus.z = z;
		CompassCamera.chase = this.chase;
		if (!this.tilted) { cam.position.x = x; cam.position.z = z; return; }
		const e = Math.max(2, this.tiltDeg) * Math.PI / 180, D = this.dist, yaw = this.yaw;
		CompassCamera.tiltDeg = this.tiltDeg;
		cam.rotation.set(e, yaw, this.roll);
		// (relevo: o "chão" do centro da tela está na altura do morro onde o alvo está — this.lift, suavizado em follow)
		const hd = D * Math.cos(e);
		let cx = x - hd * Math.sin(yaw), cz = z - hd * Math.cos(yaw), cy = D * Math.sin(e) + (this.lift || 0);
		// OMBRO (Config.camera.shoulder): o raio do centro da tela passa pelo ombro direito dele (o retículo fixo no centro é a mira), na
		// direção do olhar do ombro (FootCamera.aimPitch); a câmera fica `back` m atrás desse ponto. Na passagem, mistura com a órbita.
		const sh = this._sh;
		if (sh > 0) {
			const S = Config.camera.shoulder, a = this._adsK, pe = FootCamera.aimPitch * Math.PI / 180, cp = Math.cos(pe);
			const side = S.side + (S.adsSide - S.side) * a, bk = S.back + (S.adsBack - S.back) * a, sY = Math.sin(yaw), cY = Math.cos(yaw);
			const px = x + cY * side, pz = z - sY * side, py = (this.lift || 0) + S.height;
			const k = sh * sh * (3 - 2 * sh);
			cx += (px - sY * cp * bk - cx) * k; cz += (pz - cY * cp * bk - cz) * k; cy += (py + Math.sin(pe) * bk - cy) * k;
			cam.rotation.x = e + (pe - e) * k;
		}
		// NÃO ATRAVESSA PAREDE: vem para a frente do sólido entre a cabeça dele e ela (o olhar continua o mesmo)
		const k = this._collide(cx, cy, cz);
		if (k < 1) { const px = this._pivX, pz = this._pivZ, py = (this.lift || 0) + this._pivH; cx = px + (cx - px) * k; cy = py + (cy - py) * k; cz = pz + (cz - pz) * k; }
		// A câmera NÃO ENTRA no terreno nem no morro do Cristo: subindo uma encosta, o chão atrás dele fica mais alto que ela — ela sobe por
		// cima e mira para baixo, no mesmo ponto (o personagem não some atrás do morro).
		// (SUAVE: o chão é o mais alto de 3 pontos — a câmera e 0,8 m para cada lado — e o piso sobe depressa mas sem degrau e desce devagar.
		// Antes, girando na encosta, a altura do chão bem embaixo dela mudava a cada quadro e a câmera tremia, subindo e descendo.)
		if (!this.flat && typeof Relief !== 'undefined' && Relief.on) {
			const sx = Math.cos(yaw) * 0.8, sz = -Math.sin(yaw) * 0.8, dt = Math.min(0.1, this._dtCam || 0.016);
			const g = Math.max(this._groundAt(cx, cz), this._groundAt(cx + sx, cz + sz), this._groundAt(cx - sx, cz - sz)) + 1.2;
			const f = this._gFloor, near = f != null && Math.abs(g - f) < 6 && Math.hypot(cx - (this._gfx || cx), cz - (this._gfz || cz)) < 4;
			const fl = this._gFloor = !near ? g : f + (g - f) * (1 - Math.exp(-(g > f ? 14 : 4) * dt));
			this._gfx = cx; this._gfz = cz;
			const fl2 = Math.max(fl, this._groundAt(cx, cz) + 0.35);                  // (nunca dentro do morro, nem no meio da subida suave)
			if (fl2 > cy) { cy = fl2; if (!sh) cam.rotation.x = Math.atan2(cy - (this.lift || 0), Math.max(0.5, Math.hypot(cx - x, cz - z))); }
		}
		// (dentro de um interior: o TETO — Interiors.update põe this.ceil — segura a câmera embaixo do forro, mirando o mesmo ponto)
		if (this.ceil != null && !this.flat && cy > this.ceil) { cy = this.ceil; if (!sh) cam.rotation.x = Math.atan2(Math.max(0.05, cy - (this.lift || 0)), Math.max(0.5, Math.hypot(cx - x, cz - z))); }
		cam.position.set(cx, cy + this._qy, cz);
		if (this._trauma > 0) { cam.rotation.x += this._qp; cam.rotation.y += this._qw; cam.rotation.z += this._qr; }      // (o tremor de explosão: quake)
		if (this._rk) cam.rotation.x += this._rk;                                     // (o coice do tiro: recoil)
		// O "para cima" da câmera, recalculado A CADA QUADRO pelo giro de agora. O Babylon (TargetCamera) só o refaz quando rotation.z — a
		// inclinação das curvas (roll, balanço ao dirigir) — MUDA: descendo do carro com o roll voltando a 0, ele ficava preso no rumo e
		// na altura do olhar daquele instante, e quando a câmera a pé girava para outro lado a imagem inteira ficava TORTA (só se
		// endireitava dirigindo de novo, com o roll mexendo; no começo do jogo, sem roll nenhum ainda, ficava certa).
		const M = this._upM || (this._upM = new BABYLON.Matrix());
		BABYLON.Matrix.RotationYawPitchRollToRef(cam.rotation.y, cam.rotation.x, cam.rotation.z, M);
		BABYLON.Vector3.TransformNormalToRef(BABYLON.Axis.Y, M, cam.upVector);
	}

	// COLISÃO (Config.camera.chase.collide): fração (0..1] do segmento da cabeça de quem ela segue (_pivX/_pivZ/_pivH, postos por follow)
	// até a câmera (cx, cy, cz) que está livre. Os sólidos são caixas (x0..x1, z0..z1, do chão até h m): os do mapa (CityGrid — prédios,
	// muros, contêineres; os baixos, os finos e os paredões do relevo ficam de fora: o terreno é tratado em _pose) ou as paredes da sala
	// 3D. Bateu: na hora (nunca se vê através da parede); liberou: volta devagar (ease). Voando, não testa.
	_collide(cx, cy, cz) {
		const Q = Config.camera.chase.collide;
		this._collNear = 0;
		if (!Q || !Q.on || this.flat || this._pivX == null || (this.airK || 0) > 0.2) { this._coll = 1; this._collD = null; return 1; }
		const px = this._pivX, pz = this._pivZ, py = (this.lift || 0) + this._pivH, dx = cx - px, dy = cy - py, dz = cz - pz;
		const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
		if (len < 0.5) return 1;
		const inside = typeof Interiors !== 'undefined' && Interiors.active, R = typeof Relief !== 'undefined' && Relief.on && !inside;
		const list = inside ? Interiors.obstacles || [] : CityGrid.obstaclesAround((px + cx) / 2, (pz + cz) / 2, len / 2 + 1.5);
		const ray = (ox, oz) => {                                                     // (o raio da cabeça dele à câmera, deslocado de ox/oz)
			const qx = px + ox, qz = pz + oz, ex = dx, ez = dz;
			let t = 1;
			for (let i = 0; i < list.length; i++) {
				const o = list[i];
				if (o.cliff || o.bridgeRail || o.h < Q.minH || (o.x1 - o.x0 < 0.6 && o.z1 - o.z0 < 0.6)) continue;
				if (px > o.x0 && px < o.x1 && pz > o.z0 && pz < o.z1) continue;            // (ele está dentro da caixa — em cima do telhado, num vão: não conta)
				let top = o._camTop;
				if (top === undefined) top = o._camTop = (R ? Relief.at((o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2) : 0) + o.h;
				let t0 = 0, t1 = t;
				if (Math.abs(ex) < 1e-9) { if (qx <= o.x0 || qx >= o.x1) continue; }
				else { let a = (o.x0 - qx) / ex, b = (o.x1 - qx) / ex; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 >= t1) continue; }
				if (Math.abs(ez) < 1e-9) { if (qz <= o.z0 || qz >= o.z1) continue; }
				else { let a = (o.z0 - qz) / ez, b = (o.z1 - qz) / ez; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 >= t1) continue; }
				if (Math.abs(dy) < 1e-9) { if (py >= top) continue; }
				else { const c = (top - py) / dy; if (dy > 0) { if (c < t1) t1 = c; } else if (c > t0) t0 = c; if (t0 >= t1) continue; }
				if (t0 < t) t = t0;
			}
			return t;
		};
		// TRÊS RAIOS (o do meio e dois a Q.radius m para os lados): a câmera tem largura. Com um raio só, girando rente a uma quina o raio
		// entrava e saía da parede a cada quadro — a câmera vinha para perto do personagem e voltava (os "zooms" e o pisca-pisca no celular)
		const hl = Math.hypot(dx, dz) || 1, rx = (dz / hl) * (Q.radius || 0), rz = (-dx / hl) * (Q.radius || 0);
		const t = Q.radius ? Math.min(ray(0, 0), ray(rx, rz), ray(-rx, -rz)) : ray(0, 0);
		// distância livre (m), com a folga antes da parede — nunca colada na cabeça dele
		const want = t < 1 ? Math.max(0.9, Math.min(len, t * len - Q.pad)) : len, dt = Math.min(0.1, this._dtCam || 0.016);
		let d = this._collD == null ? want : this._collD;
		// (bateu: na hora — nunca se vê através da parede; a diferença pequena, até 0,8 m — a folga `pad` cobre —, desliza rápido em vez de pular)
		if (want < d - 0.02) { d = d - want < 0.8 ? Math.max(want, d + (want - d) * (1 - Math.exp(-30 * dt))) : want; if (d - want > 0.35) d = want + 0.35; this._collHold = Q.hold || 0; }
		else if ((this._collHold = (this._collHold || 0) - dt) <= 0) {
			const turning = this.lookHeld || (this._turnHold = (this._turnHold || 0) - dt) > 0;        // (girando: volta bem mais devagar)
			d += (want - d) * (1 - Math.exp(-Q.ease * (turning ? 0.35 : 1) * dt));
		}      // (liberou: espera um pouco e volta devagar — sem vai e vem)
		if (len - d < 0.02) d = len;
		this._collD = d >= len ? null : d;
		this._coll = Math.min(1, d / len);
		if (this._coll < 1) this._collNear = Math.max(0.15, d * 0.3);
		return this._coll;
	}

	// O CHÃO "À VISTA" (metades, em volta de `focus`) para o recorte, o nascimento de pessoas e carros e a janela das sombras: na 3ª pessoa,
	// até o raio da vida (o chão do alto da tela, quando ele não vai tão longe); na câmera de cima, o retângulo da tela.
	groundHalf(view = this.view, aspect = this.engine.getAspectRatio(this.camera)) {
		if (!this.tilted) return { x: view * aspect, z: view };
		const F = Math.max(24, Math.min(this._chaseFar() - 12, this._chReach || 1e9));
		return { x: F, z: F };
	}

	// Metade da altura visível de fato: o zoom do jogador × o de interiores (HouseView: 1 fora, 0,5 dentro da casa) × o automático
	// (a pé / velocidade do veículo). Nunca além de maxView: a bolha acordada do trânsito (Zones) é medida por ela.
	get view() { return Math.min(Config.camera.maxView, this.viewHalf * (this.zoomMul || 1) * (this.autoMul || 1)) * this.bounceMul; }

	// Zoom automático: aproxima-se suavemente de `goal` (multiplicador; < 1 aproxima, > 1 afasta). Afastar é um pouco mais rápido
	// que aproximar — ao acelerar a visão abre logo; ao frear ela fecha sem "respirar" a cada toque no freio.
	setAutoZoom(goal, dt, snap = false) {
		const C = Config.camera, k = goal > this.autoMul ? C.zoomOutLerp : C.zoomInLerp;
		const m = snap ? goal : this.autoMul + (goal - this.autoMul) * (1 - Math.exp(-k * dt));
		if (Math.abs(m - this.autoMul) < 1e-5) return;
		this.autoMul = m;
		this._applyFov();
	}

	// Alvo do zoom automático: a pé = footZoom; no veículo = carZoom + speedZoom × (velocidade / speedRef), até o máximo.
	static autoZoomGoal(speed = null) {
		const C = Config.camera;
		if (speed === null) return C.footZoom;
		return C.carZoom + C.speedZoom * Math.min(1, Math.max(0, speed) / C.speedRef);
	}

	setZoomMul(m) {
		if (m === this.zoomMul) return;
		this.zoomMul = m;
		this._applyFov();
	}

	// DENTRO DE UM INTERIOR 3D (world/Interiors.js) a câmera fica TRAVADA: nada de zoom (roda, teclas, pinça) nem de subir/descer o olhar
	// — a distância e a altura são as do cômodo (Interiors.CAM); só o giro de 360° em volta do personagem continua livre.
	static locked() { return typeof Interiors !== 'undefined' && Interiors.is3d; }

	static wrap(a) { a %= Math.PI * 2; return a > Math.PI ? a - Math.PI * 2 : (a < -Math.PI ? a + Math.PI * 2 : a); }

	// O jogador gira a câmera `d` rad (+ = para a direita: o que estava à direita vem para o meio). Ver o topo (GIRO 360°).
	turn(d) {
		if (!d || this.flat) return;
		this._turnHold = 0.35;                                                      // (girando: a colisão não afasta a câmera — _collide)
		const wrap = CompassCamera.wrap;
		if (this._carVeh) {                                                         // dirigindo: o giro do jogador toma a câmera de onde ela está
			if (!this.manual) { this.manual = true; this.manYaw = this.yaw; }
			this.manYaw = wrap(this.manYaw + d); this._lookIdle = 0;
		} else { this.userYaw = wrap(this.userYaw + d); this._lookIdle = 0; if (typeof FootCamera !== 'undefined' && FootCamera.on) FootCamera.yaw = this.userYaw, FootCamera.idle = 0; }
		this.yaw = wrap(this.yaw + d);
		CompassCamera.yaw = this.yaw + this.roll;                                   // (a base do andar — moveYaw — já no giro novo, sem esperar o quadro)
		this._latch = null;                                                         // (a base do andar volta a ser a da tela)
	}

	// O jogador sobe/desce o olhar (graus; + = mais de cima): a pé, a altura do olhar da FootCamera; dirigindo, um desvio do olhar padrão
	// do veículo (carPitch, entre Config.camera.carPitch.min e max) que volta sozinho junto com o giro (lookHold s sem mexer).
	pitchBy(d) {
		if (!d || this.flat || CompassCamera.locked()) return;
		if (!this._carVeh) { if (typeof FootCamera !== 'undefined' && FootCamera.on) FootCamera.tilt(d); return; }
		const P = Config.camera.carPitch || { min: -9, max: 40 };
		this.carPitch = Math.max(P.min, Math.min(P.max, (this.carPitch || 0) + d));
		this._lookIdle = 0;
	}

	// Dirigindo com a câmera tomada pelo jogador: quanto ela está girada em relação à direção atrás do veículo (rad; 0 = automática).
	get lookYaw() { return this._carVeh && this.manual ? CompassCamera.wrap(this.manYaw - this._carYaw) : 0; }

	// Volta o "cima" da tela para o norte (o botão de bússola do radar): a pé, o giro do jogador; dirigindo, devolve a câmera ao
	// automático (atrás do veículo). Suave (yawLerp).
	resetNorth() {
		if (this._carVeh) { this.manual = false; return; }
		this.userYaw = 0;
		if (typeof FootCamera !== 'undefined') FootCamera.yaw = 0;
	}

	// FICOU A PÉ (desceu, pulou ou foi arremessado do carro, da moto, do barco; saiu do helicóptero): a câmera volta ao estado de quando o
	// jogo abre — o mesmo "reset" que ela ganha ao entrar num veículo, ao contrário. Nada do veículo sobra: o rumo dele (a câmera vira, suave,
	// para o norte — Config.camera.footExitNorth — ou fica onde estava), a altura do olhar do carro (volta à padrão a pé NA HORA), o
	// balanço e a inclinação das curvas, o zoom da velocidade, a distância/altura de trás do carro, o giro tomado pelo jogador e a base
	// travada do andar.
	resetFoot() {
		const C = Config.camera, H = C.chase, wrap = CompassCamera.wrap;
		const yaw0 = C.footExitNorth ? 0 : wrap(this.yaw);
		this.userYaw = yaw0;
		if (typeof FootCamera !== 'undefined') { FootCamera.reset(yaw0); FootCamera.pitch = null; FootCamera._ease = false; }
		this._carVeh = null; this._carYaw = 0; this.manual = false; this.manYaw = 0; this._lookIdle = 0; this._latch = null; this.carPitch = 0;
		this._hPrev = null; this._yrS = 0;
		this.lead = 0; this.roll = 0; this._shake = 0; this._kx = this._kz = this._kvx = this._kvz = 0;
		this._trauma = 0; this._qp = this._qw = this._qr = this._qy = 0; this._rk = this._rkv = 0;
		const S = this._bs; S.x = S.z = S.vx = S.vz = S.r = S.vr = S.h = S.vh = S.ax = S.az = S.yr = 0; S.veh = null; this.bounceMul = 1;
		this._chFoot = true; this._chBike = false; this._chRoof = H.footRoof; this._chLen = 0; this._chS = 0;
		this.autoMul = CompassCamera.autoZoomGoal(null);
		this.resets = (this.resets || 0) + 1;
		this._applyFov();
	}

	// Acompanha o alvo (suavização independente de framerate; alta = colada). `vehicle`: dirigindo (atrás dele, girando com ele); onFoot:
	// a pé (a órbita da FootCamera; `walker` = quem anda, para o seguir devagar às costas). Sem nenhum dos dois (interior pintado,
	// decorar), só acompanha.
	follow(targetPos, dt, vehicle = null, walker = null, onFoot = false) {
		const C = Config.camera, wrap = CompassCamera.wrap;
		this._dtCam = dt;
		const vis = this._vis();                                    // (o clima ou uma nuvem mudou a visibilidade: refaz a névoa e o alcance)
		if (Math.abs(vis - (this._visL === undefined ? 1 : this._visL)) > 0.01) { this._visL = vis; this._applyFov(); }
		let goalYaw = 0;
		// a velocidade (suavizada) recua a câmera e abre o campo de visão; o veículo dá a altura (o teto) e o comprimento
		const H = C.chase, foot = !vehicle && onFoot && !this.flat;
		if (foot) {
			const wv = walker && walker.velocity, ws = wv ? Math.hypot(wv.x, wv.z) : 0;
			this._chS += (Math.min(1, ws / H.footRef) - this._chS) * (1 - Math.exp(-1.5 * dt));
			if (!this._chFoot) this._chS = 0;
			this._chFoot = true; this._chBike = false; this._chRoof = H.footRoof; this._chLen = 0;
		} else if (vehicle) this._chFoot = false;
		if (vehicle) {
			const sp = Math.min(1, Math.max(0, vehicle.speed || 0) / C.speedRef);
			this._chS += (sp - this._chS) * (1 - Math.exp(-1.5 * dt));
			this._chBike = !!vehicle.isBike;
			const G = vehicle.visual && vehicle.visual.lampGeom;                     // (van, ônibus, caminhão: a câmera sobe e recua junto)
			this._chRoof = vehicle.camRoof || (G && G.roof ? G.roof : 1.9); this._chLen = vehicle.camLen || (vehicle.visual && vehicle.visual.hl ? vehicle.visual.hl * 2 : 5.5);
		}
		// OMBRO (arma de fogo na mão a pé) e MIRA: as passagens, suaves (no veículo, fora na hora)
		const SH = C.shoulder, shWant = foot && this.shoulderOn && SH.on && typeof FootCamera !== 'undefined' && FootCamera.aim ? 1 : 0, kb = 1 - Math.exp(-SH.blend * dt);
		this._sh = vehicle ? 0 : this._sh + (shWant - this._sh) * kb;
		this._adsK = vehicle ? 0 : this._adsK + ((shWant && this.ads ? 1 : 0) - this._adsK) * kb;
		if (Math.abs(this._sh - shWant) < 0.002) this._sh = shWant;
		// quem ela segue (a colisão testa o caminho da cabeça dele até ela): a pé, a altura da cabeça; no veículo, perto do teto
		this._pivX = targetPos.x; this._pivZ = targetPos.z; this._pivH = this._chFoot ? H.collide.head : Math.max(1.2, (this._chRoof || 1.9) * 0.85);
		if (!this.flat && (vehicle || foot)) this._applyFov();
		if (vehicle) {
			const f = vehicle.fwdToRef(this._f || (this._f = new BABYLON.Vector3()));
			const h = f.x * f.x + f.z * f.z > 1e-4 ? Math.atan2(f.x, f.z) : null;
			// carSmooth: a câmera vai atrás do carro, girando com ele aos poucos — mais rápido quanto mais rápido ele anda, parado ela
			// fica (dar ré não vira a tela). Sem ele: guarda uma direção (_carYaw) e só gira em passos de 90° quando o carro se afasta
			// dela mais que carTurnTrigger (virou uma esquina, fez o retorno). Ao entrar no carro, parte da direção dele.
			if (this._carVeh !== vehicle) { this._carVeh = vehicle; this._carYaw = h != null ? h : this.yaw; this.manual = false; this._lookIdle = 0; this._hPrev = null; this._yrS = 0; this.carPitch = 0; }
			else if (h != null && C.carSmooth) {
				const k = C.carYawLerp * (1 + C.chase.yawBoost) * Math.min(1, (vehicle.speed || 0) / C.carYawSpeed);
				this._carYaw = wrap(this._carYaw + wrap(this._aimYaw(vehicle, h, dt) - this._carYaw) * (1 - Math.exp(-k * dt)));
			} else if (h != null) {
				const off = wrap(h - this._carYaw);
				if (Math.abs(off) > C.carTurnTrigger) this._carYaw = wrap(this._carYaw + Math.round(off / (Math.PI / 2)) * (Math.PI / 2));
			}
			// manual: a câmera é do jogador (parada no mundo). Só depois de soltar e de lookHold s sem mexer ela é DEVOLVIDA: a direção
			// manual anda até a de trás do veículo e, chegando, o automático assume — passagem de uma para a outra, não soma.
			this._lookIdle = this.lookHeld ? 0 : this._lookIdle + dt;
			if (this.manual && this._lookIdle > C.lookHold) {
				const off = wrap(this._carYaw - this.manYaw);
				if (Math.abs(off) < 0.01) this.manual = false;
				else this.manYaw = wrap(this.manYaw + off * (1 - Math.exp(-C.lookReturn * dt)));
			}
			// (a altura do olhar que o jogador deu volta junto, na mesma rapidez)
			if (this.carPitch && this._lookIdle > C.lookHold) { this.carPitch *= Math.exp(-C.lookReturn * dt); if (Math.abs(this.carPitch) < 0.05) this.carPitch = 0; }
			goalYaw = this.manual ? this.manYaw : this._carYaw;
		} else {
			if (this._carVeh) this.resetFoot();                                          // desceu do veículo: tudo volta ao "a pé" do começo (resetFoot)
			this._lookIdle = this.lookHeld ? 0 : this._lookIdle + dt;
			if (!this.flat && typeof FootCamera !== 'undefined' && FootCamera.on) { FootCamera.update(dt, walker, this.lookHeld); this.userYaw = FootCamera.yaw; }      // (a órbita: ver FootCamera)
			goalYaw = this.flat ? 0 : this.userYaw;
		}
		const d = wrap(goalYaw - this.yaw);
		// interiores pintados: norte em cima na hora (e, ao sair, a direção de antes na hora — atrás da transição); no resto, suave
		if (this.flat || this._wasFlat || (this._sh > 0 && !vehicle)) this.yaw = goalYaw;      // (no ombro a câmera É a mira: sem atraso)
		else this.yaw = wrap(this.yaw + d * (1 - Math.exp(-C.yawLerp * dt)));
		this._wasFlat = this.flat;
		if (Math.abs(wrap(goalYaw - this.yaw)) < 1e-4) this.yaw = goalYaw;
		const bo = this._bounce(vehicle && !vehicle.isChopper ? vehicle : null, dt);      // (avião e helicóptero: sem os trancos do asfalto)
		CompassCamera.yaw = this.yaw + this.roll;
		// O centro da tela fica _chLead m à frente de quem ela segue — no veículo, para a frente DELE, e some conforme o jogador olha em
		// volta (o giro é em torno do veículo: girando a câmera dirigindo, o carro não descreve um arco pela tela).
		const la = vehicle && this._carVeh ? this._carYaw : this.yaw, lk = vehicle && this._carVeh ? Math.max(0, Math.cos(this.lookYaw)) : 1;
		const sy = Math.sin(la), cy = Math.cos(la), L = (vehicle || foot ? this._chLead : 0) * lk * (1 - this._sh);      // (no ombro: sem adianto)
		if (!this.tilted) this.camera.upVector.set(Math.sin(this.yaw + this.roll), 0, Math.cos(this.yaw + this.roll));
		const t = 1 - Math.exp(-C.followLerp * dt);
		this.target.x += (targetPos.x + sy * L - this.target.x) * t;
		this.target.z += (targetPos.z + cy * L - this.target.z) * t;
		// RELEVO (Relief): a câmera sobe e desce com o chão sob o alvo (suave: não treme pelos degraus do mapa de alturas); o alvo leva a
		// altura junto (a janela da sombra do sol segue: GameEngine.update)
		if (typeof Relief !== 'undefined' && Relief.on && !this.flat) {
			// (+ a altura de quem ele segue acima do chão: escada, passarela e mirante do Cristo, viaduto, telhado, bondinho — footLift, posto
			// pelo Game a cada quadro: a câmera sobe junto e o mantém no mesmo lugar da tela)
			const goal = (this.under ? Relief.ground(targetPos.x, targetPos.z) : Relief.at(targetPos.x, targetPos.z)) + (this.footLift || 0);      // (under: embaixo da ponte)
			this.lift = this.lift == null || Math.abs(goal - this.lift) > 25 ? goal : this.lift + (goal - this.lift) * (1 - Math.exp(-5 * dt));      // (salto grande — teleporte: vai direto)
		} else this.lift = this.flat ? 0 : this.footLift || 0;
		this.target.y = this.lift;
		// Tremor (batidas e explosões): desloca só a câmera, não o foco, e some rápido.
		let sx = 0, sz = 0;
		if (this._shake > 0.01) {
			sx = (Math.random() - 0.5) * this._shake; sz = (Math.random() - 0.5) * this._shake;
			this._shake *= Math.exp(-7 * dt);
		} else this._shake = 0;
		// tranco direcional (shake com direção): mola amortecida de volta ao centro
		if (this._kvx || this._kvz || this._kx || this._kz) {
			const h = Math.min(dt, 1 / 30);
			this._kvx = (this._kvx || 0) + (-90 * (this._kx || 0) - 11 * this._kvx) * h; this._kx = (this._kx || 0) + this._kvx * h;
			this._kvz = (this._kvz || 0) + (-90 * (this._kz || 0) - 11 * this._kvz) * h; this._kz = (this._kz || 0) + this._kvz * h;
			if (Math.abs(this._kx) + Math.abs(this._kz) + Math.abs(this._kvx) + Math.abs(this._kvz) < 1e-3) this._kx = this._kz = this._kvx = this._kvz = 0;
			sx += this._kx || 0; sz += this._kz || 0;
		}
		// Tremor de explosão (quake): o trauma cai em linha reta e a amplitude é trauma² — o pico é forte e o fim some sem degrau
		if (this._trauma > 0) {
			const Q = CompassCamera.QUAKE, N = CompassCamera._noise;
			this._trauma = Math.max(0, this._trauma - Q.decay * dt);
			const a = this._trauma * this._trauma, t = (this._qt += dt);
			this._qp = a * Q.pitch * N(t * Q.freq); this._qw = a * Q.yaw * N(t * Q.freq * 0.87 + 17.3);
			this._qr = a * Q.roll * N(t * Q.freq * 0.71 + 41.9); this._qy = a * Q.lift * N(t * Q.freq * 1.13 + 73.1);
		} else this._qp = this._qw = this._qr = this._qy = 0;
		// coice do tiro: mola amortecida de volta ao centro (passo limitado: estável a qualquer FPS)
		if (this._rk || this._rkv) {
			const h = Math.min(dt, 1 / 30), R = CompassCamera.RECOIL;
			this._rkv += (-R.stiff * this._rk - R.damp * this._rkv) * h; this._rk += this._rkv * h;
			if (Math.abs(this._rk) + Math.abs(this._rkv) < 1e-5) this._rk = this._rkv = 0;
		}
		this._pose(this.target.x + sx + bo.x, this.target.z + sz + bo.z);
	}

	// Para onde a câmera de trás do CARRO quer olhar (carSmooth), a partir do rumo `h` do nariz:
	//   • DERRAPANDO (freio de mão, drift, rodada), olha para onde o carro VAI — a direção da velocidade — e não para onde o nariz aponta
	//     (antes ela rodava junto com o carro numa rodada e o jogador perdia a rua de vista). Chase.slipFollow = quanto vale a velocidade.
	//   • NA CURVA (com aderência), se adianta: mira o rumo de daqui a chase.lookAhead s (pelo giro atual, suavizado) — vê-se a saída
	//     da curva antes.
	_aimYaw(vehicle, h, dt) {
		const H = Config.camera.chase, wrap = CompassCamera.wrap;
		if (vehicle.isBike || vehicle.isChopper || (vehicle.spec && vehicle.spec.boat)) { this._hPrev = null; this._yrS = 0; return h; }      // (helicóptero: anda de lado — a câmera fica no nariz)
		const v = vehicle.velocity, sp = Math.hypot(v.x, v.z);
		if (sp > 4 && H.slipFollow) {
			const off = wrap(Math.atan2(v.x, v.z) - h);
			if (Math.abs(off) < 1.7) h = wrap(h + off * H.slipFollow * Math.min(1, (sp - 4) / 6));      // (de ré não: a velocidade aponta para trás)
		}
		if (this._hPrev != null && dt > 0) this._yrS = (this._yrS || 0) + (wrap(h - this._hPrev) / dt - (this._yrS || 0)) * (1 - Math.exp(-4 * dt));
		this._hPrev = h;
		const ahead = (this._yrS || 0) * (H.lookAhead || 0) * Math.min(1, sp / 10) * (1 - Math.min(1, vehicle.slide || 0));      // (derrapando, vale a velocidade, não o giro)
		return wrap(h + Math.max(-0.45, Math.min(0.45, ahead)));
	}

	// Balanço ao dirigir (ver o topo). Molas pouco amortecidas, independentes de FPS (passo limitado). Devolve o deslocamento da câmera
	// {x, z} (u) e atualiza bounceMul (pulso do zoom) e roll (inclinação). Sem veículo — ou desligado em Ajustes — tudo volta a zero.
	_bounce(vehicle, dt) {
		const B = Config.camera.bounce, S = this._bs, out = this._bo || (this._bo = { x: 0, z: 0 });
		const on = !!(vehicle && B && CompassCamera.bounceOn && dt > 0);
		let tx = 0, tz = 0, tr = 0;
		if (on) {
			const v = vehicle.velocity, f = vehicle.fwdToRef(this._bf || (this._bf = new BABYLON.Vector3())), hd = Math.atan2(f.x, f.z);
			if (S.veh === vehicle) {
				// aceleração (do chão) medida quadro a quadro, com teto: batida forte vira um solavanco, não um arremesso da câmera
				let ax = (v.x - S.pvx) / dt, az = (v.z - S.pvz) / dt;
				const al = Math.sqrt(ax * ax + az * az);
				if (al > B.maxAcc) { ax *= B.maxAcc / al; az *= B.maxAcc / al; }
				const k = 1 - Math.exp(-B.accLerp * dt);
				S.ax += (ax - S.ax) * k; S.az += (az - S.az) * k;
				let dh = hd - S.ph; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
				S.yr += (dh / dt - S.yr) * k;
			} else { S.veh = vehicle; S.ax = S.az = S.yr = 0; }
			S.pvx = v.x; S.pvz = v.z; S.ph = hd;
			tx = -S.ax * B.lag; tz = -S.az * B.lag;                                    // inércia: a câmera "fica para trás" da aceleração
			tr = Math.max(-B.rollMax, Math.min(B.rollMax, S.yr * B.roll));             // inclina junto com a curva
			const sp = Math.sqrt(v.x * v.x + v.z * v.z), fr = Math.min(1, sp / B.rumbleRef);
			S.bumpT -= dt * fr;                                                        // trancos do asfalto: mais frequentes quanto mais rápido
			if (S.bumpT <= 0) { S.bumpT = 0.5 + Math.random() * 1.4; if (sp > 4) S.vh += (0.4 + 0.6 * Math.random()) * B.bump * fr * (Math.random() < 0.5 ? -1 : 1); }
			S.t += dt;
		} else S.veh = null;
		const h = Math.min(dt, 1 / 30);
		S.vx += (B.stiff * (tx - S.x) - B.damp * S.vx) * h; S.x += S.vx * h;
		S.vz += (B.stiff * (tz - S.z) - B.damp * S.vz) * h; S.z += S.vz * h;
		S.vr += (B.stiff * (tr - S.r) - B.damp * S.vr) * h; S.r += S.vr * h;
		S.vh += (-B.hStiff * S.h - B.hDamp * S.vh) * h; S.h += S.vh * h;
		let jx = 0, jz = 0;
		if (on) {                                                                      // trepidação: senoides somadas (não um ruído por quadro)
			const v = vehicle.velocity, a = B.rumble * Math.min(1, Math.sqrt(v.x * v.x + v.z * v.z) / B.rumbleRef), t = S.t;
			jx = a * (Math.sin(t * 31.7) + 0.6 * Math.sin(t * 53.1 + 1.3)); jz = a * (Math.sin(t * 27.3 + 0.7) + 0.6 * Math.sin(t * 47.9 + 2.1));
		}
		const quiet = !on && Math.abs(S.x) + Math.abs(S.z) + Math.abs(S.r) + Math.abs(S.h) < 1e-4 && Math.abs(S.vx) + Math.abs(S.vz) + Math.abs(S.vr) + Math.abs(S.vh) < 1e-4;
		if (quiet) { S.x = S.z = S.r = S.h = S.vx = S.vz = S.vr = S.vh = 0; }
		this.roll = S.r;
		const bm = 1 + S.h;
		if (bm !== this.bounceMul) { this.bounceMul = bm; this._applyFov(); }
		out.x = S.x + jx; out.z = S.z + jz;
		return out;
	}

	// Ponto do chão (x, z) → posição na tela (0..1, y para baixo): a projeção da câmera (na de cima, sem a perspectiva — boa o bastante
	// perto do centro).
	screenUV(x, z, aspect) {
		if (this.tilted) {
			const cam = this.camera, p = BABYLON.Vector3.Project(this._uvP || (this._uvP = new BABYLON.Vector3()).set(x, typeof Relief !== 'undefined' && !this.flat ? Relief.at(x, z) : 0, z), BABYLON.Matrix.IdentityReadOnly, cam.getTransformationMatrix(), this._uvV || (this._uvV = new BABYLON.Viewport(0, 0, 1, 1)));
			return { u: p.x, v: p.y };
		}
		const dx = x - this.target.x, dz = z - this.target.z, s = Math.sin(this.yaw + this.roll), c = Math.cos(this.yaw + this.roll);
		const u = dx * c - dz * s, v = dx * s + dz * c, V = this.view;
		return { u: 0.5 + u / (2 * V * aspect), v: 0.5 - v / (2 * V) };
	}

	// Janela do mapa de sombras: em volta do centro da tela (o chão visível); na perseguição, um quadrado menor à frente do veículo —
	// o chão até a névoa inteira deixaria as sombras borradas. Devolve { focus, ground } para GameEngine.update.
	shadowWindow(vehicle) {
		const g = this.groundHalf(), k = this.chase;
		if (!(k > 0)) return { focus: this.target, ground: g };
		const H = Config.camera.chase, f = this._sf || (this._sf = new BABYLON.Vector3()), p = vehicle ? vehicle.position : this.target;
		if (vehicle) vehicle.fwdToRef(f); else f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));      // (a pé: à frente da câmera)
		const o = this._sw || (this._sw = { focus: new BABYLON.Vector3(), ground: { x: 0, z: 0 } }), a = H.shadowAhead * k;
		o.focus.set(p.x + f.x * a + (this.target.x - p.x) * (1 - k), this.lift || 0, p.z + f.z * a + (this.target.z - p.z) * (1 - k));
		o.ground.x = g.x + (H.shadowHalf - g.x) * k; o.ground.z = g.z + (H.shadowHalf - g.z) * k;
		return o;
	}

	// Balança a câmera (unidades de mundo; ~0,3 = batida, ~1,2 = explosão perto). Soma com o tremor atual.
	// (dx, dz): a direção do impacto no chão — além do tremor aleatório, a câmera dá um TRANCO nessa direção e volta ao centro por uma
	// mola amortecida (o golpe "empurra" a tela para onde a força foi).
	shake(mag, dx = 0, dz = 0) {
		this._shake = Math.min(1.6, (this._shake || 0) + mag * (dx || dz ? 0.6 : 1));
		if (mag >= 0.3 && typeof ScreenFx !== 'undefined') ScreenFx.punch(Math.min(1, mag * 0.75));      // pancada forte: as cores se separam (render/ScreenFx.js)
		const l = Math.hypot(dx, dz);
		if (l > 1e-3) { const k = Math.min(0.9, mag * 0.9) / l; this._kvx = (this._kvx || 0) + dx * k * 9; this._kvz = (this._kvz || 0) + dz * k * 9; }
	}

	// TREMOR DE EXPLOSÃO, pelo "trauma" (Eiserloh, GDC 2016 — Juicing Your Cameras With Math): cada estouro SOMA trauma (0..1, teto 1),
	// que cai em linha reta (QUAKE.decay por s); a amplitude é trauma², então perto é violento e longe só um arrepio, e o fim some liso.
	// O movimento é RUÍDO SUAVE (senoides de frequências incomensuráveis, fase sorteada no 1º impacto), não um sorteio por quadro como
	// shake(): numa câmera 3D quem vende o impacto é o GIRO — arfagem, guinada e rolagem — mais um leve sobe-e-desce. (dx, dz): a
	// direção do estouro até a câmera — dá também o tranco para longe dele (a mola de shake). Ajustes › Balanço da câmera desligado:
	// sem tremor (fica só o clarão do ScreenFx). Nada alocado: só números no objeto.
	quake(trauma, dx = 0, dz = 0) {
		if (!(trauma > 0)) return;
		if (trauma >= 0.3 && typeof ScreenFx !== 'undefined') ScreenFx.punch(Math.min(1, trauma));      // (as cores se separam: render/ScreenFx.js)
		if (!CompassCamera.bounceOn) return;
		if (!(this._trauma > 0)) this._qt = Math.random() * 100;
		this._trauma = Math.min(1, (this._trauma || 0) + trauma);
		const l = Math.hypot(dx, dz);
		if (l > 1e-3) { const k = CompassCamera.QUAKE.kick * Math.min(1, trauma) / l; this._kvx = (this._kvx || 0) + dx * k; this._kvz = (this._kvz || 0) + dz * k; }
	}
	// COICE DO TIRO (o jogador): o cano sobe — a câmera dá um tranco de arfagem para cima proporcional ao tranco da arma
	// (Config.aim.kick: AK ~1°, escopeta ~4°) e volta sozinha por uma mola; rajada soma (o cano "sobe" na rajada e desce ao soltar).
	// Ajustes › Balanço da câmera desligado: sem coice.
	recoil(kick) {
		if (!(kick > 0) || !CompassCamera.bounceOn) return;
		this._rkv -= kick * CompassCamera.RECOIL.impulse;
		if (this._rk < -CompassCamera.RECOIL.max) this._rk = -CompassCamera.RECOIL.max;
	}
	// O trauma de uma explosão de potência `power` (1 = carro) a `d` m do foco da câmera; 0 além de `R` m.
	static blastTrauma(power, d, R) { return d >= R ? 0 : Math.min(1, power * (1 - d / R) * (1 - d / R) * 1.15 + 0.08 * (1 - d / R)); }
	// Ruído suave em -1..1: duas senoides de razão irracional (não repete e não tem o degrau de um sorteio por quadro).
	static _noise(t) { return 0.62 * Math.sin(t) + 0.38 * Math.sin(t * 2.371 + 1.3); }

	// Teleporta o foco (spawn, prisão): sem deslizar pelo mapa.
	snapTo(pos) {
		this.target.x = pos.x;
		this.target.z = pos.z;
		this.lift = typeof Relief !== 'undefined' && Relief.on && !this.flat ? Relief.at(pos.x, pos.z) : 0;
		this.target.y = this.lift;
		this._pose(pos.x, pos.z);
	}

	// delta > 0 afasta (zoom out) | delta < 0 aproxima (zoom in).
	zoom(delta) {
		if (CompassCamera.locked()) return;                                         // (dentro de um interior 3D: a distância é fixa)
		this._userZoomed = true;
		this.viewHalf = BABYLON.Scalar.Clamp(this.viewHalf + delta, Config.camera.minView, Config.camera.maxView);
		this._applyFov();
	}

	// Zoom "pixel-perfect": 1 texel da arte (Config.art.ppu por unidade) = 1 pixel interno.
	// Só vale enquanto o jogador não mexeu no zoom.
	fitPixelScale(renderHeight) {
		if (this._userZoomed) return;
		this.viewHalf = BABYLON.Scalar.Clamp(renderHeight / (2 * Config.art.ppu), Config.camera.minView, Config.camera.maxView);
		this._applyFov();
	}

	// Base do ANDAR a pé (Game): a da tela, mas TRAVADA enquanto o jogador segura a mesma direção — a câmera girando sozinha para as
	// costas dele (footFollow) não muda para onde ele anda (senão segurar "direita" o faria andar em círculo). Soltou ou mudou a direção
	// (mais de ~20°), a base volta a ser a da tela de agora.
	moveBasis(axis) {
		if (Config.camera.worldMove) { this._latch = null; return this.getGroundBasis(0); }      // movimento absoluto: eixos do mapa
		const len = Math.hypot(axis.x, axis.z);
		if (len < 0.2) { this._latch = null; return this.getGroundBasis(); }
		const a = Math.atan2(axis.x, axis.z), L = this._latch;
		if (!L || Math.abs(CompassCamera.wrap(a - L.a)) > 0.35) this._latch = { a, yaw: this.yaw };
		else L.a = a;
		return this.getGroundBasis(this._latch.yaw);
	}

	// Base do direcional sem trava (rolamento, arremesso): a do mapa com Config.camera.worldMove, senão a da tela.
	inputBasis() { return this.getGroundBasis(CompassCamera.moveYaw()); }

	// Giro a somar à direção do direcional para levá-la ao mundo: 0 com o movimento absoluto (worldMove), senão o da câmera.
	static moveYaw() { return Config.camera.worldMove ? 0 : CompassCamera.yaw || 0; }

	// Base de movimento alinhada à TELA: "cima" = norte girado pelo yaw (o giro do jogador ou o do veículo).
	getGroundBasis(yaw = this.yaw) {
		const s = Math.sin(yaw), c = Math.cos(yaw);
		return {
			forward: new BABYLON.Vector3(s, 0, c),
			right: new BABYLON.Vector3(c, 0, -s),
		};
	}

	onResize() {
		this._applyFov();
	}
}

// A névoa LINEAR do jogo (mesmo include, mesmos uniformes do Babylon): com a densidade −1000 ou menos (a câmera de 3ª pessoa — _applyFog)
// ela mede a DISTÂNCIA DO OLHO em m (length(vFogDistance)), não só a profundidade: o horizonte é um círculo, não uma parede que gira
// com a câmera. O que passa de −1000 (em centésimos) é o mínimo da cor de verdade que sobra no fim da névoa (o teto: CompassCamera.haze).
// (O outro ramo — a distância até a borda da tela, com a proporção da tela na densidade — era o recorte da câmera alta 2,5D de antes;
// fica para quem ainda passa uma densidade positiva.)
CompassCamera.EDGE_FOG = `#ifdef FOG
#define FOGMODE_NONE 0.
#define FOGMODE_EXP 1.
#define FOGMODE_EXP2 2.
#define FOGMODE_LINEAR 3.
#define E 2.71828
uniform vec4 vFogInfos;
uniform vec3 vFogColor;
varying vec3 vFogDistance;
float CalcFogFactor()
{
	float fogCoeff = 1.0;
	float fogStart = vFogInfos.y;
	float fogEnd = vFogInfos.z;
	float fogDensity = vFogInfos.w;
	float keep = 0.0;
	if (FOGMODE_LINEAR == vFogInfos.x)
	{
		float edge;
		if (fogDensity < -500.0) { edge = length(vFogDistance); keep = clamp((-fogDensity - 1000.0) * 0.01, 0.0, 1.0); }      // (perseguição: a distância do olho, em m, e o teto)
		else {
			edge = max(abs(vFogDistance.x) / max(abs(fogDensity), 0.01), abs(vFogDistance.y));
			if (fogDensity < 0.0) edge /= max(vFogDistance.z, 0.01);
		}
		fogCoeff = (fogEnd - edge) / (fogEnd - fogStart);
	}
	else if (FOGMODE_EXP == vFogInfos.x) fogCoeff = 1.0 / pow(E, length(vFogDistance) * fogDensity);
	else if (FOGMODE_EXP2 == vFogInfos.x) fogCoeff = 1.0 / pow(E, length(vFogDistance) * length(vFogDistance) * fogDensity * fogDensity);
	return clamp(fogCoeff, keep, 1.0);
}
#endif
`;
CompassCamera.BJS_FOG = BABYLON.Effect.IncludesShadersStore.fogFragmentDeclaration;      // (a do Babylon: o modo compatível do core/GpuCheck.js volta a ela)
BABYLON.Effect.IncludesShadersStore.fogFragmentDeclaration = CompassCamera.EDGE_FOG;

CompassCamera.CLIP_MARGIN = 0.125;      // far clip past the fog end, as a fraction of the horizon (camera.maxZ: 1600 m -> 1800 m)
CompassCamera.tiltDeg = 12;      // quantos graus abaixo do horizonte a câmera olha agora: os desenhos em pé esticam 1/cos dela (SpriteActor.STAND_SCALE)
CompassCamera.hazeMax = 1;       // o teto da névoa agora (CompassCamera.haze — os shaders próprios: NpcArt, CarArt3D, SkyDome)
CompassCamera.chase = 0;         // 1 = a câmera de 3ª pessoa (a névoa de distância e o céu da cor do horizonte — DayNight, SkyDome); 0 = a de cima
CompassCamera.yaw = 0;      // giro atual da câmera (rad): lido pelo minimapa e por quem desenha virado para ela
CompassCamera.tilted = false;      // a câmera de 3ª pessoa agora (false = a de cima dos interiores pintados): os desenhos 2,5D ficam em pé (SpriteActor)
CompassCamera.current = null;      // the game camera (culling and batching outside the game loop read its focus and ground extent)
// The fake 2.5D of the top-down camera (drawings lying on the ground, the art seen from `tilt`): one metre of height is drawn cos(tilt)
// metres to the north, and a circle on the ground is squashed to sin(tilt). The 2.5D camera projects for real: both go away.
Object.defineProperty(CompassCamera, 'NORTH_PER_METRE', { get: () => (CompassCamera.tilted ? 0 : 0.56) });
Object.defineProperty(CompassCamera, 'GROUND_SQUASH', { get: () => (CompassCamera.tilted ? 1 : 0.83) });
CompassCamera.bounceOn = true;
// O tremor de explosão (quake): ângulos em rad e altura em m no trauma 1; freq em rad/s (~4 e ~9,5 Hz); decay = trauma por s; kick =
// velocidade inicial do tranco (m/s) para longe do estouro.
// O coice do tiro (recoil): impulse = velocidade de arfagem (rad/s) por unidade de Config.aim.kick; mola stiff/damp; max = teto (rad).
CompassCamera.RECOIL = { impulse: 9, stiff: 220, damp: 24, max: 0.12 };
CompassCamera.QUAKE = { pitch: 0.05, yaw: 0.035, roll: 0.07, lift: 0.22, freq: 26, decay: 1.25, kick: 5 };      // balanço da câmera ao dirigir (Ajustes › Balanço da câmera: PauseMenu.applySettings)
