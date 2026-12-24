import test from 'node:test';
import { drawMatches } from './support/wolf6-pages-drawn.mjs';

test('every page draws at eleven and twelve seats', () => drawMatches([11, 12]));
