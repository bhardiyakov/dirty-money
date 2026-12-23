// Zona Sul: the pair parallel to the beach and its alternating cross streets; the Lagoa; the quarter between the two expressways.
import { street, type OvalSpec, type StreetSpec } from './spec.ts';

export const BEACH: readonly StreetSpec[] = [
	street('f_n', 'Av. Nossa Senhora da Costa', 'binary3', '>', [[-184, -920], [-192, -884], [-178, -851], [-131, -823], [-87, -783], [-43, -727], [-4, -657], [29, -576], [54, -500], [74, -432], [92, -346], [104, -270], [108, -210]], { radiusM: 90 }),
	street('f_s', 'R. Barata Ramos', 'binary3', '>', [[0, -210], [7, -268], [9, -335], [-6, -420], [-24, -480], [-46, -549], [-76, -623], [-108, -668], [-149, -688]], { radiusM: 90 }),
	street('f_s2', 'R. Toneleiros', 'binary2', '>', [[-60, -210], [-62, -315], [-80, -401], [-99, -466], [-112, -504], [-138, -514]], { radiusM: 90 }),
	street('f_n2', 'R. Voluntários do Sul', 'binary2', '>', [[-150, -449], [-138, -385], [-127, -300], [-120, -210]], { radiusM: 90 }),
	street('f_1', 'R. Siqueira Lemos', 'binary2', '>', [[8, -304], [98, -306], [168, -308]]),
	street('f_2', 'R. Hilário Gouveia', 'local1', '>', [[157, -418], [79, -404]]),
	street('f_3', 'R. Figueiredo Paes', 'binary2', '>', [[133, -506], [56, -484], [-22, -464]]),
	street('f_4', 'R. Paula Freire', 'local1', '>', [[37, -548], [111, -574]]),
	street('f_5', 'R. Santa Clara Nova', 'binary2', '>', [[-76, -622], [-6, -660], [64, -696]]),
	street('f_6', 'R. Constante Rocha', 'local1', '>', [[20, -772], [-43, -728]]),
	street('f_7', 'R. Bolívar Neto', 'binary2', '>', [[-30, -836], [-87, -783], [-130, -752], [-172, -742]]),
	street('f_8', 'R. Souza Leite', 'local1', '>', [[-137, -826], [-100, -896]]),
	street('f_9', 'R. Sá Ferreira Lima', 'local1', '>', [[91, -352], [8, -352], [-69, -348]]),
	street('f_10', 'R. Miguel Couto Reis', 'local1', '>', [[-136, -582], [-62, -588], [22, -594]]),
	street('f_11', 'R. Dias da Rocha', 'local1', '>', [[-61, -254], [5, -254]]),
	street('f_12', 'R. Joaquim Neves', 'local1', '>', [[-5, -416], [-84, -414]]),
	street('f_13', 'R. Garcia Pires', 'local1', '>', [[-110, -494], [-33, -508]]),
	street('f_14', 'R. Francisco Sales', 'local1', '>', [[-62, -300], [-127, -300]]),
	street('f_15', 'R. Teixeira de Melo Neto', 'local1', '>', [[-144, -642], [-86, -640]]),
	street('f_16', 'R. Maria Quintela', 'local1', '>', [[-108, -668], [-62, -753]]),
	street('f_17', 'Travessa Cristiano', 'local2', '<>', [[-206, -792], [-150, -788]], { dead: 'end' }),
];

