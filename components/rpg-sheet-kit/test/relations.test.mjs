import test from 'node:test';
import assert from 'node:assert/strict';
import { createRelations, normalizeSegments } from '../src/relations.mjs';

test('relations tracks multiple characters and axes, clamps values, and detects band crossings', () => {
  const rel = createRelations({
    axes: [
      {
        id: 'affection',
        label: '好感',
        min: 0,
        max: 100,
        display: 'exact',
        bands: [
          { min: 0, max: 29, label: '疏離', tone: 'low' },
          { min: 30, max: 69, label: '友善', tone: 'mid' },
          { min: 70, max: 100, label: '信賴', tone: 'high' },
        ],
      },
      {
        id: 'suspicion',
        label: '戒備',
        min: 0,
        max: 100,
        display: 'band',
        bands: [
          { min: 0, max: 33, label: '毫無防備', tone: 'high' },
          { min: 34, max: 66, label: '暗中觀察', tone: 'mid' },
          { min: 67, max: 100, label: '高度警覺', tone: 'danger' },
        ],
      },
    ],
    characters: [
      { id: 'lin', name: '林掌櫃', role: '古董店老闆', values: { affection: 25, suspicion: 42 } },
    ],
  });

  assert.equal(rel.getExactValue('lin', 'affection'), 25);
  const up = rel.adjust('lin', 'affection', 10);
  assert.equal(up.ok, true);
  assert.equal(up.previous, 25);
  assert.equal(up.current, 35);
  assert.equal(up.crossedBand, true);
  assert.equal(up.previousBand, '疏離');
  assert.equal(up.currentBand, '友善');

  // Clamping and invalid inputs
  assert.equal(rel.adjust('lin', 'affection', 500).current, 100);
  assert.equal(rel.setValue('lin', 'affection', -20).current, 0);
  assert.equal(rel.setValue('lin', 'affection', Number.NaN).ok, false);
  assert.equal(rel.adjust('nobody', 'affection', 5).ok, false);
});

test('band and fuzzy display modes never leak exact numeric values in public views', () => {
  const rel = createRelations({
    axes: [
      {
        id: 'secretTrust',
        label: '暗中信任',
        min: 0,
        max: 100,
        display: 'band',
        bands: [
          { min: 0, max: 49, label: '尚未敞開心扉' },
          { min: 50, max: 100, label: '願意託付後背' },
        ],
      },
      {
        id: 'favor',
        label: '揣測聖意',
        min: 0,
        max: 100,
        display: 'fuzzy',
        fuzzRadius: 10,
      },
    ],
    characters: [
      { id: 'emperor', name: '皇帝', values: { secretTrust: 73, favor: 62 } },
      { id: 'consort', name: '貴妃', values: { secretTrust: 88, favor: 67 } },
    ],
  });

  const pubEmp = rel.getPublicView('emperor');
  const pubCon = rel.getPublicView('consort');

  const empSecret = pubEmp.axes.find((a) => a.axisId === 'secretTrust');
  const conSecret = pubCon.axes.find((a) => a.axisId === 'secretTrust');
  assert.equal('value' in empSecret, false, 'band public view must not expose exact value');
  assert.equal(empSecret.bandLabel, '願意託付後背');
  assert.equal(empSecret.visualRatio, conSecret.visualRatio, 'different exact values in same band share identical quantized ratio');

  const empFavor = pubEmp.axes.find((a) => a.axisId === 'favor');
  const conFavor = pubCon.axes.find((a) => a.axisId === 'favor');
  assert.equal('value' in empFavor, false, 'fuzzy public view must not expose exact value');
  assert.equal(empFavor.estimateMin, conFavor.estimateMin, 'values in the same fuzz bucket produce identical lower bound');
  assert.equal(empFavor.estimateMax, conFavor.estimateMax, 'values in the same fuzz bucket produce identical upper bound');
  assert.ok(empFavor.estimateMin <= 62 && empFavor.estimateMax >= 67);
  assert.equal(empFavor.visualRatio, conFavor.visualRatio, 'values in same fuzz bucket share quantized visual midpoint');
  assert.equal(empFavor.bandLabel, conFavor.bandLabel, 'values in same fuzz bucket must not leak band threshold via bandLabel');
  assert.equal(empFavor.tone, conFavor.tone, 'values in same fuzz bucket must not leak band threshold via tone');

  // Public JSON must also omit exact values for hidden axes
  const publicJson = JSON.stringify(rel.toPublicJSON());
  assert.equal(publicJson.includes('73'), false);
  assert.equal(publicJson.includes('88'), false);
  assert.equal(publicJson.includes('62'), false);
  assert.equal(publicJson.includes('67'), false);

  // Exact JSON round-trip preserves exact values for save/rewind
  const fullSnap = rel.toJSON();
  const restored = createRelations();
  restored.fromJSON(fullSnap);
  assert.equal(restored.getExactValue('emperor', 'secretTrust'), 73);
  assert.equal(restored.getExactValue('consort', 'favor'), 67);
});

