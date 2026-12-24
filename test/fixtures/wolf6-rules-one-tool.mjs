// The rules as published before each step had its own tool: what an older save and a page still open were written by.
// Werewolf for 6 to 12 seats: the rules core. One player and up to eleven AI seats; every AI
// seat is its own context with its own memory, run through official/multi-context-table so
// each seat only ever receives what it may see. Roles, tonight's picks, potions, the guard's
// choice, unrevealed votes and the night log live in state.secret, which project() never
// exposes; the table keeps the channelled record.
// The day is a queue of plain items (campaign, announce, last words, shots, speeches, votes)
// worked through one interactive step at a time, so a restored save resumes mid-day.
// makeWolf(T) takes the table module, so the card can load it from its asset manifest.
export const ALL_SEATS = Array.from({ length: 12 }, (_, i) => `seat_${i + 1}`);
export const AI_CONTEXTS = Array.from({ length: 11 }, (_, i) => `ai_${i + 1}`);
export const SIZES = [6, 7, 8, 9, 10, 11, 12];
export const ROLES = ['wolf', 'wolfking', 'whitewolf', 'seer', 'witch', 'hunter', 'guard', 'villager'];
export const WOLF_TEAM = ['wolf', 'wolfking', 'whitewolf'];
export const GODS = ['seer', 'witch', 'hunter', 'guard'];
export const isWolf = (role) => WOLF_TEAM.includes(role);
// Preset boards by player count and level: the player picks a level, never single roles.
export const BOARDS = {
  6: { easy: { wolf: 2, seer: 1, witch: 1, villager: 2 }, standard: { wolf: 2, seer: 1, witch: 1, hunter: 1, villager: 1 } },
  7: { easy: { wolf: 2, seer: 1, witch: 1, villager: 3 }, standard: { wolf: 2, seer: 1, witch: 1, hunter: 1, villager: 2 } },
  8: { easy: { wolf: 2, seer: 1, witch: 1, hunter: 1, villager: 3 }, standard: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 2 } },
  9: { easy: { wolf: 3, seer: 1, witch: 1, villager: 4 }, standard: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 3 },
    advanced: { wolfking: 1, wolf: 2, seer: 1, witch: 1, hunter: 1, villager: 3 } },
  10: { easy: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 4 }, standard: { wolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 },
    advanced: { wolfking: 1, wolf: 2, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 3 } },
  11: { easy: { wolf: 3, seer: 1, witch: 1, hunter: 1, villager: 5 }, standard: { wolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 },
    advanced: { wolfking: 1, wolf: 2, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 } },
  12: { easy: { wolf: 4, seer: 1, witch: 1, hunter: 1, villager: 5 }, standard: { wolf: 4, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 },
    advanced: { whitewolf: 1, wolf: 3, seer: 1, witch: 1, hunter: 1, guard: 1, villager: 4 } },
};
export const LEVELS = ['easy', 'standard', 'advanced'];
export const levelsFor = (n) => LEVELS.filter((l) => BOARDS[n]?.[l]);
export const boardOf = (n, level) => BOARDS[n]?.[level] ?? BOARDS[n]?.standard ?? BOARDS[6].easy;
// Nine seats and up: a sheriff is elected on day 1, and the wolves win by clearing one side
// (all gods or all villagers). Smaller tables win by numbers.
export const hasSheriff = (n) => n >= 9;
export const edgeWin = (n) => n >= 9;
const NIGHT_ORDER = ['guard', 'wolves', 'witch', 'seer'];
/** The night steps this board calls, in order, whether or not the role is still alive. */
export function nightSteps(n, level) {
  const b = boardOf(n, level);
  return NIGHT_ORDER.filter((st) => (st === 'wolves' ? true : (b[st] ?? 0) > 0));
}
// Who sits at each seat. Each match draws one per seat, the player's seat included, so no AI
// seat can tell the human apart by name. A persona is only a voice: label is the nickname the
// player sees, play how the seat sounds. Nothing here may touch what a seat notices, trusts or
// votes: the reasoning is the same for all. The page shows its own localized names.
export const PERSONAS = {
  lawyer: { label: 'ojou', play: 'A haughty rich girl: talks down to the table and snaps back when accused.' },
  rookie: { label: 'gyaru', play: 'A bright gyaru: casual, slangy and direct.' },
  veteran: { label: 'glasses', play: 'Cool and crisp: short, orderly sentences and no small talk.' },
  streamer: { label: 'streamer', play: 'A loud, quick streamer: fast talk and the odd meme reaction.' },
  scholar: { label: 'kouhai', play: 'A deadpan junior: short flat sentences and the odd dry jab.' },
  auntie: { label: 'senpai', play: 'A gentle senior: slow, soothing sentences, even when the point is harsh.' },
  sleuth: { label: 'chuuni', play: 'A theatrical chuunibyou: dramatic words about fate and destined duels.' },
  poet: { label: 'fortune teller', play: 'A calm, eerie fortune teller: a quiet voice that likes omens and stars as figures of speech.' },
  nurse: { label: 'nurse', play: 'A soft-spoken night-shift nurse: gentle, calming words.' },
  gambler: { label: 'fox face', play: 'A fox-smiled tease: playful and teasing, with a sly grin in the words.' },
  grandpa: { label: 'sporty boy', play: 'A loud sporty boy: hot-blooded exclamations and sports talk.' },
  idol: { label: 'maid', play: 'A flawlessly polite head maid: formal words with a barb in them.' },
};
// What a wolf player's signal buttons tell the AI packmates, in the record they read.
export const SIGNALS = { lead: 'I will lead the accusations tomorrow. Back me up.', lowkey: 'Keep a low profile tomorrow. Do not defend me.' };
// playerSpeech fits a dictated paragraph; the page shows the count and refuses to send past it.
// An AI seat may say as much as the player (speech); note holds a seat's read of the table.
export const LIMITS = { speech: 500, playerSpeech: 500, note: 300, reason: 200, say: 200 };
// The table cuts any text past maxTextChars (240 by default) without an error, so it is raised to
// the longest speech. The seats' memory is the card stream, not these events: they are for the
// screen and the rules, and must hold a whole round between two AI calls, since an event evicted
// before the next call never reaches the stream.
// 40000 bytes still holds a whole day of full-length speeches and notes, and leaves the rest of
// the state room under the 64 KiB a pending turn may store.
const TABLE_LIMITS = { maxEvents: 400, maxStateBytes: 40000, maxTextChars: LIMITS.playerSpeech };
// A table keeps the limits it was made with, so a game saved before a change gets the current
// ones before the next match starts and before the player speaks.
const fitLimits = (s) => { Object.assign(s.table.limits, TABLE_LIMITS); };
// Why a seat speaks, votes or picks a seat: told to the model and shown by the page.
export const SPEAK_WHY = ['campaign', 'sheriffpk', 'day', 'pk', 'last'];
export const VOTE_WHY = ['sheriff', 'sheriffpk', 'day', 'pk'];
export const CHOOSE_WHY = ['shoot', 'badge', 'claw', 'direction'];
// Roles a speech may openly claim: the page tags the speech with it.
export const CLAIMS = ['seer', 'witch', 'hunter', 'guard', 'villager'];

const num = (id) => ALL_SEATS.indexOf(id) + 1;
const seatOf = (v) => (ALL_SEATS.includes(v) ? v : null);
// What a speech openly claims, as the page tags it: a role, and a check on another seat in play.
function claimOf(s, actor, args) {
  const role = CLAIMS.includes(args.claim) ? args.claim : null;
  const seat = seatOf(args.check);
  const check = seat && seat !== actor && s.seats.includes(seat) && ['wolf', 'good'].includes(args.result) ? seat : null;
  if (!role && !check) return null;
  return { ...(role ? { role } : {}), ...(check ? { seat: check, result: args.result } : {}) };
}
const label = (id) => `Seat ${num(id)}`;
const seatList = { enum: [...ALL_SEATS, 'none'] };