export const LAGOA: readonly StreetSpec[] = [
	street('lg', 'Av. da Lagoa da Prata', 'lagoon', '<>', [[-306, -541], [-313, -493], [-336, -440], [-363, -409], [-387, -398], [-406, -397], [-428, -403], [-451, -421], [-475, -460], [-492, -518], [-494, -580], [-484, -651], [-463, -699], [-439, -722], [-417, -732], [-395, -733], [-373, -724], [-353, -704], [-334, -669], [-313, -583]], { loop: true, radiusM: 110 }),      // (the park of the game keeps 18 m from the water to this kerb)
	street('jb_n', 'R. do Jardim Imperial', 'collector', '<>', [[-228, -322], [-290, -316], [-350, -320], [-410, -324], [-462, -338], [-494, -372], [-506, -425], [-502, -462], [-475, -470]], { radiusM: 60 }),
	street('jb_e', 'R. Fonte da Saudade Nova', 'collector', '<>', [[-208, -358], [-230, -380], [-232, -440], [-229, -520], [-228, -610], [-236, -690], [-262, -744], [-310, -784], [-370, -804], [-430, -806], [-468, -816], [-476, -859]], { radiusM: 60 }),
	street('l_1', 'R. do Corte', 'collector', '<>', [[-436, -331], [-433, -242]]),
	street('l_2', 'R. Lineu Prado', 'local2', '<>', [[-376, -405], [-374, -321]]),
	street('l_3', 'R. Humaitá Velho', 'collector', '<>', [[-313, -612], [-228, -613], [-141, -616]]),
	street('l_4', 'R. Vinícius Prado', 'local1', '>', [[-331, -454], [-280, -446], [-228, -448]]),
	street('l_5', 'R. Joana Antunes', 'local1', '>', [[-229, -522], [-310, -522]]),
	street('l_6', 'R. Almirante Guilhobel', 'local1', '>', [[-241, -704], [-290, -706], [-338, -676]]),
	street('l_7', 'R. Frei Leandro', 'local2', '<>', [[-404, -732], [-402, -805]]),
	street('l_8', 'R. Real Grandeza Alta', 'local1', '>', [[-227, -478], [-144, -478]]),
	street('l_9', 'R. Farias de Amorim', 'local1', '>', [[-137, -552], [-229, -554]]),
	street('l_10', 'R. Visconde de Caravelas', 'local1', '>', [[-148, -668], [-234, -668]]),
	street('l_11', 'R. Maria Angélica Nova', 'local1', '>', [[-330, -319], [-334, -251]]),
	street('l_12', 'Vila Hípica', 'local2', '<>', [[-336, -794], [-334, -852]], { dead: 'end' }),
];

// Between the frontage road of the expressway and the Contorno: two short collectors, offset from each other at the avenue.
export const WEST_CENTRE: readonly StreetSpec[] = [
	street('w_c1', 'R. do Colosso', 'collector', '<>', [[-430, -29], [-427, 60], [-432, 140], [-430, 212]], { radiusM: 90 }),
	street('w_c2', 'R. das Palmeiras Altas', 'collector', '<>', [[-368, -19], [-366, -120], [-372, -200], [-372, -246]], { radiusM: 90 }),
	street('w_1', 'R. Boa Morada', 'local1', '>', [[-282, 60], [-350, 63], [-427, 62]]),
	street('w_2', 'R. Padre Honório', 'local1', '>', [[-431, 142], [-350, 141], [-282, 139]]),
	street('w_3', 'R. dos Operários', 'local1', '>', [[-352, 63], [-353, -18]]),
	street('w_4', 'Vila do Colosso', 'local2', '<>', [[-429, 96], [-488, 97]], { dead: 'end' }),
	street('w_5', 'R. Capitão Lira', 'local2', '<>', [[-428, 24], [-484, 22]], { dead: 'end' }),
	street('w_6', 'R. Bela Vista', 'local1', '>', [[-282, -112], [-366, -110]]),
	street('w_7', 'R. Coronel Batista', 'local1', '>', [[-370, -176], [-282, -178]]),
	street('w_8', 'R. das Violetas', 'local1', '>', [[-520, -96], [-440, -90], [-366, -88]]),
	street('w_9', 'R. do Coreto', 'local1', '>', [[-369, -158], [-445, -160], [-520, -166]]),
	street('w_10', 'R. Dona Zélia', 'local1', '>', [[-446, -90], [-446, -160]]),
	street('w_11', 'Vila das Palmeiras', 'local2', '<>', [[-326, -12], [-324, -70]], { dead: 'end' }),
];

export const OVALS: readonly OvalSpec[] = [
	{ street: 'o_azul', name: 'Parque do Lago Azul', center: [-1003, -138], half: [98, 70] },
	{ street: 'o_acacias', name: 'Bosque das Acácias', center: [-838, -420], half: [142, 92] },
	{ street: 'o_jatobas', name: 'Praça dos Jatobás', center: [-690, -652], half: [98, 78] },
];
