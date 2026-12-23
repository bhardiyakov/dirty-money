// The structure of the map: the shore, the two expressways, the BRT avenue, the bridges and the rural collectors.
import { street, type NeedleSpec, type RoundaboutSpec, type StreetSpec, type UTurnSpec } from './spec.ts';

export const FRAME: readonly StreetSpec[] = [
	// ---- the shore of the city: one dual avenue, returns at both ends of the bay
	street('bm', 'Av. Beira-Mar', 'coastal', '<>', [[168, 975], [168, -362]]),
	street('am', 'Av. Marítima', 'coastal', '<>', [[168, -362], [148, -460], [102, -603], [66, -691], [22, -770], [-30, -836], [-88, -888], [-158, -919], [-205, -920], [-255, -900]]),

	// ---- Contorno: two-way collector at the foot of the hills; beside the viaduct it splits into two one-way carriageways
	street('ct_n', 'Av. do Contorno', 'collector', '<>', [[168, 975], [130, 988], [80, 998], [0, 991], [-70, 984], [-110, 972], [-128, 925], [-143, 858], [-165, 798], [-164, 745], [-160, 688], [-182, 625], [-212, 560], [-228, 480], [-246, 395], [-236, 320], [-233, 262], [-250, 222], [-267, 188]]),
	street('ct_sb', 'Av. do Contorno', 'frontage', '>', [[-267, 188], [-282, 158], [-282, -232], [-267, -262]]),
	street('ct_nb', 'Av. do Contorno', 'frontage', '>', [[-267, -262], [-252, -232], [-252, 158], [-267, 188]]),
	street('ct_s', 'Av. do Contorno', 'collector', '<>', [[-267, -262], [-246, -284], [-224, -330], [-190, -395], [-152, -447], [-138, -500], [-136, -560], [-143, -640], [-151, -700], [-174, -748], [-208, -795], [-221, -845], [-231, -874], [-255, -900]]),

	// ---- Elevado da Lagoa: from the needles south of the central axis to the end of the beach, over every street in between
	street('el_in', 'Elevado da Lagoa', 'needle', '>', [[-282, -38], [-280, -52], [-271, -90], [-267, -112]]),
	street('el_out', 'Elevado da Lagoa', 'needle', '>', [[-267, -112], [-263, -90], [-254, -52], [-252, -38]]),
	street('el', 'Elevado da Lagoa', 'viaduct', '<>', [[-267, -112], [-267, -840]]),
	street('el_end', 'Elevado da Lagoa', 'expressway_end', '<>', [[-267, -840], [-264, -868], [-255, -900]]),

	// ---- Via Expressa da Lagoa (north-south): viaduct over the airport and the BRT avenues, frontage roads beside it
	street('ve_n', 'Via Expressa da Lagoa', 'expressway_end', '<>', [[-535, 200], [-535, 100]]),
	street('ve_nf', 'Via Expressa da Lagoa', 'expressway', '<>', [[-535, 100], [-535, 50]]),
	street('ve_via', 'Via Expressa da Lagoa', 'viaduct', '<>', [[-535, 50], [-535, -330]]),
	street('ve_s', 'Via Expressa da Lagoa', 'expressway', '<>', [[-535, -330], [-535, -770]]),
	street('ve_end', 'Via Expressa da Lagoa', 'expressway_end', '<>', [[-535, -770], [-536, -840]]),
	street('ve_nw', 'Via Expressa da Lagoa', 'needle', '>', [[-535, 100], [-541, 80], [-549, 52], [-550, 38]]),
	street('ve_ne', 'Via Expressa da Lagoa', 'needle', '>', [[-520, 24], [-521, 38], [-529, 66], [-535, 86]]),
	street('ve_sw', 'Via Expressa da Lagoa', 'needle', '>', [[-550, -330], [-549, -346], [-541, -382], [-535, -405]]),
	street('ve_se', 'Via Expressa da Lagoa', 'needle', '>', [[-535, -385], [-529, -363], [-521, -331], [-520, -316]]),
	street('ma_w', 'Marginal Oeste', 'frontage', '>', [[-550, 38], [-550, -330]]),
	street('ma_e', 'Marginal Leste', 'frontage', '>', [[-520, -316], [-520, 24]]),
	// access to the Lagoa (northbound side) and to Acácias (southbound side)
	street('ve_lo', 'Acesso Lagoa', 'needle', '>', [[-535, -682], [-528, -652], [-512, -622], [-491, -604]]),
	street('ve_li', 'Acesso Lagoa', 'needle', '>', [[-492, -534], [-510, -520], [-527, -490], [-535, -458]]),
	street('ve_ao', 'Acesso Acácias', 'needle', '>', [[-535, -440], [-541, -464], [-550, -495], [-551, -512]]),
	street('ma_a', 'Marginal Acácias', 'frontage', '>', [[-551, -512], [-551, -598]], { sidewalks: 'right' }),
	street('ve_ai', 'Acesso Acácias', 'needle', '>', [[-551, -598], [-550, -614], [-541, -648], [-535, -668]]),

	// ---- Avenida dos Lagos: the east-west BRT avenue of the west side
	street('brt', 'Av. dos Lagos', 'brt', '<>', [[-267, -262], [-330, -252], [-420, -241], [-520, -246], [-640, -256], [-735, -274], [-830, -270], [-915, -258], [-1000, -268], [-1083, -277], [-1160, -264], [-1226, -250]]),

	// ---- undivided avenues of the west side
	street('palm', 'Av. das Palmeiras', 'collector', '<>', [[-282, 0], [-330, -13], [-440, -30], [-520, -27], [-550, -27]], { radiusM: 90 }),
	street('aero', 'Av. do Aeroporto', 'collector', '<>', [[-550, -27], [-596, -17], [-721, -36], [-823, -21], [-907, -17], [-1014, -6], [-1124, 12], [-1213, 4]], { radiusM: 90 }),
	street('r6s', 'Av. do Meio', 'collector', '<>', [[-795, -24], [-792, -80], [-777, -180], [-785, -273]], { radiusM: 90 }),

	// ---- rural collectors (paved, undivided)
	street('r4_e', 'Rodovia Central', 'collector', '<>', [[-267, 188], [-302, 190], [-331, 192], [-364, 206], [-418, 214], [-480, 206], [-535, 200]], { radiusM: 80 }),
	street('r4_w', 'Rodovia Central', 'rural', '<>', [[-535, 200], [-580, 193], [-660, 200], [-766, 217], [-850, 205], [-928, 189], [-1010, 201], [-1091, 217], [-1139, 213], [-1179, 222]]),
	street('r1', 'Rodovia do Norte', 'rural', '<>', [[-139, 878], [-180, 884], [-347, 885], [-449, 870], [-623, 897], [-791, 868], [-965, 902], [-1075, 884], [-1158, 884], [-1176, 866]]),
	street('r2_n', 'Rodovia do Oeste', 'rural', '<>', [[-1176, 866], [-1194, 848], [-1203, 744], [-1172, 582], [-1200, 408], [-1173, 245], [-1182, 197], [-1211, 141], [-1226, 87], [-1224, 39], [-1193, -94], [-1226, -250]]),
	street('r2_s', 'Rodovia do Oeste', 'rural', '<>', [[-1226, -250], [-1196, -423], [-1213, -568], [-1212, -650], [-1185, -677]]),
	street('r3_w', 'Rodovia do Sul', 'rural', '<>', [[-1185, -677], [-1158, -704], [-1025, -715], [-888, -728], [-844, -754], [-769, -832], [-707, -861], [-652, -863], [-600, -852], [-536, -840]]),
	street('r3_e', 'Rodovia do Sul', 'collector', '<>', [[-536, -840], [-497, -850], [-453, -866], [-405, -895], [-357, -918], [-310, -916], [-255, -900]], { radiusM: 70 }),
	street('r6', 'Rodovia do Meio', 'rural', '<>', [[-779, 216], [-783, 259], [-764, 372], [-785, 534], [-757, 702], [-783, 821], [-784, 869]]),

	// ---- bridges, each one from the shore avenue to a roundabout set back from the water on the island
	street('br_n', 'Ponte Norte', 'bridge', '<>', [[168, 714], [500, 714]]),
	street('br_c', 'Ponte do Centro', 'bridge', '<>', [[168, 0], [500, 0]]),
	street('br_s', 'Ponte do Sul', 'bridge', '<>', [[91, -630], [480, -630]]),
];