export const aliveIds = (s) => s.seats.filter((id) => !s.out.includes(id));

/** Who is asked to act now: { seat, kind, why } or null. Night answers read the secret: never show an AI seat then. */
/**
 * Which match the page's own records (notes, seat model labels) belong to: the runId the deal
 * gave the table. The table's runId moves on a load and when a match saved before the stream
 * moves its seats, but the match is the same one. null before the first deal.
 */
export function matchKey(T, s) {
  return s.match >= 1 ? T.deriveRunId(s.seed, s.match) : null;
}

export function current(s) {
  if (s.phase === 'night') return s.secret.pending.length ? { seat: s.secret.pending[0], kind: 'night', why: s.night.step } : null;
  if (s.phase !== 'day' || !s.step) return null;
  const st = s.step;
  if (st.kind === 'speak' || st.kind === 'vote') return { seat: st.order[st.at], kind: st.kind, why: st.why };
  return { seat: st.seat, kind: st.kind, why: st.why };
}

/** Seats the acting seat may pick in a choose step. */
export function chooseOptions(s, seat, why) {
  const alive = aliveIds(s);
  if (why === 'badge') return alive.filter((id) => id !== seat);
  return alive.filter((id) => id !== seat);
}

/** The move an AI seat plays when no model answer is available: legal, plain, deterministic. */
export function autoMove(s) {
  const a = current(s);
  if (!a || a.seat === s.human) return null;
  const alive = aliveIds(s);
  const role = s.secret.roles[a.seat];
  const turn = s.table.nextSeq;
  if (a.kind === 'speak') return { name: 'speak_auto', args: { speech: '', suspect: 'none', claim: 'none', check: 'none', result: 'none', explode: false, note: '' } };
  if (a.kind === 'vote') return { name: 'vote_auto', args: { target: 'none', reason: '' } };
  if (a.kind === 'choose') {
    if (a.why === 'claw') {
      const prey = chooseOptions(s, a.seat, a.why).filter((id) => !isWolf(s.secret.roles[id]));
      return { name: 'choose_auto', args: { target: prey.length ? prey[turn % prey.length] : 'none', note: '' } };
    }
    return { name: 'choose_auto', args: { target: 'none', note: '' } };
  }
  const step = s.night.step;
  if (step === 'wolves') {
    const prey = alive.filter((id) => !isWolf(s.secret.roles[id]));
    return { name: 'night_auto', args: { action: 'kill', target: prey[turn % prey.length], say: '', note: '' } };
  }
  if (step === 'seer' && role === 'seer') {
    const seen = new Set(s.secret.checks.map((c) => c.target));
    const open = alive.filter((id) => id !== a.seat && !seen.has(id));
    const pick = open.length ? open : alive.filter((id) => id !== a.seat);
    return { name: 'night_auto', args: { action: 'check', target: pick[turn % pick.length], say: '', note: '' } };
  }
  return { name: 'night_auto', args: { action: 'pass', target: 'none', say: '', note: '' } };
}

/** The player's one-line title for the match. suspect: the seat the player marked as a wolf, if any. */
export function humanTitle(s, { suspect } = {}) {
  const role = s.secret.roles[s.human];
  if (role === 'seer' && s.secret.checks.some((c) => c.night === 1 && c.wolf)) return 'firstNightCheck';
  if (isWolf(role)) return s.winner === 'wolf' ? 'wolfKing' : 'caught';
  if (suspect && isWolf(s.secret.roles[suspect])) return 'sixthSense';
  return s.winner === 'good' ? 'goodWin' : 'fooled';
}

/**
 * The AI inner line worth showing first at the end. A wolf's private thought from a day it
 * pointed the table at a good seat comes first (the two-faced moment), then any wolf's, then
 * the longest.
 */
export function bestThought(s) {
  const lines = s.table.events.filter((e) => e.kind === 'thought' && e.speaker !== s.human && e.text);
  if (!lines.length) return null;
  const wolf = (id) => isWolf(s.secret.roles[id]);
  const framed = (e) => s.table.events.some((x) => x.kind === 'speech' && x.speaker === e.speaker && x.round === e.round && x.target && !wolf(x.target));
  const score = (e) => (wolf(e.speaker) ? 1000 + (framed(e) ? 1000 : 0) : 0) + e.text.length;
  const best = lines.reduce((a, b) => (score(b) > score(a) ? b : a));
  return { seat: best.speaker, text: best.text };
}

// The tool the AI seats answer with. Seats are named the way the table record names them.
// One tool for every AI turn: a seat calls the same tool whatever the step, so the tool list at
// the head of its request never changes (the cached prefix stays) and no model can call the
// wrong one; the turn's task says which step it answers, and move checks the fields that task
// needs. The schema carries no length cap: text past a limit is cut with an ellipsis (fit),
// never refused, since a refused call stops the table.
export const TOOLS = {
  move: {
    description: 'Your answer to this turn. kind is the turn\'s task. night: action is guard (guard), kill (wolves), save, poison or pass (witch), check (seer); target is a seat or none; say is a line to your packmates (wolves only). speak: speech goes to the table; suspect is the seat you point at, or none; claim is the role your speech openly claims, true or not, or none; check and result are the seat and outcome your speech announces as a seer check, or none; explode true reveals you as a wolf and ends the day at once (wolves only). vote: target is one of candidates, or none to abstain; reason is private. choose: target is the seat for why (shoot, badge, claw), or none. note is always private.',
    schema: {
      type: 'object', additionalProperties: false, required: ['kind', 'note'],
      properties: {
        kind: { enum: ['night', 'speak', 'vote', 'choose'] },
        action: { enum: ['guard', 'kill', 'save', 'poison', 'check', 'pass'] }, target: seatList, say: { type: 'string' },
        speech: { type: 'string' }, suspect: seatList, claim: { enum: [...CLAIMS, 'none'] }, check: seatList,
        result: { enum: ['wolf', 'good', 'none'] }, explode: { type: 'boolean' },
        reason: { type: 'string' }, note: { type: 'string' },
      },
    },
  },
};
// What a seat is told when its answer must be sent again: what this task's move needs, after the
// reason when the move itself was refused. A missing call, several calls and a wrong tool name
// reach the card as one failure, so that line names none of them. game-core sends it as hgRepair
// in place of its generic line.
const TASK_MOVE = {
  night: 'This turn\'s task is night: call move once, with kind "night", action (guard, kill, save, poison, check or pass, as your role allows), target (a seat, or none) and note.',
  speak: 'This turn\'s task is speak: call move once, with kind "speak", speech (what you say to the table) and note; suspect, claim, check and result may be none.',
  vote: 'This turn\'s task is vote: call move once, with kind "vote", target (a seat from candidates, or from living when there are no candidates, or none) and note.',
  choose: 'This turn\'s task is choose: call move once, with kind "choose", target (one of options, or none) and note.',
};
export function repairLine(task, spec) {
  const refused = spec?.code === 'command_rejected' || spec?.code === 'invalid_tool_args';
  const detail = refused && typeof spec.detail === 'string' ? spec.detail.trim().slice(0, 300) : '';
  return detail ? `The last move was not accepted: ${detail} ${TASK_MOVE[task]}` : TASK_MOVE[task];
}
// The fields each task needs; the rest default to none.
const MOVE_NEEDS = { night: ['action', 'target'], speak: ['speech'], vote: ['target'], choose: ['target'] };
const MOVE_DEFAULTS = { action: 'pass', target: 'none', say: '', speech: '', suspect: 'none', claim: 'none', check: 'none', result: 'none', explode: false, reason: '', note: '' };
/** A text cut to n characters, marked with an ellipsis when it was longer. */
export function fit(text, n) {
  const chars = Array.from(String(text ?? '').trim());
  return chars.length <= n ? chars.join('') : `${chars.slice(0, n - 1).join('')}…`;
}
const fitMove = (args) => {
  const m = { ...MOVE_DEFAULTS, ...args };
  return { ...m, say: fit(m.say, LIMITS.say), speech: fit(m.speech, LIMITS.speech), reason: fit(m.reason, LIMITS.reason), note: fit(m.note, LIMITS.note) };
};
// The optional advisor: its own context, reading only what the player's seat can see.
export const ADVISOR = 'advisor';
export const ADVISOR_TOOL = {
  advise: {
    description: 'Your analysis for the player. read: the state of the table in two or three short sentences. suspects: up to three seats with a short reason each. tip: one concrete thing the player could do now.',
    schema: {
      type: 'object', additionalProperties: false, required: ['read', 'suspects', 'tip'],
      properties: {
        read: { type: 'string', maxLength: 200 },
        suspects: { type: 'array', maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['seat', 'why'],
          properties: { seat: { enum: ALL_SEATS }, why: { type: 'string', maxLength: 50 } } } },
        tip: { type: 'string', maxLength: 100 },
      },
    },
  },
};
/** What the advisor is told: only the player's own seat's view, never the hidden state. */
export function advisorVars(T, s, { tags = {}, language = 'en' } = {}) {
  const me = s.human;
  const role = s.secret.roles[me];
  const record = T.attachTable(s.table).getPrivateTranscript(me).map((e) => {
    const target = e.target ?? e.action?.target ?? null;
    return { day: e.round, phase: e.phase, channel: e.channel, from: e.speaker, kind: e.kind, ...(e.text ? { text: e.text } : {}), ...(target ? { target } : {}) };
  });
  return {
    seat: me, role, language, day: s.day, living: aliveIds(s), sheriff: s.sheriff,
    board: { players: s.seats.length, roles: boardOf(s.n, s.level), win: edgeWin(s.n) ? 'clear-one-side' : 'outnumber', sheriff: hasSheriff(s.n) },
    ...(isWolf(role) ? { packmates: s.seats.filter((id) => id !== me && isWolf(s.secret.roles[id])) } : {}),
    ...(role === 'witch' ? { potions: { ...s.secret.potions } } : {}),
    tags, record,
  };
}
const TASK_PURPOSE = { night: 'An AI seat takes its night action', speak: 'An AI seat speaks in the day', vote: 'An AI seat votes', choose: 'An AI seat picks a seat' };

