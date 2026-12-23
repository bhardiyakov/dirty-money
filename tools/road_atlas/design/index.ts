import { CENTRE, HILLSIDE, NORTH } from './city.ts';
import { FRAME, NEEDLES, ROUNDABOUTS, UTURNS } from './frame.ts';
import { ISLAND } from './island.ts';
import { BEACH, LAGOA, OVALS, WEST_CENTRE } from './south.ts';
import type { Design } from './spec.ts';
import { WEST } from './west.ts';

export const DESIGN: Design = {
	streets: [...FRAME, ...CENTRE, ...NORTH, ...HILLSIDE, ...BEACH, ...LAGOA, ...WEST_CENTRE, ...WEST, ...ISLAND],
	roundabouts: ROUNDABOUTS, ovals: OVALS, uTurns: UTURNS, needles: NEEDLES,
};