export const ROUNDABOUTS: readonly RoundaboutSpec[] = [
	{ id: 'rb_norte', name: 'Praça da Enseada', at: [168, 975], ringM: 17, islandM: 12, island: 'planted' },
	{ id: 'rb_colosso', name: 'Largo do Colosso', at: [-267, 188], ringM: 19, islandM: 13.5, island: 'planted' },
	{ id: 'rb_lagos', name: 'Trevo dos Lagos', at: [-267, -262], ringM: 19, islandM: 13.5, island: 'planted' },
	{ id: 'rb_mirante', name: 'Praça do Fim da Praia', at: [-255, -900], ringM: 20, islandM: 14.5, island: 'planted' },
	{ id: 'rb_central', name: 'Trevo da Rodovia Central', at: [-535, 200], ringM: 19, islandM: 13.5, island: 'planted' },
	{ id: 'rb_sul', name: 'Trevo da Serra do Sul', at: [-536, -840], ringM: 19, islandM: 13.5, island: 'planted' },
	{ id: 'rb_oeste', name: 'Rotatória do Oeste', at: [-1226, -250], ringM: 18, islandM: 12.5, island: 'planted' },
	{ id: 'rb_ilha_n', name: 'Praça da Ponte Norte', at: [500, 714], ringM: 17, islandM: 11.5, island: 'planted' },
	{ id: 'rb_ilha_c', name: 'Praça da Ponte do Centro', at: [500, 0], ringM: 17, islandM: 11.5, island: 'planted' },
	{ id: 'rb_ilha_s', name: 'Praça da Ponte do Sul', at: [480, -630], ringM: 17, islandM: 11.5, island: 'planted' },
];