// Which sections of the strategy guide in the seat prompt are this role's. The whole guide sits
// in the prompt every seat shares (fixed all match, so it is cached, and not held to the brief's
// 2048 bytes); the brief only points a seat at its own sections. The guide's source is
// cards/wolf6/docs/strategy-guide.md.
const GUIDE_SECTIONS = { wolf: ['Wolf team'], wolfking: ['Wolf team', 'Wolfking'], whitewolf: ['Wolf team', 'Whitewolf'],
  seer: ['Seer'], witch: ['Witch'], hunter: ['Hunter'], guard: ['Guard'], villager: ['Villager'] };
export function playbookFor(role) {
  const names = GUIDE_SECTIONS[role];
  return `See the ${names.join(' and ')} section${names.length > 1 ? 's' : ''} of the strategy guide.`;
}
export const guideSections = (role) => GUIDE_SECTIONS[role];

export function makeWolf(T) {
  const tableOf = (s) => T.attachTable(s.table);
  const roleAlive = (s, pred) => aliveIds(s).filter((id) => pred(s.secret.roles[id]));
  const channels = (id, role) => (isWolf(role) ? ['public', 'wolves', 'private:' + id]
    : role === 'villager' ? ['public'] : ['public', 'private:' + id]);
  const say = (t, s, phase, event) => t.pushEvent({ round: s.day, phase, speaker: 'system', kind: 'intel', ...event });
  const clockwise = (s, from, dir = 1) => {
    // Seats from `from` going round the table, `from` first.
    const n = s.seats.length;
    const i = s.seats.indexOf(from);
    return Array.from({ length: n }, (_, k) => s.seats[(((i + dir * k) % n) + n) % n]);
  };

  // ---- night
  function enterStep(s, t, step, rng) {
    s.night = { step };
    const sec = s.secret;
    if (step === 'guard') sec.pending = roleAlive(s, (r) => r === 'guard');
    else if (step === 'wolves') {
      const wolves = roleAlive(s, isWolf);
      sec.pending = [...wolves.filter((id) => id !== s.human), ...wolves.filter((id) => id === s.human)];
    } else if (step === 'seer') sec.pending = roleAlive(s, (r) => r === 'seer');
    else {
      const witch = roleAlive(s, (r) => r === 'witch')[0];
      sec.pending = witch && (sec.potions.save || sec.potions.poison) ? [witch] : [];
      if (sec.pending.length && sec.potions.save && sec.kill) {
        say(t, s, 'night', { channel: 'private:' + witch, text: `Tonight the wolves attacked ${label(sec.kill)}.`, action: { kind: 'victim', target: sec.kill } });
      }
    }
    if (!sec.pending.length) nextStep(s, t, rng);
  }

  function nextStep(s, t, rng) {
    const order = nightSteps(s.n, s.level);
    const i = order.indexOf(s.night.step);
    if (s.night.step === 'wolves') {
      const sec = s.secret;
      const humanPick = sec.picks[s.human];
      let kill = humanPick ?? null;
      if (!kill) {
        const tally = {};
        for (const id of Object.keys(sec.picks)) if (sec.picks[id]) tally[sec.picks[id]] = (tally[sec.picks[id]] || 0) + 1;
        const top = Math.max(0, ...Object.values(tally));
        kill = Object.values(sec.picks).find((v) => v && tally[v] === top) ?? null;
      }
      sec.kill = kill;
      if (sec.kill) say(t, s, 'night', { channel: 'wolves', text: `The pack attacks ${label(sec.kill)} tonight.`, action: { kind: 'attack', target: sec.kill } });
    }
    if (i + 1 < order.length) enterStep(s, t, order[i + 1], rng);
    else dawn(s, t, rng);
  }

  function startNight(s, t, rng) {
    s.phase = 'night';
    s.step = null;
    s.queue = [];
    Object.assign(s.secret, { pending: [], picks: {}, kill: null, saved: false, poisoned: null, guarded: null });
    say(t, s, 'night', { channel: 'public', text: `Night ${s.day} falls.`, action: { kind: 'night' } });
    enterStep(s, t, nightSteps(s.n, s.level)[0], rng);
  }

  function win(s) {
    const alive = aliveIds(s);
    const roles = s.secret.roles;
    const wolves = alive.filter((id) => isWolf(roles[id])).length;
    if (wolves === 0) return 'good';
    if (edgeWin(s.n)) {
      const gods = alive.filter((id) => GODS.includes(roles[id])).length;
      const folk = alive.filter((id) => roles[id] === 'villager').length;
      return gods === 0 || folk === 0 ? 'wolf' : null;
    }
    return wolves >= alive.length - wolves ? 'wolf' : null;
  }
  function finishIfWon(s, t) {
    const w = win(s);
    if (!w) return false;
    s.phase = 'end';
    s.winner = w;
    s.revealed = { ...s.secret.roles };
    s.log = s.secret.log.map((x) => ({ ...x }));
    s.night = null;
    s.step = null;
    s.queue = [];
    say(t, s, 'end', { channel: 'public', text: w === 'good' ? 'The village wins.' : 'The wolves win.', action: { kind: 'end' } });
    return true;
  }

  function dawn(s, t, rng) {
    const sec = s.secret;
    const died = [];
    if (sec.kill) {
      const shields = (sec.saved ? 1 : 0) + (sec.guarded === sec.kill ? 1 : 0);
      // Attacked and poisoned the same night counts as poisoned: no shot.
      if (shields !== 1) died.push({ seat: sec.kill, how: sec.poisoned === sec.kill ? 'poison' : 'night' });
    }
    if (sec.poisoned && !died.some((d) => d.seat === sec.poisoned)) died.push({ seat: sec.poisoned, how: 'poison' });
    died.sort((a, b) => num(a.seat) - num(b.seat));
    const check = sec.checks.find((c) => c.night === s.day);
    sec.log.push({ night: s.day, guard: sec.guarded, kill: sec.kill, saved: sec.saved, poison: sec.poisoned,
      check: check ? { seer: check.seer, target: check.target, wolf: check.wolf } : null, died: died.map((d) => d.seat) });
    sec.lastGuard = sec.guarded;
    sec.dawn = died;
    sec.pending = [];
    s.night = null;
    s.phase = 'day';
    s.step = null;
    s.queue = s.day === 1 && hasSheriff(s.n) ? [{ do: 'campaign' }, { do: 'announce', talk: true }] : [{ do: 'announce', talk: true }];
    go(s, t, rng);
  }

  // ---- the day: work the queue until a step needs a seat
  function dying(s, seat, how, last) {
    const role = s.secret.roles[seat];
    const items = [];
    if (last) items.push({ do: 'speak', why: 'last', order: [seat] });
    if ((role === 'hunter' || role === 'wolfking') && how !== 'poison' && how !== 'explode') items.push({ do: 'choose', why: 'shoot', seat });
    if (how === 'explode' && role === 'whitewolf') items.push({ do: 'choose', why: 'claw', seat });
    if (s.sheriff === seat) items.push({ do: 'choose', why: 'badge', seat });
    items.push({ do: 'bury', seat });
    return items;
  }
  function kill(s, t, seat, how) {
    if (s.out.includes(seat)) return;
    s.out.push(seat);
    // Public cause only: a poisoning reads as a night death, so nobody learns the witch acted.
    s.deaths.push({ seat, day: s.day, how: how === 'poison' ? 'night' : how });
  }

  // One short public line per finished day: who led, who pointed at whom, the votes and who
  // went out. The table drops its oldest events once it nears the save budget; the recaps are
  // newer, so a long match keeps the skeleton of its early days in every seat's record.
  function recap(s, t) {
    const day = s.day;
    const ev = s.table.events.filter((e) => e.round === day);
    const points = ev.filter((e) => e.kind === 'speech' && e.target && e.phase === 'day').map((e) => `${num(e.speaker)}>${num(e.target)}`);
    const votes = t.getVotes(day).filter((v) => v.phase === 'day' || v.phase === 'pk').map((v) => `${num(v.voter)}>${v.target ? num(v.target) : '-'}`);
    const out = s.deaths.filter((d) => d.day === day).map((d) => `Seat ${num(d.seat)} (${d.how})`);
    const parts = [`Day ${day} recap.`, s.sheriff ? `Sheriff: Seat ${num(s.sheriff)}.` : '', points.length ? `Pointed: ${points.join(' ')}.` : '',
      votes.length ? `Votes: ${votes.join(' ')}.` : '', `Out: ${out.length ? out.join(', ') : 'nobody'}.`].filter(Boolean);
    say(t, s, 'recap', { channel: 'public', text: parts.join(' '), action: { kind: 'recap' } });
  }

  function go(s, t, rng) {
    while (s.phase === 'day' && !s.step) {
      // The win is judged once a death has played out: last words, a shot and the badge first.
      const next = s.queue[0];
      const dyingNow = next && (next.do === 'bury' || next.do === 'choose' || (next.do === 'speak' && next.why === 'last'));
      if (!dyingNow && finishIfWon(s, t)) return;
      const item = s.queue.shift();
      if (!item) { recap(s, t); s.day++; startNight(s, t, rng); return; }
      enter(s, t, item, rng);
    }
  }

  function enter(s, t, item, rng) {
    const alive = aliveIds(s);
    switch (item.do) {
      case 'campaign': {
        // AI seats decide by rule: the seer always runs, one wolf may run as a fake, others sometimes.
        const cands = [];
        let fakeWolf = false;
        for (const id of alive) {
          if (id === s.human) continue;
          const r = s.secret.roles[id];
          if (r === 'seer') cands.push(id);
          else if (isWolf(r) && !fakeWolf && rng.int(2) === 0) { cands.push(id); fakeWolf = true; }
          else if (!isWolf(r) && rng.int(10) < 3) cands.push(id);
        }
        s.campaign = { cands };
        s.step = { kind: 'run', seat: s.human, why: 'campaign' };
        if (s.out.includes(s.human)) { s.step = null; s.queue.unshift({ do: 'campaignTalk' }); }
        return;
      }
      case 'campaignTalk': {
        const cands = s.campaign.cands.filter((id) => alive.includes(id));
        if (!cands.length || cands.length === alive.length) {
          s.badgeLost = true;
          say(t, s, 'campaign', { channel: 'public', text: 'Nobody can be elected: the badge is lost.', action: { kind: 'badge-lost' } });
          return;
        }
        const start = cands[rng.int(cands.length)];
        const order = clockwise(s, start).filter((id) => cands.includes(id));
        say(t, s, 'campaign', { channel: 'public', text: `Running for sheriff: ${cands.map(label).join(', ')}.`, action: { kind: 'campaign', meta: { cands: cands.map(num) } } });
        s.queue.unshift({ do: 'speak', why: 'campaign', order }, { do: 'vote', why: 'sheriff', cands, voters: alive.filter((id) => !cands.includes(id)) });
        return;
      }
      case 'announce': {
        const died = (s.secret.dawn ?? []).filter((d) => !s.out.includes(d.seat));
        s.secret.dawn = [];
        for (const d of died) kill(s, t, d.seat, d.how);
        say(t, s, 'dawn', { channel: 'public', text: died.length ? `Day ${s.day} breaks. Out in the night: ${died.map((d) => label(d.seat)).join(', ')}.` : `Day ${s.day} breaks. Nobody died.`,
          action: { kind: 'dawn', meta: { out: died.map((d) => num(d.seat)) } } });
        s.lastNight = died.map((d) => d.seat);
        const items = died.flatMap((d) => dying(s, d.seat, d.how, s.day === 1));
        s.queue.unshift(...items, ...(item.talk ? [{ do: 'talk' }] : []));
        return;
      }
      case 'talk': {
        if (s.sheriff && alive.includes(s.sheriff)) {
          if (s.sheriff === s.human) { s.step = { kind: 'choose', why: 'direction', seat: s.human }; return; }
          s.queue.unshift({ do: 'talkFrom', dir: rng.int(2) ? 1 : -1 });
          return;
        }
        s.queue.unshift({ do: 'talkFrom', dir: 1 });
        return;
      }
      case 'talkFrom': {
        let order;
        if (s.sheriff && alive.includes(s.sheriff)) {
          order = clockwise(s, s.sheriff, item.dir).slice(1).filter((id) => alive.includes(id));
          order.push(s.sheriff);
        } else {
          const dead = (s.lastNight ?? []).slice().sort((a, b) => num(a) - num(b))[0];
          const from = dead ? clockwise(s, dead).slice(1).find((id) => alive.includes(id)) : alive[rng.int(alive.length)];
          order = clockwise(s, from).filter((id) => alive.includes(id));
        }
        s.queue.unshift({ do: 'speak', why: 'day', order }, { do: 'vote', why: 'day' });
        return;
      }
      case 'speak': {
        const order = item.why === 'last' ? item.order : item.order.filter((id) => alive.includes(id));
        if (!order.length) return;
        s.step = { kind: 'speak', why: item.why, order, at: 0 };
        return;
      }
      case 'vote': {
        const voters = (item.voters ?? alive).filter((id) => alive.includes(id));
        const cands = (item.cands ?? alive).filter((id) => alive.includes(id));
        if (!voters.length || !cands.length) return;
        s.step = { kind: 'vote', why: item.why, order: voters, at: 0, cands };
        s.voted = [];
        s.secret.votes = {};
        say(t, s, 'vote', { channel: 'public', text: `Day ${s.day}: time to vote (${item.why}).`, action: { kind: 'vote-open', meta: { why: item.why } } });
        return;
      }
      case 'choose': {
        if (item.why !== 'badge' && item.why !== 'claw' && !chooseOptions(s, item.seat, item.why).length) return;
        s.step = { kind: 'choose', why: item.why, seat: item.seat };
        return;
      }
      case 'bury':
        if (t.getSeat(item.seat)?.alive) t.eliminateSeat(item.seat);
        return;
      default:
    }
  }

  function tally(s, t, rng) {
    const sec = s.secret;
    const st = s.step;
    const count = {};
    const weighted = st.why === 'day' || st.why === 'pk';
    for (const voter of st.order) {
      const v = sec.votes[voter];
      t.recordVote({ round: s.day, phase: st.why, voter, target: v.target, privateReason: v.reason || undefined });
      if (v.target) count[v.target] = (count[v.target] || 0) + (weighted && voter === s.sheriff ? 3 : 2);
    }
    const top = Math.max(0, ...Object.values(count));
    const leaders = Object.keys(count).filter((id) => count[id] === top);
    const out = top > 0 && leaders.length === 1 ? leaders[0] : null;
    s.votes.push({ day: s.day, why: st.why, ballots: st.order.map((v) => [num(v), sec.votes[v].target ? num(sec.votes[v].target) : 0]),
      out: out ? num(out) : 0 });
    s.step = null;
    s.voted = [];
    sec.votes = {};
    const tied = top > 0 && leaders.length > 1 ? leaders.sort((a, b) => num(a) - num(b)) : [];
    if (st.why === 'sheriff' || st.why === 'sheriffpk') {
      if (out) {
        s.sheriff = out;
        say(t, s, 'sheriff', { channel: 'public', text: `${label(out)} is elected sheriff.`, action: { kind: 'sheriff', target: out, meta: { why: st.why } } });
      } else if (st.why === 'sheriff' && tied.length) {
        say(t, s, 'sheriff', { channel: 'public', text: `Tie for sheriff: ${tied.map(label).join(', ')} speak again.`, action: { kind: 'tie', meta: { why: st.why, tied: tied.map(num) } } });
        s.queue.unshift({ do: 'speak', why: 'sheriffpk', order: tied }, { do: 'vote', why: 'sheriffpk', cands: tied, voters: st.order });
      } else {
        s.badgeLost = true;
        say(t, s, 'sheriff', { channel: 'public', text: 'No sheriff is elected: the badge is lost.', action: { kind: 'badge-lost', meta: { why: st.why } } });
      }
    } else if (out) {
      kill(s, t, out, 'vote');
      say(t, s, 'vote', { channel: 'public', text: `${label(out)} is voted out.`, action: { kind: 'exile', target: out, meta: { why: st.why } } });
      s.queue = dying(s, out, 'vote', true);
    } else if (st.why === 'day' && tied.length) {
      say(t, s, 'vote', { channel: 'public', text: `Tie: ${tied.map(label).join(', ')} speak again, the others vote again.`, action: { kind: 'tie', meta: { why: st.why, tied: tied.map(num) } } });
      const others = aliveIds(s).filter((id) => !tied.includes(id));
      s.queue = [{ do: 'speak', why: 'pk', order: tied }, { do: 'vote', why: 'pk', cands: tied, voters: others.length ? others : aliveIds(s) }];
    } else {
      say(t, s, 'vote', { channel: 'public', text: 'The vote is tied. Nobody is out.', action: { kind: 'exile', target: null, meta: { why: st.why } } });
      s.queue = [];
    }
    go(s, t, rng);
  }

  // ---- the moves, shared by the player, a model answer and a fallback
  function nightMove(s, t, actor, use, target, rng, strict, line) {
    const sec = s.secret;
    const alive = aliveIds(s);
    const step = s.night.step;
    const fix = (allowed, opts = {}) => (strict ? (allowed.includes(target) ? target : undefined) : T.validateSeatTarget(target, allowed, { rng, ...opts }).target);
    if (step === 'guard') {
      const allowed = alive.filter((id) => id !== sec.lastGuard);
      const pick = target === null ? null : fix(allowed, { allowAbstain: true, fallback: 'abstain' });
      if (pick === undefined) return 'Pick a living seat you did not guard last night';
      sec.guarded = pick ?? null;
    } else if (step === 'wolves') {
      const pick = fix(alive.filter((id) => !isWolf(sec.roles[id])));
      if (pick === undefined) return 'Pick a seat that is not a wolf';
      sec.picks[actor] = pick;
      const packSize = roleAlive(s, isWolf).length;
      if (line && packSize > 1) t.pushEvent({ round: s.day, phase: 'night', channel: 'wolves', speaker: actor, kind: 'chat', text: line });
      if (actor !== s.human || packSize > 1) {
        t.pushEvent({ round: s.day, phase: 'night', channel: 'wolves', speaker: actor, kind: 'pick', text: `${label(actor)} wants ${label(pick)}.`, action: { kind: 'pick', target: pick } });
      }
    } else if (step === 'seer') {
      const pick = fix(alive.filter((id) => id !== actor));
      if (pick === undefined) return 'Pick another living seat';
      const wolf = isWolf(sec.roles[pick]);
      sec.checks.push({ night: s.day, seer: actor, target: pick, wolf });
      say(t, s, 'night', { channel: 'private:' + actor, text: `${label(pick)} is ${wolf ? 'a wolf' : 'good'}.`, target: pick,
        action: { kind: 'check', target: pick, meta: { result: wolf ? 'wolf' : 'good' } } });
    } else {
      // The witch may save herself only on the first night, and uses one potion a night.
      const canSave = sec.potions.save && sec.kill && (sec.kill !== actor || s.day === 1);
      if (use === 'save') {
        if (!canSave) { if (strict) return 'No save is possible'; }
        else { sec.saved = true; sec.potions.save = false; }
      } else if (use === 'poison') {
        const pick = sec.potions.poison ? fix(alive.filter((id) => id !== actor), { allowAbstain: true, fallback: 'abstain' }) : undefined;
        if (pick === undefined || pick === null) { if (strict) return 'No poison is possible'; }
        else { sec.poisoned = pick; sec.potions.poison = false; }
      }
    }
    return null;
  }
  // Votes and the pack's picks run as one plan of consecutive AI seats (fewer save writes than
  // one turn each): after an AI seat answers, the next AI seat in the same round is bound here.
  const batched = (s, a) => a && a.seat !== s.human && (a.kind === 'vote' || (a.kind === 'night' && s.night.step === 'wolves'));
  function bindNext(s, t) {
    const a = current(s);
    if (batched(s, a) && !s.table.activeSeat) t.beginSeatTurn(a.seat);
  }
  const afterNightMove = (s, t, rng) => {
    const step = s.night.step;
    s.secret.pending.shift();
    if (!s.secret.pending.length) nextStep(s, t, rng);
    else if (s.night?.step === step) bindNext(s, t);
  };

  // claim: { role, seat, result } the speech announces, kept for the page's tags only.
  function speakMove(s, t, actor, text, suspect, note, fallback = false, claim = null) {
    const why = s.step.why;
    t.pushEvent({
      round: s.day, phase: why, channel: 'public', speaker: actor, kind: text ? 'speech' : 'pass', text,
      target: suspect && aliveIds(s).includes(suspect) ? suspect : null,
      ...(fallback ? { action: { kind: 'auto' } } : text && claim ? { action: { kind: 'claim', meta: claim } } : {}),
    });
    if (note) t.pushThought(actor, { round: s.day, phase: why, text: note });
  }
  function afterSpeak(s, t, rng) {
    s.step.at++;
    if (s.step.at >= s.step.order.length) { s.step = null; go(s, t, rng); }
  }
  const canExplode = (s, actor) => s.phase === 'day' && s.step?.kind === 'speak' && s.step.why !== 'last'
    && isWolf(s.secret.roles[actor]) && aliveIds(s).includes(actor);
  function explode(s, t, actor, rng) {
    const during = s.step.why;
    const campaign = during === 'campaign' || during === 'sheriffpk';
    kill(s, t, actor, 'explode');
    say(t, s, during, { channel: 'public', text: `${label(actor)} reveals as a wolf and explodes: the day ends.`, action: { kind: 'explode', target: actor } });
    s.step = null;
    s.queue = dying(s, actor, 'explode', true);
    if (campaign) {
      s.badgeLost = true;
      s.queue.push({ do: 'announce', talk: false });
    }
    go(s, t, rng);
  }

  function voteMove(s, actor, target, reason) {
    s.secret.votes[actor] = { target, reason: reason || '' };
    s.voted.push(actor);
  }
  function afterVote(s, t, rng) { s.step.at++; if (s.step.at >= s.step.order.length) tally(s, t, rng); else bindNext(s, t); }

  function chooseMove(s, t, actor, target, rng) {
    const why = s.step.why;
    s.step = null;
    if (why === 'shoot' && target) {
      kill(s, t, target, 'shot');
      say(t, s, 'day', { channel: 'public', text: `${label(actor)} shoots ${label(target)}.`, action: { kind: 'shot', target, meta: { by: num(actor) } } });
      s.queue.unshift(...dying(s, target, 'shot', true));
    } else if (why === 'shoot') {
      say(t, s, 'day', { channel: 'public', text: `${label(actor)} does not shoot.`, action: { kind: 'noshot', meta: { by: num(actor) } } });
    } else if (why === 'claw' && target) {
      kill(s, t, target, 'claw');
      say(t, s, 'day', { channel: 'public', text: `${label(actor)} takes ${label(target)} down too.`, action: { kind: 'claw', target, meta: { by: num(actor) } } });
      s.queue.unshift(...dying(s, target, 'claw', true));
    } else if (why === 'badge') {
      s.sheriff = target || null;
      if (!target) s.badgeLost = true;
      say(t, s, 'day', { channel: 'public', text: target ? `${label(actor)} hands the badge to ${label(target)}.` : `${label(actor)} tears up the badge.`,
        action: { kind: 'badge', target: target || null, meta: { by: num(actor) } } });
    }
    go(s, t, rng);
  }

  // ---- AI commands: a model answer advances the seat's cursor, a fallback leaves it for the retry
  const aiValidate = (kind) => (s) => {
    const a = current(s);
    if (!a || a.kind !== kind || a.seat === s.human) return 'Not an AI seat\'s turn';
    if (s.table.activeSeat !== a.seat) return 'Bind the acting seat first';
    return null;
  };
  function aiApply(kind, model) {
    return (s, args, { rng }) => {
      const t = tableOf(s);
      const actor = t.requireActiveSeat();
      if (kind === 'night') {
        const target = seatOf(args.target);
        const use = s.night.step === 'witch' ? args.action : null;
        const line = s.night.step === 'wolves' ? args.say : '';
        nightMove(s, t, actor, use, target, rng, false, line);
        if (args.note) t.pushThought(actor, { round: s.day, phase: 'night', text: args.note, target });
        t.endSeatTurn({ advanceCursor: model });
        afterNightMove(s, t, rng);
        return [{ type: 'night:acted' }];
      }
      if (kind === 'speak') {
        speakMove(s, t, actor, args.speech.trim(), seatOf(args.suspect), args.note, !model, claimOf(s, actor, args));
        t.endSeatTurn({ advanceCursor: model });
        if (model && args.explode === true && canExplode(s, actor)) explode(s, t, actor, rng);
        else afterSpeak(s, t, rng);
        return [{ type: 'speech', seat: actor }];
      }
      if (kind === 'choose') {
        const why = s.step.why;
        const allowed = chooseOptions(s, actor, why);
        const pick = T.validateSeatTarget(seatOf(args.target), allowed, { allowAbstain: why !== 'claw', fallback: why === 'claw' ? 'first' : 'abstain', rng }).target ?? null;
        if (args.note) t.pushThought(actor, { round: s.day, phase: why, text: args.note, target: pick });
        t.endSeatTurn({ advanceCursor: model });
        chooseMove(s, t, actor, pick, rng);
        return [{ type: 'chose', seat: actor }];
      }
      const allowed = s.step.cands.filter((id) => id !== actor);
      const target = T.validateSeatTarget(seatOf(args.target), allowed, { allowAbstain: true, fallback: 'abstain', rng }).target ?? null;
      voteMove(s, actor, target, args.reason);
      t.endSeatTurn({ advanceCursor: model });
      afterVote(s, t, rng);
      return [{ type: 'voted', seat: actor }];
    };
  }
  // The rule-book move, filled by autoMove: what a seat plays in the local preview (no contexts),
  // and what an older save replays where a seat was skipped.
  const autoCommand = (kind) => ({
    description: `One AI seat plays its fallback: ${kind}`,
    sources: ['system'],
    schema: { ...TOOLS.move.schema, required: [] },
    validate: aiValidate(kind),
    apply: (s, args, ctx) => aiApply(kind, false)(s, fitMove(args), ctx),
  });
  // A model's answer, whichever step is up. A missing field is refused with what to send, and
  // that refusal is what the seat is told on its retry.
  const moveCommand = {
    description: 'One AI seat answers its turn',
    sources: ['model'],
    schema: TOOLS.move.schema,
    validate(s, args) {
      const a = current(s);
      const base = a ? aiValidate(a.kind)(s) : 'Not an AI seat\'s turn';
      if (base) return base;
      const missing = MOVE_NEEDS[a.kind].filter((k) => args[k] === undefined);
      return missing.length ? `This turn's task is ${a.kind}: call move again with kind "${a.kind}" and ${missing.join(' and ')}.` : null;
    },
    apply: (s, args, ctx) => aiApply(current(s).kind, true)(s, fitMove(args), ctx),
  };

  const humanValidate = (kind) => (s) => {
    const a = current(s);
    return a && a.kind === kind && a.seat === s.human ? null : 'Not your turn';
  };

  // What one AI seat is told. Its context keeps no history between calls (history: none):
  // each call carries the seat's whole chronicle for the match, only the events that seat could
  // see. The table lays the input out as brief (fixed all match), chronicle (append-only) and now
  // (this turn), so a seat's next request starts like its previous one and the cached prefix is reused.
  // One event as one line of a seat's record: day, phase, the channel when it is not public, who,
  // what kind, the seat it points at, the words. A line, not JSON: the key names repeated on
  // every row were most of a long match's record.
  // A vote names its seat in the action; a vote for nobody reads "-> none".
  const recordLine = (e) => {
    const where = e.channel === 'public' ? '' : ` [${e.channel}]`;
    const target = e.target ?? e.action?.target ?? (e.kind === 'vote' ? 'none' : null);
    return `D${e.round} ${e.phase}${where} ${e.speaker} ${e.kind}${target ? ` -> ${target}` : ''}${e.text ? `: ${e.text}` : ''}`;
  };
  function seatBrief(s, seatId) {
    const role = s.secret.roles[seatId];
    return {
      role,
      playbook: playbookFor(role),
      board: { players: s.seats.length, roles: boardOf(s.n, s.level), win: edgeWin(s.n) ? 'clear-one-side' : 'outnumber', sheriff: hasSheriff(s.n) },
      ...(isWolf(role) ? { packmates: s.seats.filter((id) => id !== seatId && isWolf(s.secret.roles[id])) } : {}),
      people: seatPeople(s),
      language: s.lang,
      persona: PERSONAS[s.cast[seatId]].play,
    };
  }
  const seatPeople = (s) => Object.fromEntries(s.seats.map((id) => [id, `${label(id)} (${PERSONAS[s.cast[id]].label})`]));
  // A match dealt before the current brief keeps its first brief in the record. Each turn of
  // such a match carries what changed since (the persona, the seat names, the playbook pointer),
  // which replaces the old; the role and the rest of the brief stand. A current brief needs
  // nothing, so its turns stay small.
  function briefUpdate(s, seatId) {
    const event = s.table.channel && s.table.events.find((e) => e.kind === 'brief' && e.channel === `private:${seatId}`);
    if (!event) return null;
    let stored;
    try { stored = JSON.parse(event.text); } catch { return null; }
    const now = { persona: PERSONAS[s.cast[seatId]].play, people: seatPeople(s), playbook: playbookFor(s.secret.roles[seatId]) };
    const changed = Object.entries(now).filter(([k, v]) => JSON.stringify(stored[k]) !== JSON.stringify(v));
    return changed.length ? Object.fromEntries(changed) : null;
  }
  function seatNow(s, seatId, task) {
    const role = s.secret.roles[seatId];
    const a = current(s);
    const why = a?.seat === seatId ? a.why : null;
    return {
      day: s.day,
      living: aliveIds(s),
      sheriff: s.sheriff,
      task,
      ...(why ? { why } : {}),
      ...(task === 'night' ? { nightStep: s.night?.step ?? null } : {}),
      ...(task === 'night' && role === 'witch' ? { potions: { ...s.secret.potions }, canSaveSelf: s.day === 1 } : {}),
      ...(task === 'night' && role === 'guard' ? { cannotGuard: s.secret.lastGuard } : {}),
      ...(task === 'vote' && s.step?.cands ? { candidates: s.step.cands.filter((id) => id !== seatId) } : {}),
      ...(task === 'choose' && why ? { options: chooseOptions(s, seatId, why) } : {}),
      ...(task === 'speak' && a?.seat === seatId && s.step?.kind === 'speak' ? { speakingOrder: speakingOrder(s.step) } : {}),
      ...(() => { const u = briefUpdate(s, seatId); return u ? { briefUpdate: u } : {}; })(),
    };
  }
  // This round's speakers in turn, so a seat neither picks at seats still to come nor waits on
  // a seat that already spoke. you counts from 1.
  function speakingOrder({ order, at }) {
    return { seats: order, you: at + 1, spoke: order.slice(0, at), next: order.slice(at + 1) };
  }
  const steps = {};
  for (const ctx of AI_CONTEXTS) {
    for (const task of Object.keys(TASK_PURPOSE)) {
      steps[`${task}_${ctx}`] = T.defineTableStep({
        context: ctx, tool: 'move', purpose: TASK_PURPOSE[task], input: 'channel',
        repairHint: (_s, _input, spec) => repairLine(task, spec),
        // A table off the stream (a match saved before it, or a host without it) sends each seat
        // the events since its last turn, and its brief every turn: its history keeps the earlier
        // turns. A whole record every turn would pile up in that history, about three times faster.
        now: (s, _input, { seatId }) => ({ ...seatNow(s, seatId, task), ...(s.table.channel ? {} : { brief: { seatId, ...seatBrief(s, seatId) } }) }),
        // No automatic fallback: a seat that fails stops the table, and the player chooses to
        // retry or switch that seat's model.
      });
    }
  }

  const freshSecret = () => ({ roles: {}, pending: [], picks: {}, kill: null, saved: false, poisoned: null, guarded: null, lastGuard: null,
    potions: { save: true, poison: true }, checks: [], votes: {}, dawn: [], log: [] });
  const seatRows = (s, roles) => s.seats.map((id) => ({
    seatId: id, isHuman: id === s.human, ...(id === s.human ? {} : { contextId: s.ctx[id] }),
    channels: roles ? channels(id, roles[id]) : ['public'], label: label(id),
  }));
  const LOBBY = { n: 6, human: 'seat_1' };
  const lobbySeats = ALL_SEATS.slice(0, LOBBY.n);
  const lobbyCtx = Object.fromEntries(lobbySeats.filter((id) => id !== LOBBY.human).map((id, i) => [id, AI_CONTEXTS[i]]));

  return {
    // A new id, not a saveVersion bump: six-seat saves and their pending turns name steps that
    // no longer exist, so they must stay invisible to this game rather than be migrated.
    id: 'wolf-table',
    saveVersion: 1,
    initial: (seed) => {
      const s = {
        phase: 'lobby', seed: String(seed), match: 0, day: 0, lang: 'en', n: LOBBY.n, level: 'easy', human: LOBBY.human, seats: lobbySeats,
        ctx: lobbyCtx, cast: {}, night: null, step: null, queue: [], out: [], voted: [], deaths: [], sheriff: null, badgeLost: false,
        campaign: null, lastNight: [], votes: [], winner: null, revealed: null, log: null, secret: freshSecret(),
      };
      s.table = T.createTableState({ runId: 'lobby', seats: seatRows(s, null), limits: TABLE_LIMITS, channel: true });
      return s;
    },
    // The seats' memory: the table writes into the conversation's card stream, and saves, loads
    // and new games move the stream with the game. Without the stream a seat keeps its own calls.
    channel: T.tableChannel({ row: recordLine }),
    branch: (s, { execution, channels }) => {
      tableOf(s).branchRun(T.deriveRunId(execution), { rotate: !channels });
      return s;
    },
    // Everything the page or a non-table step may read: never roles, picks, potions or open votes.
    project: (s) => ({
      phase: s.phase, match: s.match, day: s.day, n: s.n, level: s.level, human: s.human, seats: s.seats, cast: s.cast,
      nightStep: s.phase === 'night' ? s.night.step : null, step: s.step, out: s.out, voted: s.voted, deaths: s.deaths,
      sheriff: s.sheriff, votes: s.votes, winner: s.winner, revealed: s.revealed, log: s.log, table: tableOf(s).publicView(),
    }),
    commands: {
      deal: {
        description: 'Deal roles for a board and start the first night',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['players', 'level', 'prefer', 'lang'],
          properties: { players: { enum: SIZES }, level: { enum: LEVELS }, prefer: { enum: ['random', ...ROLES] }, lang: { type: 'string', maxLength: 16 } } },
        validate: (s, { players, level }) => (s.phase !== 'lobby' && s.phase !== 'end' ? 'A match is already running'
          : !BOARDS[players]?.[level] ? 'No such board' : null),
        apply(s, { players, level, prefer, lang }, { rng }) {
          const board = BOARDS[players][level];
          const deck = Object.entries(board).flatMap(([r, k]) => Array(k).fill(r));
          const seats = ALL_SEATS.slice(0, players);
          const human = seats[rng.int(players)];
          const roles = {};
          if (prefer !== 'random' && deck.includes(prefer)) { deck.splice(deck.indexOf(prefer), 1); roles[human] = prefer; }
          for (let i = deck.length - 1; i > 0; i--) { const j = rng.int(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
          for (const id of seats) if (!roles[id]) roles[id] = deck.shift();
          const pool = Object.keys(PERSONAS);
          for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
          s.match++;
          Object.assign(s, {
            n: players, level, human, seats, ctx: Object.fromEntries(seats.filter((id) => id !== human).map((id, i) => [id, AI_CONTEXTS[i]])),
            cast: Object.fromEntries(seats.map((id, i) => [id, pool[i]])),
            day: 1, lang, night: null, step: null, queue: [], out: [], voted: [], deaths: [], sheriff: null, badgeLost: false,
            campaign: null, lastNight: [], votes: [], winner: null, revealed: null, log: null,
          });
          s.secret = { ...freshSecret(), roles };
          // A table saved before the stream records nowhere: the next match starts on a stream one.
          if (!s.table.channel) s.table = T.createTableState({ runId: 'lobby', seats: seatRows(s, null), limits: TABLE_LIMITS, channel: true });
          fitLimits(s);
          const t = tableOf(s);
          t.resetRun(T.deriveRunId(s.seed, s.match), seatRows(s, roles));
          for (const id of seats) if (id !== human) t.pushBrief(id, { seatId: id, ...seatBrief(s, id) });
          const wolves = seats.filter((id) => isWolf(roles[id]));
          say(t, s, 'deal', { channel: 'wolves', text: `The wolves are ${wolves.map((id) => `${label(id)} (${roles[id]})`).join(', ')}.`, action: { kind: 'pack' } });
          startNight(s, t, rng);
          return [{ type: 'deal', match: s.match }];
        },
      },
      begin_turn: {
        description: 'Bind the AI seat that acts next',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seatId'], properties: { seatId: { enum: ALL_SEATS } } },
        validate: (s, { seatId }) => (seatId !== s.human && current(s)?.seat === seatId ? null : 'That seat is not up'),
        apply(s, { seatId }) {
          const t = tableOf(s);
          // A match saved before the stream switched to per-turn input: its seats move once to
          // new instances that start from the first event, so no seat gets the record twice
          // (once in its old calls, once again from the start).
          if (!s.table.channel && !s.table.runId.endsWith('_d')) t.branchRun(`${s.table.runId}_d`, { rotate: true });
          t.beginSeatTurn(seatId);
          return [{ type: 'turn' }];
        },
      },
      move: moveCommand,
      night_auto: autoCommand('night'),
      speak_auto: autoCommand('speak'),
      vote_auto: autoCommand('vote'),
      choose_auto: autoCommand('choose'),
      night_choice: {
        description: 'The player\'s night action',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['use', 'target'],
          properties: { use: { enum: ['guard', 'kill', 'save', 'poison', 'check', 'pass'] }, target: { enum: [...ALL_SEATS, null] },
            say: { type: 'string', maxLength: LIMITS.say } } },
        validate(s, { use, target, say: line }) {
          const no = humanValidate('night')(s);
          if (no) return no;
          const want = { guard: ['guard', 'pass'], wolves: ['kill'], seer: ['check'], witch: ['save', 'poison', 'pass'] }[s.night.step];
          if (!want.includes(use)) return 'Not this night step';
          const draft = structuredClone(s);
          return nightMove(draft, tableOf(draft), s.human, use, use === 'pass' ? null : target, null, true, line?.trim());
        },
        apply(s, { use, target, say: line }, { rng }) {
          const t = tableOf(s);
          nightMove(s, t, s.human, use, use === 'pass' ? null : target, null, true, line?.trim());
          afterNightMove(s, t, rng);
          return [{ type: 'night:acted' }];
        },
      },
      signal: {
        description: 'A wolf player signals the pack',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['key'], properties: { key: { enum: Object.keys(SIGNALS) } } },
        validate(s) {
          if (s.phase !== 'night' || !isWolf(s.secret.roles[s.human]) || !aliveIds(s).includes(s.human)) return 'Only a wolf signals, at night';
          return s.table.events.some((e) => e.kind === 'signal' && e.round === s.day) ? 'One signal a night' : null;
        },
        apply(s, { key }) {
          tableOf(s).pushEvent({ round: s.day, phase: 'night', channel: 'wolves', speaker: s.human, kind: 'signal', text: SIGNALS[key] });
          return [{ type: 'signal' }];
        },
      },
      run: {
        description: 'The player runs for sheriff or not',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['join'], properties: { join: { type: 'boolean' } } },
        validate: humanValidate('run'),
        apply(s, { join }, { rng }) {
          if (join) s.campaign.cands.push(s.human);
          s.step = null;
          s.queue.unshift({ do: 'campaignTalk' });
          go(s, tableOf(s), rng);
          return [{ type: 'run' }];
        },
      },
      speak: {
        description: 'The player speaks',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string', maxLength: LIMITS.playerSpeech } } },
        validate: humanValidate('speak'),
        apply(s, { text }, { rng }) {
          fitLimits(s);
          const t = tableOf(s);
          speakMove(s, t, s.human, text.trim(), null, '');
          afterSpeak(s, t, rng);
          return [{ type: 'speech', seat: s.human }];
        },
      },
      explode: {
        description: 'A wolf player reveals and explodes during a speech round',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, properties: {} },
        validate: (s) => (canExplode(s, s.human) ? null : 'Only a living wolf, during speeches'),
        apply(s, _args, { rng }) {
          explode(s, tableOf(s), s.human, rng);
          return [{ type: 'explode' }];
        },
      },
      vote: {
        description: 'The player votes, or abstains with null',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['target'], properties: { target: { enum: [...ALL_SEATS, null] } } },
        validate(s, { target }) {
          const no = humanValidate('vote')(s);
          if (no) return no;
          return target === null || (target !== s.human && s.step.cands.includes(target)) ? null : 'Pick one of the candidates';
        },
        apply(s, { target }, { rng }) {
          const t = tableOf(s);
          voteMove(s, s.human, target, '');
          afterVote(s, t, rng);
          return [{ type: 'voted', seat: s.human }];
        },
      },
      choose: {
        description: 'The player picks a seat (shoot, badge, claw) or a direction for the day\'s speeches',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['target'],
          properties: { target: { enum: [...ALL_SEATS, null] }, dir: { enum: [1, -1] } } },
        validate(s, { target, dir }) {
          const no = humanValidate('choose')(s);
          if (no) return no;
          const why = s.step.why;
          if (why === 'direction') return dir === 1 || dir === -1 ? null : 'Pick a direction';
          if (target === null) return why === 'claw' ? 'Pick a seat' : null;
          return chooseOptions(s, s.human, why).includes(target) ? null : 'Pick another living seat';
        },
        apply(s, { target, dir }, { rng }) {
          const t = tableOf(s);
          if (s.step.why === 'direction') {
            s.step = null;
            s.queue.unshift({ do: 'talkFrom', dir });
            go(s, t, rng);
          } else chooseMove(s, t, s.human, target, rng);
          return [{ type: 'chose' }];
        },
      },
    },
    steps,
  };
}