test('fuzzy bucket at upper bound does not isolate exact max value and supports negative ranges', () => {
  const rel = createRelations({
    axes: [
      { id: 'favor', label: '聖意', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
      { id: 'align', label: '立場', min: -100, max: 100, display: 'fuzzy', fuzzRadius: 20 },
    ],
    characters: [
      { id: 'a', name: '甲', values: { favor: 95, align: -45 } },
      { id: 'b', name: '乙', values: { favor: 100, align: -50 } },
    ],
  });
  const aFav = rel.getPublicView('a').axes.find((x) => x.axisId === 'favor');
  const bFav = rel.getPublicView('b').axes.find((x) => x.axisId === 'favor');
  assert.equal(aFav.estimateMin, bFav.estimateMin, '95 and 100 share the same top fuzzy bucket');
  assert.equal(aFav.estimateMax, bFav.estimateMax);

  const aAlign = rel.getPublicView('a').axes.find((x) => x.axisId === 'align');
  assert.ok(aAlign.estimateMin <= -45 && aAlign.estimateMax >= -45);

  assert.equal(rel.defineAxis({ id: 'reputation', label: '聲望', min: 0, max: 50 }).ok, true);
  assert.equal(rel.setCharacter({ id: 'c', name: '丙', values: { reputation: 20 } }).ok, true);
  assert.equal(rel.removeCharacter('c').ok, true);
  assert.equal(rel.getPublicView('c'), null);

  const meters = rel.setMeters([{ id: 'm1', title: '陣營', segments: [{ label: '東', value: 1 }, { label: '西', value: 3 }] }]);
  assert.equal(meters.length, 1);
  assert.equal(meters[0].segments[1].percent, 75);

  // Non-multiple span tail merges into last bucket; defineAxis re-clamps existing character values
  const rel2 = createRelations({
    axes: [{ id: 'score', label: '分數', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 33 }],
    characters: [
      { id: 'x', name: 'X', values: { score: 90 } },
      { id: 'y', name: 'Y', values: { score: 100 } },
    ],
  });
  assert.deepEqual(rel2.getPublicView('x').axes[0], rel2.getPublicView('y').axes[0], 'tail remainder merges into last bucket');
  rel2.defineAxis({ id: 'score', label: '分數', min: 0, max: 50, display: 'exact' });
  assert.equal(rel2.getExactValue('y', 'score'), 50, 'defineAxis re-clamps existing values to tightened bounds');
});

test('normalizeSegments builds 100%-normalized crossing-meter segments and handles zeros safely', () => {
  const segs = normalizeSegments([
    { id: 'fire', label: '危機', value: 30, tone: 'danger' },
    { id: 'water', label: '僵持', value: 20, tone: 'warn' },
    { id: 'safe', label: '生路', value: 50, tone: 'positive' },
  ]);
  assert.equal(segs.length, 3);
  assert.equal(Math.round(segs.reduce((s, x) => s + x.percent, 0)), 100);
  assert.equal(segs[0].percent, 30);
  assert.equal(segs[2].percent, 50);

  const zeroSegs = normalizeSegments([
    { id: 'a', label: 'A', value: 0 },
    { id: 'b', label: 'B', value: -5 },
  ]);
  assert.equal(zeroSegs.length, 2);
  assert.equal(zeroSegs[0].percent, 50);
  assert.equal(zeroSegs[1].percent, 50);
  assert.deepEqual(normalizeSegments([]), []);
});
