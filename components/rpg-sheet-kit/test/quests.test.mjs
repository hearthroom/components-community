import test from 'node:test';
import assert from 'node:assert/strict';
import { createQuestLedger } from '../src/quests.mjs';

test('quest ledger tracks steps, advances automatically, and completes when all steps finish', () => {
  const ledger = createQuestLedger({
    quests: [
      {
        id: 'q1',
        title: '查明古董店地下室',
        priority: 'main',
        giver: '林掌櫃',
        steps: [
          { id: 's1', label: '找到銅鑰匙', status: 'now' },
          { id: 's2', label: '打開地下室門鎖', status: 'future' },
        ],
        countdown: { remaining: 3, total: 5, unit: '回合', onExpire: 'fail' },
      },
    ],
  });

  const a1 = ledger.advanceStep('q1');
  assert.equal(a1.ok, true);
  assert.equal(a1.completedStepId, 's1');
  assert.equal(a1.nextStepId, 's2');
  assert.equal(ledger.getQuest('q1').status, 'active');

  const a2 = ledger.advanceStep('q1');
  assert.equal(a2.ok, true);
  assert.equal(a2.questCompleted, true);
  assert.equal(ledger.getQuest('q1').status, 'completed');
});

test('countdown ticks active quests and marks expired or failed when reaching zero', () => {
  const ledger = createQuestLedger({
    quests: [
      { id: 'urgent', title: '子時前撤離碼頭', priority: 'urgent', countdown: { remaining: 2, total: 4, unit: '小時', onExpire: 'fail' } },
      { id: 'side', title: '順手買一束白菊', priority: 'side', countdown: { remaining: 1, total: 3, unit: '天', onExpire: 'expire' } },
      { id: 'done', title: '已完成委託', status: 'completed', countdown: { remaining: 1, total: 2, unit: '天', onExpire: 'fail' } },
    ],
  });

  const t1 = ledger.tickCountdown(1);
  assert.deepEqual(t1.expiredIds, ['side']);
  assert.deepEqual(t1.failedIds, []);
  assert.equal(ledger.getQuest('side').status, 'expired');
  assert.equal(ledger.getQuest('urgent').countdown.remaining, 1);
  assert.equal(ledger.getQuest('done').countdown.remaining, 1, 'completed quest countdown does not tick');

  const t2 = ledger.tickCountdown(1);
  assert.deepEqual(t2.failedIds, ['urgent']);
  assert.equal(ledger.getQuest('urgent').status, 'failed');
  assert.equal(ledger.getQuest('urgent').countdown.remaining, 0);
});

test('day-track timeline marks past, now, future nodes and serializes cleanly', () => {
  const ledger = createQuestLedger({
    timeline: {
      title: '四日守城日程',
      currentIndex: 1,
      nodes: [
        { id: 'd1', label: '第一日・佈防' },
        { id: 'd2', label: '第二日・強攻' },
        { id: 'd3', label: '第三日・夜襲' },
        { id: 'd4', label: '第四日・撤退' },
      ],
    },
  });

  const tl1 = ledger.getTimeline();
  assert.deepEqual(tl1.nodes.map((n) => n.state), ['past', 'now', 'future', 'future']);

  ledger.advanceTimeline(2);
  const tl2 = ledger.getTimeline();
  assert.equal(tl2.currentIndex, 3);
  assert.deepEqual(tl2.nodes.map((n) => n.state), ['past', 'past', 'past', 'now']);

  // Clamping at bounds
  ledger.advanceTimeline(10);
  assert.equal(ledger.getTimeline().currentIndex, 3);
  ledger.advanceTimeline(-99);
  assert.equal(ledger.getTimeline().currentIndex, 0);

  const snap = ledger.toJSON();
  const copy = createQuestLedger();
  copy.fromJSON(snap);
  assert.deepEqual(copy.toJSON(), snap);
});

test('quest ledger supports update, remove, manual step status, complete/fail, keep-on-expire, and action drafts', () => {
  const ledger = createQuestLedger(null, { locale: 'zh-Hant', autoCompleteOnLastStep: false });
  assert.equal(ledger.addQuest({
    id: 'q1',
    title: '夜探藥鋪',
    priority: 'main',
    steps: [{ id: 's1', label: '撬開後門', status: 'now' }],
    countdown: { remaining: 1, total: 2, unit: '回合', onExpire: 'keep' },
  }).ok, true);

  assert.equal(ledger.formatActionDraft('q1'), '我繼續推進「夜探藥鋪」。');
  assert.equal(ledger.updateQuest('q1', { summary: '子夜前動作' }).quest.summary, '子夜前動作');
  assert.equal(ledger.setStepStatus('q1', 's1', 'failed').quest.steps[0].status, 'failed');
  assert.equal(ledger.tickCountdown(1, 'q1').expiredIds.length, 0);
  assert.equal(ledger.getQuest('q1').status, 'active', 'onExpire keep preserves active status');

  assert.equal(ledger.completeQuest('q1').quest.status, 'completed');
  assert.equal(ledger.failQuest('q1').quest.status, 'failed');
  assert.equal(ledger.removeQuest('q1').ok, true);
  assert.equal(ledger.getQuest('q1'), null);
  assert.equal(ledger.setTimeline(null), null);

  // Invalid questId to tickCountdown must reject rather than silently tick all quests
  ledger.addQuest({ id: 'q2', title: '守夜', countdown: { remaining: 3, total: 3 } });
  const badTick = ledger.tickCountdown(1, '   ');
  assert.equal(badTick.ok, false);
  assert.equal(badTick.reason, 'invalid_id');
  assert.equal(ledger.getQuest('q2').countdown.remaining, 3);
});
