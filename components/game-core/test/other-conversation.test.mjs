// One page goes from conversation to conversation. Each keeps its game in save slots of its own,
// so paid progress in one never stands in the way of another.
import assert from 'node:assert/strict';
import test from 'node:test';
import { channelDefinition, seat } from './support/channel-game.mjs';
import { createChannelHost, withChannel } from './support/channel-sdk.mjs';
import { platform, rows, sleep, step } from './support/tabs.mjs';

const applied = [['applied', null, 2]];

for (const stream of [true, false]) {
  const on = stream ? 'on the card stream' : 'without a stream';

  /** A page that can go to any conversation. One stream each, as on the platform. */
  async function world() {
    const p = platform();
    const hosts = new Map();
    const streamOf = (id) => { if (!hosts.has(id)) hosts.set(id, createChannelHost()); return hosts.get(id); };
    const host = new Proxy({}, { get: (_, key) => streamOf(p.transcript.id)[key], set: (_, key, value) => { streamOf(p.transcript.id)[key] = value; return true; } });
    const wrap = stream ? (sdk) => withChannel(sdk, { contexts: [{ ...seat, contextBudget: 1e6 }], host }) : undefined;
    const kept = new Map();
    const open = () => p.open({ wrap });
    const page = open();
    const go = async (id, on = page) => {
      kept.set(p.transcript.id, { ...p.transcript });
      Object.assign(p.transcript, kept.get(id) ?? { id, messages: [], contexts: [] });
      on.f.emit('conversation:switch', { conversationId: id });
      await sleep(300);
    };
    return { p, page, open, go, first: p.transcript.id, g: await p.play(page, channelDefinition()) };
  }

  const plays = async (p, g, from) => {
    const sent = p.sends;
    for (const value of [from + 3, from + 6]) {
      assert.deepEqual(rows(await g.turn.run(step)), applied);
      assert.deepEqual([g.locked, g.state.value], [null, value]);
    }
    assert.equal(p.sends, sent + 2);
    assert.equal(p.ops.size, p.sends, 'nothing is sent twice');
  };

  for (const [name, save] of [['saved', (g) => g.save.checkpoint()], ['played a moment ago', () => {}]]) {
    test(`${on}: from a game ${name} to a conversation with no save: a new game plays there, and the first game plays on`, async () => {
      const { p, g, go, open, first } = await world();
      await plays(p, g, 0);
      await save(g);
      await go('other');
      assert.equal(g.save.startNew(), true);
      await plays(p, g, 0);
      assert.equal((await g.save.checkpoint()).ok, true);
      await go(first);
      assert.equal(g.state.value, 6, 'the first game as it was');
      await plays(p, g, 6);
      assert.equal((await g.save.checkpoint()).ok, true);
      await go('other');
      assert.equal(g.state.value, 6);
      await plays(p, g, 6);
      assert.equal((await g.save.checkpoint()).ok, true);
      await go(first);
      assert.equal(g.state.value, 12, 'there and back twice');
      await plays(p, g, 12);
      await go('other');
      const again = await p.play(open(), channelDefinition());
      assert.equal(again.state.value, 12, 'after a reload too');
      await plays(p, again, 12);
    });
  }

  for (const visit of [false, true]) {
    test(`${on}: another tab played this conversation on: the older tab ${visit ? 'comes back from another conversation and ' : ''}is still held, and nothing newer is lost`, async () => {
      const { p, page, g, go, open, first } = await world();
      await plays(p, g, 0);
      assert.equal((await g.save.checkpoint()).ok, true);
      const newer = open();
      const h = await p.play(newer, channelDefinition());
      if (visit) {
        await go('other');
        assert.equal(g.save.startNew(), true);
        await plays(p, g, 0);
        assert.equal((await g.save.checkpoint()).ok, true);
        await go(first);
        assert.equal(g.state.value, 6);
      }
      // The newer tab plays on and saves; the older page read its saves before that.
      await plays(p, h, 6);
      assert.equal((await h.save.checkpoint()).ok, true);
      const saved = p.saved();
      assert.equal(saved, 12);
      const sent = p.sends;
      const result = await g.turn.run(step);
      assert.deepEqual([rows(result), g.locked], [[['unknown', 'newer_progress', null]], 'newer_progress']);
      assert.equal(p.sends, sent, 'nothing is sent');
      await g.save.checkpoint().catch(() => {});
      page.f.emit('dispose');
      await sleep(50);
      assert.equal(p.saved(), saved, 'its older game is not written over the newer one');
      const again = await p.play(open(), channelDefinition());
      assert.equal(again.state.value, 12);
      await plays(p, again, 12);
    });
  }
}
