import test from 'node:test';
import { drawMatches } from './support/wolf6-pages-drawn.mjs';

test('every page draws at nine and ten seats', () => drawMatches([9, 10]));
