// The island: a two-way road around the shore, one pair of one-way streets along the middle, two-way local streets in T.
import { street, type StreetSpec } from './spec.ts';

export const ISLAND: readonly StreetSpec[] = [
	// ---- shore road, cut at the three squares behind the bridge heads
	street('lt_a', 'Av. Litorânea', 'collector', '<>', [[500, 714], [496, 742], [466, 775], [452, 826], [477, 872], [514, 891], [550, 921], [612, 942], [660, 956], [690, 950], [734, 927], [755, 898], [772, 835], [779, 776], [762, 730], [756, 690], [764, 590], [759, 552], [770, 512], [772, 448], [787, 397], [777, 320], [754, 259], [741, 117], [765, 1], [756, -130], [776, -223], [777, -318], [791, -362], [770, -410], [759, -499], [762, -529], [780, -591], [776, -633], [743, -753], [728, -782], [662, -847], [612, -862], [570, -851], [494, -810], [470, -749], [462, -690], [462, -664], [480, -630]], { radiusM: 60 }),
	street('lt_b', 'Av. Litorânea', 'collector', '<>', [[480, -630], [462, -596], [474, -500], [471, -468], [450, -400], [446, -334], [448, -268], [457, -235], [451, -116], [468, -40], [500, 0]], { radiusM: 60 }),
	street('lt_c', 'Av. Litorânea', 'collector', '<>', [[500, 0], [480, 26], [428, 96], [424, 118], [442, 170], [456, 234], [454, 299], [428, 370], [454, 462], [440, 600], [466, 676], [500, 714]], { radiusM: 60 }),

	// ---- the pair along the middle: Estrada do Almirante (north) and Rua Formosa (south)
	street('ea', 'Estrada do Almirante', 'binary3', '>', [[604, -861], [598, -720], [594, -628], [597, -400], [600, -200], [594, 0], [587, 150], [594, 300], [600, 450], [597, 600], [594, 712], [602, 820], [622, 944]], { radiusM: 160 }),
	street('es', 'R. Formosa', 'binary2', '>', [[680, 953], [670, 850], [657, 712], [661, 600], [665, 450], [657, 300], [651, 150], [656, 0], [665, -200], [662, -400], [657, -628], [660, -760], [664, -845]], { radiusM: 160 }),
	street('av_n', 'Av. Paranaguá', 'collector', '<>', [[500, 714], [594, 712], [657, 712]]),
	street('av_c', 'Estrada do Cacique', 'collector', '<>', [[500, 0], [594, -2], [656, -2]]),
	street('av_s', 'Av. Maestro Paulo Silveira', 'collector', '<>', [[480, -630], [594, -628], [657, -628]]),

	// ---- west half: one long local street, broken at the avenues of the bridges
	street('w_n', 'R. Orestes Barbosa Lima', 'local2', '<>', [[597, 772], [548, 778], [540, 840], [552, 921]], { radiusM: 30 }),
	street('w_m', 'R. Haroldo Lopes', 'local2', '<>', [[546, 713], [532, 600], [520, 450], [514, 300], [520, 150], [534, 66], [591, 60]], { radiusM: 40 }),
	street('w_s', 'R. Haroldo Lopes', 'local2', '<>', [[556, -1], [542, -100], [528, -250], [522, -400], [536, -520], [560, -628]], { radiusM: 90 }),
	street('w_t', 'R. das Gaivotas', 'local2', '<>', [[522, -628], [526, -720], [545, -790], [536, -834]], { radiusM: 60 }),

	// ---- shore road to the long street and long street to the pair
	street('x_1', 'R. Capitão Barbosa', 'local2', '<>', [[444, 612], [534, 612]]),
	street('x_2', 'R. Cardeal Câmara', 'local2', '<>', [[453, 470], [522, 470]]),
	street('x_3', 'R. Maldonado', 'local2', '<>', [[442, 332], [515, 330]]),
	street('x_4', 'R. Aracati', 'local2', '<>', [[449, 196], [518, 196]]),
	street('x_5', 'R. da Colina', 'local2', '<>', [[538, 655], [596, 655]]),
	street('x_6', 'R. Ilha das Flores', 'local2', '<>', [[527, 540], [598, 540]]),
	street('x_7', 'R. Itaoca', 'local2', '<>', [[517, 398], [598, 398]]),
	street('x_8', 'R. Guarani', 'local2', '<>', [[516, 256], [592, 256]]),
	street('x_9', 'R. da Freguesia', 'local2', '<>', [[520, 152], [587, 150]]),
	street('x_10', 'R. Engenho Velho', 'local2', '<>', [[455, -96], [543, -96]]),
	street('x_11', 'R. dos Pracinhas', 'local2', '<>', [[456, -226], [530, -226]]),
	street('x_12', 'R. do Bananal', 'local2', '<>', [[446, -352], [524, -352]]),
	street('x_13', 'R. Coqueiral', 'local2', '<>', [[474, -486], [532, -486]]),
	street('x_14', 'R. Tauá', 'local2', '<>', [[535, -156], [600, -156]]),
	street('x_15', 'R. da Ribeira', 'local2', '<>', [[526, -290], [599, -290]]),
	street('x_16', 'R. Zumbi dos Palmares', 'local2', '<>', [[526, -432], [597, -432]]),
	street('x_17', 'R. Moneró', 'local2', '<>', [[545, -560], [595, -560]]),
	street('x_18', 'R. Jardim Atlântico', 'local2', '<>', [[463, -704], [527, -704]]),
	street('x_19', 'R. Portuguesa', 'local2', '<>', [[536, -762], [600, -762]]),
	street('x_20', 'R. das Pitangueiras', 'local2', '<>', [[454, 812], [541, 822]]),

	// ---- links between the two one-way streets: alternate directions, one block apart (the block loops)
	street('m_1', 'Travessa do Almirante', 'local1', '>', [[607, 868], [672, 866]]),
	street('m_2', 'R. Cambuí', 'local1', '>', [[660, 636], [596, 636]]),
	street('m_3', 'R. Ipiranga Velha', 'local1', '>', [[599, 508], [664, 508]]),
	street('m_4', 'R. Magno Martins', 'local1', '>', [[662, 376], [597, 376]]),
	street('m_5', 'R. Jacinto Ribeiro', 'local1', '>', [[591, 232], [654, 232]]),
	street('m_6', 'R. do Tesouro', 'local1', '>', [[653, 96], [590, 96]]),
	street('m_7', 'R. Cabo Roma', 'local1', '>', [[598, -120], [662, -120]]),
	street('m_8', 'R. Sargento Leal', 'local1', '>', [[664, -256], [599, -256]]),
	street('m_9', 'R. Abelardo Reis', 'local1', '>', [[598, -376], [662, -376]]),
	street('m_10', 'R. Engenheiro Prado', 'local1', '>', [[659, -508], [596, -508]]),
	street('m_11', 'R. da Praia Funda', 'local1', '>', [[599, -736], [659, -736]]),

	// ---- east half: two-way streets to the shore and short parallels between them
	street('e_1', 'R. Muiatuca', 'local2', '<>', [[663, 786], [720, 790], [778, 794]]),
	street('e_2', 'R. Colina do Sol', 'local2', '<>', [[661, 596], [764, 596]]),
	street('e_3', 'R. Praia da Rosa', 'local2', '<>', [[664, 470], [772, 470]]),
	street('e_4', 'R. Ibatuba', 'local2', '<>', [[660, 346], [780, 346]]),
	street('e_5', 'R. Gregório Lima', 'local2', '<>', [[652, 194], [748, 194]]),
	street('e_6', 'R. Peixoto Neto', 'local2', '<>', [[654, 52], [754, 52]]),
	street('e_7', 'R. Cumaí', 'local2', '<>', [[660, -78], [759, -78]]),
	street('e_8', 'R. Serrão Velho', 'local2', '<>', [[665, -216], [774, -216]]),
	street('e_9', 'R. Berna Alta', 'local2', '<>', [[662, -344], [785, -344]]),
	street('e_10', 'R. Haia Pequena', 'local2', '<>', [[661, -468], [763, -468]]),
	street('e_11', 'R. Pires da Mota', 'local2', '<>', [[657, -592], [779, -592]]),
	street('e_12', 'R. Domingos Mondim', 'local2', '<>', [[658, -700], [757, -700]]),
	street('e_13', 'R. Almirante Figueira', 'local2', '<>', [[714, 596], [716, 470]]),
	street('e_14', 'R. Crundiúba', 'local2', '<>', [[706, 346], [702, 194]]),
	street('e_15', 'R. Aureliano Alves', 'local2', '<>', [[708, 52], [712, -78]]),
	street('e_16', 'R. Fernandes Chaves', 'local2', '<>', [[722, -216], [724, -344]]),
	street('e_17', 'R. Eutíquio Soledade', 'local2', '<>', [[712, -468], [716, -592]]),
	street('e_18', 'Vila Naval', 'local2', '<>', [[722, 790], [724, 872]], { dead: 'end' }),
	street('e_19', 'Vila dos Pescadores', 'local2', '<>', [[708, -700], [706, -770]], { dead: 'end' }),
	street('e_20', 'R. Cachamorra', 'local2', '<>', [[657, 690], [716, 688]], { dead: 'end' }),
];