export const NEEDLES: readonly NeedleSpec[] = [
	{ street: 'el_in', kind: 'deceleration', mainline: 'ct_sb' }, { street: 'el_out', kind: 'acceleration', mainline: 'ct_nb' },
	{ street: 've_nw', kind: 'deceleration', mainline: 've_n' }, { street: 've_ne', kind: 'acceleration', mainline: 've_nf' },
	{ street: 've_sw', kind: 'acceleration', mainline: 've_s' }, { street: 've_se', kind: 'deceleration', mainline: 've_s' },
	{ street: 've_lo', kind: 'deceleration', mainline: 've_s' }, { street: 've_li', kind: 'acceleration', mainline: 've_s' },
	{ street: 've_ao', kind: 'deceleration', mainline: 've_s' }, { street: 've_ai', kind: 'acceleration', mainline: 've_s' },
];

export const UTURNS: readonly UTurnSpec[] = [
	{ street: 'bm', at: [168, 845], storageM: 24 }, { street: 'bm', at: [168, 518], storageM: 24 }, { street: 'bm', at: [168, -66], storageM: 24 }, { street: 'bm', at: [168, -335], storageM: 20 },
	{ street: 'am', at: [42, -735], storageM: 20 }, { street: 'am', at: [-66, -868], storageM: 20 },
	{ street: 'brt', at: [-460, -243], storageM: 24 }, { street: 'brt', at: [-705, -268], storageM: 24 }, { street: 'brt', at: [-920, -258], storageM: 24 }, { street: 'brt', at: [-1125, -271], storageM: 24 },
	{ street: 'lg', at: [-452, -707], storageM: 20 }, { street: 'lg', at: [-322, -478], storageM: 20 },
	{ street: 'axis', at: [-160, 0], storageM: 20 }, { street: 'axis', at: [80, 0], storageM: 18 },
];
