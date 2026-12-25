// The west side: few collectors, one-way oval parks that work as long roundabouts, and cul-de-sacs instead of a grid.
import type { Point } from '../types.ts';
import { street, type StreetSpec } from './spec.ts';

// Anticlockwise oval (the traffic keeps to the right of the island).
function oval(cx: number, cz: number, a: number, b: number): Point[] {
	const out: Point[] = [];
	for (let k = 0; k < 48; k++) { const t = k / 48 * 2 * Math.PI; out.push([cx + Math.cos(t) * a, cz + Math.sin(t) * b]); }
	return out;
}

export const WEST: readonly StreetSpec[] = [
	street('o_azul', 'R. do Lago Azul', 'ring', '>', oval(-1003, -138, 98, 70), { loop: true, exact: true }),
	street('o_acacias', 'Alameda das Acácias', 'ring', '>', oval(-838, -420, 142, 92), { loop: true, exact: true }),
	street('o_jatobas', 'Alameda dos Jatobás', 'ring', '>', oval(-690, -652, 98, 78), { loop: true, exact: true }),

	// ---- Parque Industriário, between the Av. do Meio and the frontage road
	street('i_c', 'R. Industrial', 'collector', '<>', [[-784, -146], [-700, -136], [-620, -142], [-550, -140]], { radiusM: 90 }),
	street('i_1', 'R. Marquês de Souza', 'local2', '<>', [[-712, -35], [-708, -137]]),
	street('i_2', 'R. Sete Quedas', 'local2', '<>', [[-650, -140], [-654, -200], [-652, -257]]),
	street('i_3', 'Vila Operária', 'local2', '<>', [[-628, -23], [-630, -92]], { dead: 'end' }),
	street('i_4', 'R. da Padaria', 'local2', '<>', [[-745, -141], [-742, -218]], { dead: 'end' }),
	street('i_5', 'Travessa C', 'local2', '<>', [[-654, -200], [-592, -198]], { dead: 'end' }),
	street('i_6', 'Travessa D', 'local2', '<>', [[-789, -84], [-748, -84]], { dead: 'end' }),

	// ---- Lago Azul
	street('a_n', 'R. do Lago Azul', 'collector', '<>', [[-1003, -7], [-1003, -68]]),
	street('a_s', 'R. do Lago Azul', 'collector', '<>', [[-1003, -208], [-1003, -268]]),
	street('a_e', 'R. Maestro Tavares', 'collector', '<>', [[-905, -138], [-860, -122], [-792, -100]], { radiusM: 60 }),
	street('a_w', 'R. Nova Esperança', 'collector', '<>', [[-1101, -138], [-1150, -140], [-1206, -150]], { radiusM: 60 }),
	street('a_1', 'R. Tenente Moura', 'local2', '<>', [[-880, -18], [-876, -78]], { dead: 'end' }),
	street('a_2', 'R. do Cruzeiro', 'local2', '<>', [[-872, -264], [-874, -186]], { dead: 'end' }),
	street('a_3', 'R. Dr. Anísio', 'local2', '<>', [[-1152, -140], [-1150, -58]], { dead: 'end' }),
	street('a_4', 'R. das Orquídeas', 'local2', '<>', [[-1132, -139], [-1134, -216]], { dead: 'end' }),
	street('a_5', 'R. do Sabiá', 'local2', '<>', [[-779, -206], [-836, -206]], { dead: 'end' }),

	// ---- Jardim das Acácias
	street('k_c1', 'Av. das Acácias', 'collector', '<>', [[-838, -270], [-838, -328]]),
	street('k_c2', 'Av. das Acácias', 'collector', '<>', [[-752, -493], [-728, -530], [-712, -576]], { radiusM: 60 }),
	street('k_c3', 'Av. dos Jatobás', 'collector', '<>', [[-634, -588], [-606, -556], [-578, -542], [-551, -541]], { radiusM: 40 }),
	street('k_c4', 'Av. dos Jatobás', 'collector', '<>', [[-690, -730], [-688, -800], [-690, -861]], { radiusM: 90 }),
	street('k_c5', 'R. do Bosque', 'collector', '<>', [[-980, -420], [-1080, -425], [-1198, -432]], { radiusM: 90 }),
	street('k_c6', 'R. das Mangueiras', 'collector', '<>', [[-1090, -425], [-1088, -520], [-1074, -610], [-1078, -703]], { radiusM: 90 }),
	street('k_c7', 'R. São Benedito', 'collector', '<>', [[-868, -510], [-880, -590], [-890, -660], [-888, -728]], { radiusM: 90 }),
	street('k_c8', 'R. Professor Lemos', 'local2', '<>', [[-600, -252], [-602, -340], [-612, -430], [-650, -470], [-714, -464]], { radiusM: 40 }),
	street('k_1', 'R. dos Cravos', 'local2', '<>', [[-960, -262], [-964, -334]], { dead: 'end' }),
	street('k_2', 'R. Boa Vista', 'local2', '<>', [[-1080, -277], [-1084, -364]], { dead: 'end' }),
	street('k_3', 'R. do Porto Velho', 'local2', '<>', [[-1146, -429], [-1148, -344]], { dead: 'end' }),
	street('k_4', 'R. do Comércio Novo', 'local2', '<>', [[-604, -376], [-672, -374]], { dead: 'end' }),
	street('k_5', 'Condomínio das Acácias', 'local2', '<>', [[-696, -420], [-940, -420]], { dead: 'end' }),
	street('k_6', 'R. Miguel Pereira Alves', 'local2', '<>', [[-879, -584], [-996, -582]], { dead: 'end' }),
	street('k_7', 'R. João Lopes', 'local2', '<>', [[-888, -644], [-814, -642]], { dead: 'end' }),
	street('k_8', 'R. Antônio Rangel', 'local2', '<>', [[-1088, -512], [-1006, -508]], { dead: 'end' }),
	street('k_9', 'R. Santa Rosa', 'local2', '<>', [[-1076, -598], [-1152, -596]], { dead: 'end' }),
	street('k_10', 'R. Boa Esperança', 'local2', '<>', [[-688, -790], [-614, -790]], { dead: 'end' }),
	street('k_11', 'R. das Flores Altas', 'local2', '<>', [[-689, -822], [-752, -800]], { dead: 'end' }),
	street('k_12', 'R. São Jorge', 'local2', '<>', [[-1075, -652], [-992, -650]], { dead: 'end' }),
];
