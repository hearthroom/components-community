// Werewolf for 6 to 12 seats: the rules core. One player and up to eleven AI seats; every AI
// seat is its own context with its own memory, run through official/multi-context-table so
// each seat only ever receives what it may see. Roles, tonight's picks, potions, the guard's
// choice, unrevealed votes and the night log live in state.secret, which project() never
// exposes; the table keeps the channelled record.
// The day is a queue of plain items (campaign, announce, last words, shots, speeches, votes)
// worked through one interactive step at a time, so a restored save resumes mid-day.
// makeWolf(T) takes the table module, so the card can load it from its asset manifest.
import { readPack, readMix, castFrom, PACK_PEOPLE } from './packs.mjs';
export const ALL_SEATS = Array.from({ length: 12 }, (_, i) => `seat_${i + 1}`);
export const AI_CONTEXTS = Array.from({ length: 12 }, (_, i) => `ai_${i + 1}`);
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
  poet: { label: 'astrologer', play: 'A calm, eerie astrologer: a quiet voice that likes omens and stars as figures of speech.' },
  nurse: { label: 'nurse', play: 'A soft-spoken night-shift nurse: gentle, calming words.' },
  gambler: { label: 'fox face', play: 'A fox-smiled tease: playful and teasing, with a sly grin in the words.' },
  grandpa: { label: 'sporty boy', play: 'A loud sporty boy: hot-blooded exclamations and sports talk.' },
  idol: { label: 'maid', play: 'A flawlessly polite head maid: formal words with a barb in them.' },
};
// Who sits at a seat: the match's own copy of its pack's person, or one of the above (packs.mjs).
const personaOf = (s, seatId) => s.pack?.people[s.cast[seatId]] ?? PERSONAS[s.cast[seatId]];
// What a wolf player's signal buttons tell the AI packmates, in the record they read.
// How many times the pack may talk over one night's target: again only while it disagrees.
export const PACK_ROUNDS = 2;
export const SIGNALS = { lead: 'I will lead the accusations tomorrow. Back me up.', lowkey: 'Keep a low profile tomorrow. Do not defend me.' };
// playerSpeech fits a dictated paragraph; the page shows the count and refuses to send past it.
// An AI seat may say as much as the player (speech); note holds a seat's read of the table.
// campaign: a campaign or sheriff-runoff speech by an AI seat. Every seat may run, so day 1 can hold
// twelve of them on top of the day's round; the real ones measured on 2026-12-22 ran to 246.
export const LIMITS = { speech: 500, campaign: 250, playerSpeech: 500, note: 300, reason: 200, say: 200 };
// The table cuts any text (240) or note (160) past its limit without an error, so both are raised to
// the longest a seat may write. It also drops its oldest events past its size without an error: the
// page shows the whole match and the seats' stream is filled from these events, so the room is more
// than the longest match needs. Twelve full days of a twelve-seat table, every line at its limit,
// stay inside it; saves are compressed, and a card has 1 MB for all of them.
const TABLE_LIMITS = { maxEvents: 2000, maxStateBytes: 800000, maxTextChars: LIMITS.playerSpeech, maxThoughtChars: LIMITS.note };
// A table keeps the limits it was made with, so a game saved before a change gets the current
// ones before the next match starts and before the player speaks.
const fitLimits = (s) => { Object.assign(s.table.limits, TABLE_LIMITS); };
// Why a seat speaks, votes or picks a seat: told to the model and shown by the page.
export const SPEAK_WHY = ['campaign', 'sheriffpk', 'day', 'pk', 'last'];
export const VOTE_WHY = ['sheriff', 'sheriffpk', 'day', 'pk'];
// What each round of the election offers: a seat runs or stays out, then a candidate stays or withdraws.
export const RUN_CHOICES = { run: ['run', 'stay'], withdraw: ['stay', 'withdraw'] };
export const CHOOSE_WHY = ['shoot', 'badge', 'claw', 'direction'];
// Roles a speech may openly claim: the page tags the speech with it.
export const CLAIMS = ['seer', 'witch', 'hunter', 'guard', 'villager'];

const num = (id) => ALL_SEATS.indexOf(id) + 1;
const seatOf = (v) => (ALL_SEATS.includes(v) ? v : null);
// What a speech openly claims, as the page tags it: a role, and a check on another seat in play.
function claimOf(s, actor, args) {
  const role = CLAIMS.includes(args.claimRole) ? args.claimRole : null;
  const seat = seatOf(args.checkSeat);
  const check = seat && seat !== actor && s.seats.includes(seat) && ['wolf', 'good'].includes(args.checkResult) ? seat : null;
  if (!role && !check) return null;
  return { ...(role ? { role } : {}), ...(check ? { seat: check, result: args.checkResult } : {}) };
}
const label = (id) => `Seat ${num(id)}`;
const seatList = { type: 'string', enum: [...ALL_SEATS, 'none'] };

export const aliveIds = (s) => s.seats.filter((id) => !s.out.includes(id));

/** The seats dealt to human players in this match (supports old single-human saves without `humans`). */
export const humansOf = (s) => (Array.isArray(s?.humans) ? s.humans : s?.human ? [s.human] : []);
/** Human seats currently temporarily controlled by AI. */
export const takeoverOf = (s) => (Array.isArray(s?.takeover) ? s.takeover : []);
/** Whether a seat belongs to a human player (even while temporarily taken over by AI). */
export const isHumanSeat = (s, seatId) => Boolean(seatId) && humansOf(s).includes(seatId);
/** Whether a human seat is currently temporarily controlled by AI. */
export const isAiTakenOver = (s, seatId) => isHumanSeat(s, seatId) && takeoverOf(s).includes(seatId);
/** Whether a seat is currently controlled by a human (not an AI seat and not taken over by AI). */
export const isHuman = (s, seatId) => isHumanSeat(s, seatId) && !takeoverOf(s).includes(seatId);

/** Human seats that may submit an action right now (concurrently during vote/run, otherwise only current). */
export function pendingHumans(s) {
  if (s.phase === 'day' && s.step?.kind === 'vote') {
    return s.step.order.filter((id) => isHuman(s, id) && !s.voted.includes(id));
  }
  if (s.phase === 'day' && s.step?.kind === 'run') {
    const runs = s.secret?.runs ?? {};
    return s.step.order.filter((id) => isHuman(s, id) && !(id in runs));
  }
  const a = current(s);
  return a && isHuman(s, a.seat) ? [a.seat] : [];
}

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
  if (s.phase === 'night' && s.secret.shot?.asked) return { seat: s.secret.shot.seat, kind: 'choose', why: 'shoot' };
  if (s.phase === 'night') return s.secret.pending.length ? { seat: s.secret.pending[0], kind: 'night', why: s.night.step } : null;
  if (s.phase !== 'day' || !s.step) return null;
  const st = s.step;
  if (st.order) return { seat: st.order[st.at], kind: st.kind, why: st.why };
  return { seat: st.seat, kind: st.kind, why: st.why };
}

/** Seats the acting seat may pick in a choose step. */
export function chooseOptions(s, seat, why) {
  const alive = aliveIds(s);
  const gone = why === 'shoot' && s.phase === 'night' ? nightDeaths(s).map((d) => d.seat) : [];
  return alive.filter((id) => id !== seat && !gone.includes(id));
}

/** Who goes out tonight, once the pack and the witch have acted. */
function nightDeaths(s) {
  const sec = s.secret;
  const died = [];
  if (sec.kill) {
    const shields = (sec.saved ? 1 : 0) + (sec.guarded === sec.kill ? 1 : 0);
    // Attacked and poisoned the same night counts as poisoned: no shot.
    if (shields !== 1) died.push({ seat: sec.kill, how: sec.poisoned === sec.kill ? 'poison' : 'night' });
  }
  if (sec.poisoned && !died.some((d) => d.seat === sec.poisoned)) died.push({ seat: sec.poisoned, how: 'poison' });
  return died.sort((a, b) => num(a.seat) - num(b.seat));
}
const mayShoot = (s, seat, how) => ['hunter', 'wolfking'].includes(s.secret.roles[seat]) && how !== 'poison' && how !== 'explode';

/** The move an AI seat plays when no model answer is available: legal, plain, deterministic. */
export function autoMove(s) {
  const a = current(s);
  if (!a || isHuman(s, a.seat)) return null;
  const alive = aliveIds(s);
  const role = s.secret.roles[a.seat];
  const turn = s.table.nextSeq;
  if (a.kind === 'speak') return { name: 'speak_auto', args: { speech: '', suspect: 'none', claimRole: 'none', checkSeat: 'none', checkResult: 'none', privateNote: '' } };
  if (a.kind === 'run') {
    const runs = a.why === 'run' && (role === 'seer' || (num(a.seat) + turn) % 3 === 0);
    return { name: 'run_auto', args: { choice: runs ? 'run' : 'stay', privateNote: '' } };
  }
  if (a.kind === 'vote') return { name: 'vote_auto', args: { target: 'none', privateReason: '' } };
  if (a.kind === 'choose') {
    if (a.why === 'claw') {
      const prey = chooseOptions(s, a.seat, a.why).filter((id) => !isWolf(s.secret.roles[id]));
      return { name: 'choose_auto', args: { target: prey.length ? prey[turn % prey.length] : 'none', privateNote: '' } };
    }
    return { name: 'choose_auto', args: { target: 'none', privateNote: '' } };
  }
  const step = s.night.step;
  if (step === 'wolves') {
    const prey = alive.filter((id) => !isWolf(s.secret.roles[id]));
    return { name: 'night_auto', args: { target: prey[turn % prey.length], packChat: '', privateNote: '' } };
  }
  if (step === 'seer' && role === 'seer') {
    const seen = new Set(s.secret.checks.map((c) => c.target));
    const open = alive.filter((id) => id !== a.seat && !seen.has(id));
    const pick = open.length ? open : alive.filter((id) => id !== a.seat);
    return { name: 'night_auto', args: { target: pick[turn % pick.length], privateNote: '' } };
  }
  return { name: 'night_auto', args: { action: 'pass', target: 'none', privateNote: '' } };
}

/** The player's one-line title for the match. suspect: the seat the player marked as a wolf, if any. */
export function humanTitle(s, { suspect, seat } = {}) {
  const me = seat !== undefined ? seat : s.human;
  const roles = s.revealed ?? s.secret?.roles ?? {};
  const role = me ? roles[me] : null;
  const checks = s.secret?.checks ?? [];
  if (role === 'seer' && checks.some((c) => c.night === 1 && c.wolf && (!c.seer || c.seer === me))) return 'firstNightCheck';
  if (isWolf(role)) return s.winner === 'wolf' ? 'wolfKing' : 'caught';
  if (suspect && isWolf(roles[suspect])) return 'sixthSense';
  return s.winner === 'good' ? 'goodWin' : 'fooled';
}

/**
 * The AI inner line worth showing first at the end. A wolf's private thought from a day it
 * pointed the table at a good seat comes first (the two-faced moment), then any wolf's, then
 * the longest.
 */
export function bestThought(s) {
  const lines = s.table.events.filter((e) => e.kind === 'thought' && !isHumanSeat(s, e.speaker) && e.text);
  if (!lines.length) return null;
  const roles = s.revealed ?? s.secret?.roles ?? {};
  const wolf = (id) => isWolf(roles[id]);
  const framed = (e) => s.table.events.some((x) => x.kind === 'speech' && x.speaker === e.speaker && x.round === e.round && x.target && !wolf(x.target));
  const score = (e) => (wolf(e.speaker) ? 1000 + (framed(e) ? 1000 : 0) : 0) + e.text.length;
  const best = lines.reduce((a, b) => (score(b) > score(a) ? b : a));
  return { seat: best.speaker, text: best.text };
}

// The tools the AI seats answer with, one for each kind of step: a tool holds only the fields its
// step needs and requires them all, with a word for "nothing" where nothing is an answer. With one
// tool for every step, models left out the fields that step needed or filled in another's. Seats are
// named the way the table record names them. The schema carries no length cap: text past a limit is
// cut with an ellipsis (fit), never refused, as a refused answer is still paid for.
// The platform hands a tool's fields to the model shortest name first, then by letter, whatever order
// they are written in here, so the names are what puts the answer itself first (the speech, the seat)
// and what is private last. With a private field named note, the shortest, models put the whole speech
// in it and called that their answer. A name also says what belongs in it: a run-or-stay field named
// campaign was given a campaign speech.
const answerTool = (description, properties, optional) => ({ description, schema: { type: 'object', additionalProperties: false, required: Object.keys(properties).filter((k) => k !== optional), properties } });
const text = { type: 'string' };
const anySeat = { type: 'string', enum: ALL_SEATS };
const oneOf = (...words) => ({ type: 'string', enum: words });
const SPEECH = 'speech: what the whole table hears. suspect: the seat you point at. claimRole: the role your speech says you have, true or not. checkSeat, checkResult: the seer check your speech announces. none where it has none.';
const SPEECH_FIELDS = { speech: text, suspect: seatList, claimRole: oneOf(...CLAIMS, 'none'), checkSeat: seatList, checkResult: oneOf('wolf', 'good', 'none') };
export const SEAT_TOOLS = {
  night_guard: answerTool('Protect one of options tonight, or none.', { target: seatList, privateNote: text }),
  night_wolves: answerTool('Attack one of options tonight. packChat: a line only your packmates read, or empty.', { target: anySeat, packChat: text, privateNote: text }),
  night_seer: answerTool('Check one of options tonight.', { target: anySeat, privateNote: text }),
  night_witch: answerTool('Save or poison target tonight, or pass with none.', { action: oneOf('save', 'poison', 'pass'), target: seatList, privateNote: text }),
  sheriff_run: answerTool('Run for sheriff, or stay out.', { choice: oneOf(...RUN_CHOICES.run), privateNote: text }),
  sheriff_withdraw: answerTool('Stay in the sheriff race, or withdraw.', { choice: oneOf(...RUN_CHOICES.withdraw), privateNote: text }),
  table_speech: answerTool(`Speak to the table. ${SPEECH}`, { ...SPEECH_FIELDS, privateNote: text }),
  wolf_speech: answerTool('Speak to the table, with the fields of table_speech. explode: true reveals you as a wolf and ends the day at once; leave it out otherwise.', { ...SPEECH_FIELDS, explode: { type: 'boolean' }, privateNote: text }, 'explode'),
  last_words_shot: answerTool('Your last words, with the fields of table_speech, and your shot. shootSeat: one of options, who goes out as soon as you have spoken, or none to hold the shot.', { ...SPEECH_FIELDS, shootSeat: seatList, privateNote: text }),
  cast_vote: answerTool('Vote for one of candidates, or none to abstain.', { target: seatList, privateReason: text }),
  pick_seat: answerTool('Pick one of options for why: whom you shoot, hand the badge to, or claw. none holds the shot or tears up the badge.', { target: seatList, privateNote: text }),
};
// The task each tool answers, and the step of the night or the round of the election it is for.
const STEP_TASK = { night_guard: 'night', night_wolves: 'night', night_seer: 'night', night_witch: 'night', sheriff_run: 'run', sheriff_withdraw: 'run',
  table_speech: 'speak', wolf_speech: 'speak', last_words_shot: 'speak', cast_vote: 'vote', pick_seat: 'choose' };
// What the rule-book move of each task may carry.
const AUTO_SCHEMA = Object.fromEntries(Object.entries({
  night: { action: oneOf('pass'), target: seatList, packChat: text, privateNote: text },
  run: { choice: oneOf(...RUN_CHOICES.run), privateNote: text },
  speak: { ...SPEECH_FIELDS, privateNote: text }, vote: { target: seatList, privateReason: text }, choose: { target: seatList, privateNote: text },
}).map(([task, properties]) => [task, { type: 'object', additionalProperties: false, properties }]));
const NIGHT_TOOL = { guard: 'night_guard', wolves: 'night_wolves', witch: 'night_witch', seer: 'night_seer' };
// A living wolf may explode on its own speaking turn by day, last words excepted.
const canExplode = (s, actor) => s.phase === 'day' && s.step?.kind === 'speak' && s.step.why !== 'last'
  && isWolf(s.secret.roles[actor]) && aliveIds(s).includes(actor);
// The seat speaking its last words has a shot to decide next: one answer carries both, so its turn
// takes as long as anyone's last words.
const shotNext = (s, seat) => { const q = s.queue[0]; return q?.do === 'choose' && q.why === 'shoot' && q.seat === seat && chooseOptions(s, seat, 'shoot').length > 0; };
/** The tool the AI seat now up answers with, or null. */
export function toolFor(s) {
  const a = current(s);
  if (!a) return null;
  if (a.kind === 'night') return NIGHT_TOOL[s.night.step];
  if (a.kind === 'speak' && shotNext(s, a.seat)) return 'last_words_shot';
  if (a.kind === 'speak') return canExplode(s, a.seat) ? 'wolf_speech' : 'table_speech';
  if (a.kind === 'run') return a.why === 'withdraw' ? 'sheriff_withdraw' : 'sheriff_run';
  return { vote: 'cast_vote', choose: 'pick_seat' }[a.kind] ?? null;
}
/** The step that asks this seat, through its own context, for what is up now. */
export const stepFor = (s, seat) => (!isHuman(s, seat) && s.ctx?.[seat] && toolFor(s) ? `${toolFor(s)}_${s.ctx[seat]}` : null);
/** Which context a step asks and what kind of turn it is, or null for another game's step. */
export function stepInfo(step) {
  const [, tool, ctx] = /^(.+)_(ai_\d+)$/.exec(step ?? '') ?? [];
  return STEP_TASK[tool] ? { ctx, kind: STEP_TASK[tool] } : null;
}
/** What a seat is told when its answer must be sent again: why, when it is known, and the call to make. */
export function repairLine(tool, spec) {
  const refused = spec?.code === 'command_rejected' || spec?.code === 'invalid_tool_args';
  const why = refused && typeof spec.detail === 'string' ? spec.detail.trim().slice(0, 300) : '';
  const fields = Object.keys(SEAT_TOOLS[tool].schema.properties);
  return `${why ? `The last answer was not accepted: ${why} ` : ''}Call ${tool} once, with ${fields.slice(0, -1).join(', ')} and ${fields.at(-1)}.`;
}
/** A text cut to n characters, marked with an ellipsis when it was longer. */
export function fit(text, n) {
  const chars = Array.from(String(text ?? '').trim());
  return chars.length <= n ? chars.join('') : `${chars.slice(0, n - 1).join('')}…`;
}
const LENGTH = { packChat: LIMITS.say, speech: LIMITS.speech, privateReason: LIMITS.reason, privateNote: LIMITS.note };
const fitAnswer = (args, why) => Object.fromEntries(Object.entries(args).map(([k, v]) => [k,
  k === 'speech' && (why === 'campaign' || why === 'sheriffpk') ? fit(v, LIMITS.campaign) : LENGTH[k] ? fit(v, LENGTH[k]) : v]));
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
export function advisorVars(T, s, { tags = {}, language = 'en', seat } = {}) {
  const me = seat !== undefined ? seat : (s.human ?? null);
  const role = me ? (s.secret?.roles?.[me] ?? null) : null;
  let events = [];
  if (me) {
    if (s.table && s.table.version !== undefined) {
      events = T.attachTable(s.table).getPrivateTranscript(me);
    } else if (Array.isArray(s.table?.events)) {
      const seatRow = s.table.seats?.find((x) => x.seatId === me);
      const channels = new Set(seatRow?.channels ?? ['public']);
      const cutoff = !seatRow || seatRow.alive ? Infinity : (seatRow.eliminatedAtSeq ?? 0);
      events = s.table.events.filter((e) => e.seq <= cutoff && channels.has(e.channel));
    }
  }
  const record = events.map((e) => {
    const target = e.target ?? e.action?.target ?? null;
    return { day: e.round, phase: e.phase, channel: e.channel, from: e.speaker, kind: e.kind, ...(e.text ? { text: e.text } : {}), ...(target ? { target } : {}) };
  });
  return {
    seat: me, role, language, day: s.day, living: aliveIds(s), sheriff: s.sheriff,
    board: { players: s.seats.length, sheriff: hasSheriff(s.n) }, count: countOf(s),
    ...(isWolf(role) ? { packmates: s.seats.filter((id) => id !== me && isWolf(s.secret?.roles?.[id])) } : {}),
    ...(role === 'witch' && s.secret?.potions ? { potions: { ...s.secret.potions } } : {}),
    tags, record,
  };
}

/**
 * Pure per-seat projection of the match state for multiplayer: returns plain JSON containing only
 * what `seatId` (or a spectator when `seatId` is null) is allowed to see right now. Never includes
 * other seats' hidden roles, wolf pack talk for non-wolves, another seat's seer checks, witch
 * potions or night victim for non-witches (or for a witch without save potion), guard history for
 * non-guards, unrevealed votes/runs of other seats, night turn order, dawn/shot secrets, or AI
 * briefs/thoughts before the match ends.
 */
export function seatView(s, seatId = null, { peek = false } = {}) {
  const me = seatId && s.seats.includes(seatId) ? seatId : null;
  const over = s.phase === 'end';
  const sec = s.secret ?? {};
  const myRole = me ? (sec.roles?.[me] ?? null) : null;
  const wolf = Boolean(myRole && isWolf(myRole));
  const isOut = Boolean(me && s.out.includes(me));
  // A living player can never peek at hidden roles.
  const allowPeek = Boolean(peek && !over && (!me || isOut));

  const roles = {};
  if (over && s.revealed) Object.assign(roles, s.revealed);
  else if (allowPeek && sec.roles) Object.assign(roles, sec.roles);
  else if (me && myRole) {
    roles[me] = myRole;
    if (wolf && sec.roles) {
      for (const id of s.seats) if (isWolf(sec.roles[id])) roles[id] = sec.roles[id];
    }
  }

  const act = current(s);
  const myNightActing = Boolean(me && s.phase === 'night' && act?.kind === 'night' && act.seat === me && isHuman(s, me));
  const myWolfNight = Boolean(wolf && !isOut && s.phase === 'night' && s.night?.step === 'wolves');
  const witchVictimVisible = Boolean(
    myRole === 'witch' && !isOut && s.phase === 'night' && sec.potions?.save &&
    (s.night?.step === 'witch' || s.table.events.some((e) => e.round === s.day && e.channel === `private:${me}` && e.action?.kind === 'victim'))
  );

  const visibleEvent = (e) => {
    if (e.channel === 'public') return true;
    if (over && e.kind === 'thought') return true;
    if (!me) return false;
    if (e.kind === 'brief' || e.kind === 'thought') return false;
    if (e.channel === `private:${me}`) return true;
    if (e.channel === 'wolves' && wolf) {
      return !Array.isArray(e.audience) || e.audience.includes(me);
    }
    return false;
  };
  const visEvents = s.table.events.filter(visibleEvent);
  // Keep public and private events ahead of end-of-match AI thoughts so public/private seqs
  // never shift when `phase === 'end'` reveals inner thoughts.
  const orderedEvents = over
    ? [...visEvents.filter((e) => e.kind !== 'thought'), ...visEvents.filter((e) => e.kind === 'thought')]
    : visEvents;
  // Renumber visible events contiguously per viewer so hidden events never create seq gaps
  // that reveal wolf pack rounds, living gods, or AI takeover briefs/thoughts.
  const evictedPublic = s.table.evictedThroughSeq > 0 && s.phase !== 'lobby'
    && !orderedEvents.some((e) => e.channel === 'public' && e.round === 1 && e.action?.kind === 'night');
  const seqOffset = evictedPublic ? 1 : 0;
  const viewEvents = orderedEvents.map((e, i) => {
    const out = { seq: seqOffset + i + 1, round: e.round, phase: e.phase, channel: e.channel, speaker: e.speaker, kind: e.kind, text: e.text, target: e.target };
    if (e.action !== undefined) out.action = structuredClone(e.action);
    return out;
  });

  // Derive viewer seqs for deaths, badges, votes, step.open and eliminatedAtSeq purely from
  // public events in viewEvents (never from raw table seqs).
  const deathSeqBySeat = new Map();
  const badgeViewSeqs = [];
  const voteOpenSeqs = [];
  const voteResultSeqs = [];
  for (const e of viewEvents) {
    if (e.channel !== 'public') continue;
    const k = e.action?.kind;
    if (k === 'dawn') {
      for (const n of e.action.meta?.out ?? []) {
        const id = s.seats[n - 1];
        if (id && !deathSeqBySeat.has(id)) deathSeqBySeat.set(id, e.seq);
      }
    } else if (['exile', 'explode', 'shot', 'claw'].includes(k) && e.action.target) {
      if (!deathSeqBySeat.has(e.action.target)) deathSeqBySeat.set(e.action.target, e.seq);
    }
    if (k === 'sheriff' || k === 'badge' || k === 'badge-lost' || (k === 'explode' && ['campaign', 'sheriffpk'].includes(e.phase))) {
      badgeViewSeqs.push(e.seq);
    }
    if (k === 'vote-open') voteOpenSeqs.push(e.seq);
    if (['exile', 'tie', 'sheriff', 'badge-lost'].includes(k) && VOTE_WHY.includes(e.action.meta?.why)) {
      voteResultSeqs.push(e.seq);
    }
  }
  const openVoteSeq = s.step?.kind === 'vote' ? (voteOpenSeqs.at(-1) ?? 0) : null;
  const countedOpenSeqs = s.step?.kind === 'vote' ? voteOpenSeqs.slice(0, -1) : voteOpenSeqs;
  const badgeList = s.badges ?? [];
  const viewBadges = badgeList.map((b, i) => {
    const idx = badgeViewSeqs.length - badgeList.length + i;
    return { ...b, seq: idx >= 0 ? badgeViewSeqs[idx] : 0 };
  });
  const viewVotes = s.votes.map((v, i) => {
    const rIdx = voteResultSeqs.length - s.votes.length + i;
    const oIdx = countedOpenSeqs.length - s.votes.length + i;
    return {
      ...v,
      open: oIdx >= 0 ? countedOpenSeqs[oIdx] : 0,
      seq: rIdx >= 0 ? voteResultSeqs[rIdx] : 0,
      ballots: v.ballots.map((b) => [...b]),
    };
  });

  let step = null;
  if (s.step) {
    if (s.step.kind === 'choose' && s.step.why === 'shoot' && s.step.seat !== me) {
      step = { kind: 'choose', why: null, seat: null };
    } else if (s.step.kind === 'run') {
      // Sort by seat number so internal human-before-AI ordering never reveals a night takeover.
      step = { kind: 'run', why: s.step.why, order: [...s.step.order].sort((a, b) => num(a) - num(b)), at: Object.keys(sec.runs ?? {}).length };
    } else {
      step = {
        ...s.step,
        ...(s.step.order ? { order: [...s.step.order] } : {}),
        ...(s.step.cands ? { cands: [...s.step.cands] } : {}),
        ...(s.step.kind === 'vote' ? { open: openVoteSeq } : {}),
      };
    }
  }

  const night = s.phase === 'night' && s.night
    ? { step: myNightActing || myWolfNight ? s.night.step : null }
    : null;

  const canActNow = Boolean(me && isHuman(s, me));
  let myTurn = null;
  if (canActNow) {
    if (myNightActing) {
      myTurn = { kind: 'night', why: s.night.step };
    } else if (s.phase === 'day' && s.step?.kind === 'vote' && s.step.order.includes(me) && !s.voted.includes(me)) {
      myTurn = { kind: 'vote', why: s.step.why, cands: [...s.step.cands] };
    } else if (s.phase === 'day' && s.step?.kind === 'run' && s.step.order.includes(me) && !(me in (sec.runs ?? {}))) {
      myTurn = { kind: 'run', why: s.step.why };
    } else if (s.phase === 'day' && act?.seat === me && (act.kind === 'speak' || act.kind === 'choose')) {
      myTurn = { kind: act.kind, why: act.why };
    }
  }

  return {
    phase: s.phase,
    match: s.match,
    day: s.day,
    lang: s.lang,
    n: s.n,
    level: s.level,
    human: me,
    viewer: me,
    role: myRole,
    humans: [...humansOf(s)],
    // Only tell the viewer about their own AI takeover, never expose other seats disconnecting.
    takeover: me && isAiTakenOver(s, me) ? [me] : [],
    seats: [...s.seats],
    cast: { ...s.cast },
    ...(s.pack ? { pack: structuredClone(s.pack) } : {}),
    night,
    step,
    myTurn,
    out: [...s.out],
    voted: [...s.voted],
    deaths: s.deaths.map((d) => ({ ...d, seq: deathSeqBySeat.get(d.seat) ?? 0 })),
    sheriff: s.sheriff,
    badgeLost: Boolean(s.badgeLost),
    badges: viewBadges,
    campaign: s.campaign ? { cands: [...s.campaign.cands] } : null,
    lastNight: [...(s.lastNight ?? [])],
    votes: viewVotes,
    winner: over ? s.winner : null,
    revealed: over && s.revealed ? { ...s.revealed } : null,
    log: over && s.log ? s.log.map((x) => ({ ...x, check: x.check ? { ...x.check } : null, died: [...x.died] })) : null,
    table: {
      runId: s.table.runId,
      // Never expose activeSeat to viewers: binding a taken-over human seat during day would reveal AI control.
      activeSeat: null,
      evictedThroughSeq: evictedPublic ? 1 : 0,
      seats: s.table.seats.map((row) => ({
        seatId: row.seatId,
        // Other seats reflect static human ownership so takeover never flips isHuman in another player's view.
        isHuman: row.seatId === me ? row.isHuman : isHumanSeat(s, row.seatId),
        label: row.label,
        alive: row.alive,
        eliminatedAtSeq: row.alive ? null : (deathSeqBySeat.get(row.seatId) ?? 0),
        channels: row.seatId === me ? [...row.channels] : ['public'],
      })),
      events: viewEvents,
    },
    secret: {
      roles,
      pending: myNightActing ? [me] : [],
      picks: myWolfNight ? { ...sec.picks } : {},
      packRound: myWolfNight ? sec.packRound : 0,
      kill: witchVictimVisible ? sec.kill : null,
      saved: myRole === 'witch' ? Boolean(sec.saved) : false,
      poisoned: myRole === 'witch' ? sec.poisoned : null,
      guarded: myRole === 'guard' ? sec.guarded : null,
      lastGuard: myRole === 'guard' ? sec.lastGuard : null,
      potions: myRole === 'witch' && sec.potions ? { ...sec.potions } : null,
      checks: myRole === 'seer' && Array.isArray(sec.checks) ? sec.checks.filter((c) => c.seer === me).map((c) => ({ ...c })) : [],
      votes: me && sec.votes?.[me] ? { [me]: { target: sec.votes[me].target } } : {},
      runs: me && sec.runs && me in sec.runs ? { [me]: sec.runs[me] } : {},
      dawn: [],
      shot: null,
      log: [],
    },
  };
}
function fmtCountRange(lo, hi, singular, plural) {
  return lo === hi ? `${lo} ${lo === 1 ? singular : plural}` : `${lo}-${hi} ${plural}`;
}
// What a seat needs to count with, in words: how this board is won, what was dealt, how many
// live, who is out so far, whose role the table has shown, and the arithmetic range of living
// roles still possible from those public facts alone. Public facts only (never reads s.secret).
// Every past turn's input is replayed to its seat, so keep each field short.
export function countOf(s) {
  const board = boardOf(s.n, s.level);
  const wolves = WOLF_TEAM.reduce((sum, r) => sum + (board[r] ?? 0), 0);
  const king = ['wolfking', 'whitewolf'].find((r) => board[r]);
  const gods = GODS.filter((r) => board[r]);
  const villagers = board.villager ?? 0;
  const deaths = s.deaths ?? [];
  const living = aliveIds(s).length;
  const { lines: shown, knownWolfOut, knownGodOut, ambigShootOut } = shownMeta(s, board);
  const unrevealedOut = Math.max(0, deaths.length - knownWolfOut - knownGodOut - ambigShootOut);

  // `finishIfWon` runs before every normal day/night step, and night deaths are not buried until
  // dawn. So during night (including a hidden AI night-shoot prompt) and normal day steps, all
  // deaths already in `s.out`/`s.deaths` have survived a win check; only daytime death-resolution
  // steps (`last` words and `shoot`/`claw`/`badge` picks) and `end` skip that assumption.
  const deathSettled = s.phase === 'night'
    || (s.phase === 'day' && s.step?.why !== 'last' && !(s.step?.kind === 'choose' && s.step?.why !== 'direction'));

  const effWolfOut = knownWolfOut + (ambigShootOut >= 2 ? 1 : 0);
  const effGodOut = knownGodOut + (ambigShootOut >= 2 ? 1 : 0);
  const effAmbig = ambigShootOut === 1 ? 1 : 0;

  const solve = (checkOngoing) => {
    let minW = Infinity, maxW = -Infinity;
    let minG = Infinity, maxG = -Infinity;
    let minV = Infinity, maxV = -Infinity;
    let minGood = Infinity, maxGood = -Infinity;
    const maxAliveW = Math.max(0, wolves - effWolfOut);
    const maxAliveG = Math.max(0, gods.length - effGodOut);
    for (let w = 0; w <= maxAliveW; w++) {
      for (let g = 0; g <= maxAliveG; g++) {
        const v = living - w - g;
        if (v < 0 || v > villagers) continue;
        if (effAmbig && (maxAliveW - w) + (maxAliveG - g) < 1) continue;
        const good = g + v;
        if (checkOngoing) {
          if (w <= 0) continue;
          if (edgeWin(s.n)) {
            if (g <= 0 || v <= 0) continue;
          } else if (w >= good) {
            continue;
          }
        }
        if (w < minW) minW = w;
        if (w > maxW) maxW = w;
        if (g < minG) minG = g;
        if (g > maxG) maxG = g;
        if (v < minV) minV = v;
        if (v > maxV) maxV = v;
        if (good < minGood) minGood = good;
        if (good > maxGood) maxGood = good;
      }
    }
    return minW <= maxW ? { minW, maxW, minG, maxG, minV, maxV, minGood, maxGood } : null;
  };

  const bounds = solve(deathSettled) ?? solve(false);
  const wTxt = fmtCountRange(bounds.minW, bounds.maxW, 'wolf', 'wolves');
  const gTxt = fmtCountRange(bounds.minG, bounds.maxG, 'god', 'gods');
  const vTxt = fmtCountRange(bounds.minV, bounds.maxV, 'villager', 'villagers');
  const goodTxt = fmtCountRange(bounds.minGood, bounds.maxGood, 'good', 'good');
  const tail = unrevealedOut > 0
    ? `from ${living} living, ${unrevealedOut} out unrevealed`
    : `from ${living} living`;
  const left = edgeWin(s.n)
    ? `${wTxt}, ${gTxt}, ${vTxt} (${tail})`
    : `${wTxt}, ${goodTxt} (${gTxt}, ${vTxt}; ${tail})`;

  return {
    win: edgeWin(s.n)
      ? 'clear-one-side: wolves win only when every god or every villager is out, not on numbers'
      : 'outnumber: wolves win once they are at least half of the living seats',
    dealt: `${wolves} wolves${king ? ` (one ${king})` : ''}, ${gods.length} gods (${gods.join(', ')}), ${villagers} villager${villagers === 1 ? '' : 's'}`,
    living,
    out: deaths.length ? deaths.map((d) => `${d.seat} (D${d.day} ${d.how})`).join(', ') : 'none',
    ...(shown.length ? { shown: shown.join('; ') } : {}),
    left,
  };
}
// The seats whose role a public line has shown: one that exploded, and one that took a seat down
// with it. A seat that holds its shot is told so alone, so it is not listed. The shooter is kept
// with the death, since the table drops its oldest events; a match saved before that has only the
// table's line, and may also hold a public line for a shot not taken.
function shownMeta(s, board) {
  const said = s.table.events.filter((e) => e.channel === 'public' && ['shot', 'noshot'].includes(e.action?.kind));
  const shooters = new Set([...s.deaths.map((d) => d.by), ...said.map((e) => e.action.meta.by)]);
  const lines = [];
  let knownWolfOut = 0;
  let knownGodOut = 0;
  let ambigShootOut = 0;
  for (const { seat, how, day } of s.deaths) {
    if (how === 'explode') {
      knownWolfOut += 1;
      lines.push(`${seat} is ${s.deaths.some((x) => x.how === 'claw' && x.day === day) ? 'the whitewolf' : 'a wolf'}`);
    } else if (shooters.has(num(seat))) {
      if (board.wolfking && board.hunter) ambigShootOut += 1;
      else if (board.wolfking) knownWolfOut += 1;
      else knownGodOut += 1;
      lines.push(`${seat} is the hunter${board.wolfking ? ' or the wolfking' : ''}`);
    }
  }
  return { lines, knownWolfOut, knownGodOut, ambigShootOut };
}
const VOTE_NAMES = { sheriff: 'sheriff vote', sheriffpk: 'sheriff runoff', day: 'vote', pk: 'runoff' };
const TASK_PURPOSE = { night: 'An AI seat takes its night action', speak: 'An AI seat speaks in the day', vote: 'An AI seat votes', choose: 'An AI seat picks a seat', run: 'An AI seat decides about the sheriff election' };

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

  // Monotonic per-match step counter: bumped only when a new night/day step opens (never on
  // concurrent human votes, campaign runs, wolf signals, or seat takeovers) so multiplayer AI
  // idempotency keys stay identical across lead failover.
  const bumpTurn = (s) => { s.turnId = (s.turnId ?? 0) + 1; };

  // ---- night
  function enterStep(s, t, step, rng) {
    s.night = { step };
    bumpTurn(s);
    const sec = s.secret;
    if (step === 'guard') sec.pending = roleAlive(s, (r) => r === 'guard');
    else if (step === 'wolves') {
      // The first wolf to answer hears nothing of the others until morning, so another one opens
      // each night: the next in seat order after last night's.
      const wolves = roleAlive(s, isWolf);
      const ai = wolves.filter((id) => !isHuman(s, id));
      const humans = wolves.filter((id) => isHuman(s, id));
      const rotate = (list) => {
        if (!list.length) return [];
        const lead = list.find((id) => num(id) > num(sec.packLead ?? 'seat_0')) ?? list[0];
        sec.packLead = lead;
        const at = list.indexOf(lead);
        return [...list.slice(at), ...list.slice(0, at)];
      };
      sec.packRound = 1;
      if (ai.length) sec.pending = [...rotate(ai), ...humans];
      else {
        if (!humans.length) sec.packLead = null;
        sec.pending = rotate(humans);
      }
    } else if (step === 'seer') sec.pending = roleAlive(s, (r) => r === 'seer');
    else {
      const witch = roleAlive(s, (r) => r === 'witch')[0];
      sec.pending = witch && (sec.potions.save || sec.potions.poison) ? [witch] : [];
      if (sec.pending.length && sec.potions.save && sec.kill) {
        sec.witchSaw = sec.kill;
        say(t, s, 'night', { channel: 'private:' + witch, text: `Tonight the wolves attacked ${label(sec.kill)}.`, action: { kind: 'victim', target: sec.kill } });
      }
    }
    if (!sec.pending.length) nextStep(s, t, rng);
  }

  // Whom the pack attacks: one vote each, the player's like any other; the most votes win, and a tie
  // is drawn with the match's own random numbers, so a reload or a retry draws the same seat.
  function packKill(s, rng) {
    const { picks } = s.secret;
    const tally = {};
    for (const id of Object.values(picks)) if (id) tally[id] = (tally[id] || 0) + 1;
    const top = Math.max(0, ...Object.values(tally));
    const tied = Object.keys(tally).filter((id) => tally[id] === top).sort((a, b) => num(a) - num(b));
    return { kill: tied.length > 1 ? tied[rng.int(tied.length)] : tied[0] ?? null, tie: tied.length > 1,
      votes: Object.entries(picks).filter(([, id]) => id).map(([by, id]) => [num(by), num(id)]) };
  }

  function nextStep(s, t, rng) {
    if (s.night.step === 'wolves') {
      const sec = s.secret;
      // The same wolves answer again, in the same order, now with everything the first round said.
      if (sec.packRound < PACK_ROUNDS && new Set(Object.values(sec.picks)).size > 1) {
        sec.packRound++;
        bumpTurn(s);
        sec.pending = Object.keys(sec.picks);
        sec.picks = {};
        return;
      }
      const { kill, votes, tie } = packKill(s, rng);
      sec.kill = kill;
      if (kill) {
        const count = Object.values(sec.picks).filter((id) => id === kill).length;
        say(t, s, 'night', { channel: 'wolves', text: `The pack attacks ${label(kill)} tonight${tie ? `, drawn by lot from a tie at ${count} each` : ''}.`,
          action: { kind: 'attack', target: kill, ...(votes ? { meta: { votes, tie } } : {}) } });
      }
    }
    leaveStep(s, t, rng);
  }
  function leaveStep(s, t, rng) {
    const order = nightSteps(s.n, s.level);
    const i = order.indexOf(s.night.step);
    // An AI seat that goes out without last words and may shoot decides now, and the shot follows the
    // news at dawn: asked after the news, the extra wait told the player what that seat was, shot or
    // not. Not on night 1, where last words carry the shot and the election comes before the news.
    // Before the seer's step: a player who is the seer would notice a wait after their own check.
    if (s.day > 1 && !s.secret.shot && s.night.step === order.filter((x) => x !== 'seer').at(-1)) {
      const shooter = nightDeaths(s).find((d) => !isHuman(s, d.seat) && mayShoot(s, d.seat, d.how))?.seat;
      if (shooter) {
        s.secret.shot = { seat: shooter, asked: true };
        bumpTurn(s);
        if (chooseOptions(s, shooter, 'shoot').length) return;
        s.secret.shot = { seat: shooter, target: null };
      }
    }
    if (i + 1 < order.length) enterStep(s, t, order[i + 1], rng);
    else dawn(s, t, rng);
  }

  function startNight(s, t, rng) {
    s.phase = 'night';
    s.step = null;
    s.queue = [];
    Object.assign(s.secret, { pending: [], picks: {}, packRound: 0, kill: null, witchSaw: null, saved: false, poisoned: null, guarded: null, shot: null });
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
    const died = nightDeaths(s);
    const check = sec.checks.find((c) => c.night === s.day);
    sec.log.push({ night: s.day, guard: sec.guarded, kill: sec.kill, witchSaw: sec.witchSaw ?? null, saved: sec.saved, poison: sec.poisoned,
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
    if (mayShoot(s, seat, how)) items.push(s.secret.shot?.seat === seat ? { do: 'shot', seat, target: s.secret.shot.target } : { do: 'choose', why: 'shoot', seat });
    if (how === 'explode' && role === 'whitewolf') items.push({ do: 'choose', why: 'claw', seat });
    if (s.sheriff === seat) items.push({ do: 'choose', why: 'badge', seat });
    items.push({ do: 'bury', seat });
    return items;
  }
  function kill(s, t, seat, how, by) {
    if (s.out.includes(seat)) return;
    s.out.push(seat);
    // Public cause only: a poisoning reads as a night death, so nobody learns the witch acted.
    // seq: the line that tells the table, always the next one written, so the page can wait for it.
    s.deaths.push({ seq: s.table.nextSeq, seat, day: s.day, how: how === 'poison' ? 'night' : how, ...(by ? { by: num(by) } : {}) });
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
      const dyingNow = next && (next.do === 'bury' || next.do === 'choose' || next.do === 'shot' || (next.do === 'speak' && next.why === 'last'));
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
        askElection(s, 'run', alive);
        return;
      }
      case 'withdraw':
        askElection(s, 'withdraw', item.cands);
        return;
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
          if (isHuman(s, s.sheriff)) { s.step = { kind: 'choose', why: 'direction', seat: s.sheriff }; bumpTurn(s); return; }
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
        bumpTurn(s);
        return;
      }
      case 'vote': {
        const voters = (item.voters ?? alive).filter((id) => alive.includes(id));
        const cands = (item.cands ?? alive).filter((id) => alive.includes(id));
        if (!voters.length || !cands.length) return;
        s.voted = [];
        s.secret.votes = {};
        const { seq: open } = say(t, s, 'vote', { channel: 'public', text: `Day ${s.day}: time to vote (${item.why}).`, action: { kind: 'vote-open', meta: { why: item.why } } });
        s.step = { kind: 'vote', why: item.why, order: voters, at: 0, cands, open };
        bumpTurn(s);
        return;
      }
      case 'choose': {
        if (item.why !== 'badge' && item.why !== 'claw' && !chooseOptions(s, item.seat, item.why).length) return;
        s.step = { kind: 'choose', why: item.why, seat: item.seat };
        bumpTurn(s);
        return;
      }
      case 'shot':
        shoot(s, t, item.seat, item.target);
        return;
      case 'bury':
        if (t.getSeat(item.seat)?.alive) t.eliminateSeat(item.seat);
        return;
      default:
    }
  }

  // ---- the election. Every living seat is asked, the players first, and the answers stay in the
  // secret until the last one is in, so nobody (the page included) learns a choice early.
  function askElection(s, why, seats) {
    s.secret.runs = {};
    s.step = { kind: 'run', why, order: [...seats].sort((a, b) => (isHuman(s, b) ? 1 : 0) - (isHuman(s, a) ? 1 : 0) || num(a) - num(b)), at: 0 };
    bumpTurn(s);
  }
  function runMove(s, t, actor, choice, rng) {
    s.secret.runs[actor] = choice;
    while (s.step.at < s.step.order.length && s.step.order[s.step.at] in s.secret.runs) s.step.at++;
    if (s.step.at < s.step.order.length) { bindNext(s, t); return; }
    const { why, order } = s.step;
    const by = (c) => order.filter((id) => s.secret.runs[id] === c).sort((a, b) => num(a) - num(b));
    s.step = null;
    if (why === 'run') openCampaign(s, t, by('run'), rng); else closeCampaign(s, t, by('withdraw'));
    s.secret.runs = {};
    go(s, t, rng);
  }
  const names = (seats) => seats.map(label).join(', ');
  // The badge goes to a seat, or is lost for good (null). seq: the line that tells the table.
  function setBadge(s, seat, seq = s.table.nextSeq) {
    s.sheriff = seat;
    if (!seat) s.badgeLost = true;
    s.badges.push({ seq, seat });
  }
  function loseBadge(s, t, text) {
    setBadge(s, null);
    say(t, s, 'campaign', { channel: 'public', text, action: { kind: 'badge-lost' } });
  }
  function electAlone(s, t, seat, text) {
    setBadge(s, seat);
    say(t, s, 'campaign', { channel: 'public', text, action: { kind: 'sheriff', target: seat, meta: { why: 'alone' } } });
  }
  function openCampaign(s, t, cands, rng) {
    s.campaign = { cands };
    if (!cands.length) { loseBadge(s, t, 'Nobody runs for sheriff: the badge is lost.'); return; }
    if (cands.length === 1) { electAlone(s, t, cands[0], `Only ${label(cands[0])} runs for sheriff and is elected without a vote.`); return; }
    say(t, s, 'campaign', { channel: 'public', text: `Running for sheriff: ${names(cands)}.`, action: { kind: 'campaign', meta: { cands: cands.map(num) } } });
    const order = clockwise(s, cands[rng.int(cands.length)]).filter((id) => cands.includes(id));
    s.queue.unshift({ do: 'speak', why: 'campaign', order }, { do: 'withdraw', cands });
  }
  // Only the seats that never ran may vote, so a table where everyone ran has no voters.
  function closeCampaign(s, t, gone) {
    const ran = s.campaign.cands;
    const cands = ran.filter((id) => !gone.includes(id));
    s.campaign = { cands };
    if (gone.length) say(t, s, 'campaign', { channel: 'public', text: `Withdrawn: ${names(gone)}.`, action: { kind: 'withdraw', meta: { seats: gone.map(num) } } });
    const voters = aliveIds(s).filter((id) => !ran.includes(id));
    if (!cands.length) loseBadge(s, t, 'Every candidate withdrew: the badge is lost.');
    else if (cands.length === 1) electAlone(s, t, cands[0], `${label(cands[0])} is the last candidate and is elected without a vote.`);
    else if (!voters.length) loseBadge(s, t, 'Everyone ran, so nobody may vote: the badge is lost.');
    else s.queue.unshift({ do: 'vote', why: 'sheriff', cands, voters });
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
    // open and seq: the lines that opened this vote and that tell its result.
    s.votes.push({ open: st.open, seq: s.table.nextSeq, day: s.day, why: st.why, ballots: st.order.map((v) => [num(v), sec.votes[v].target ? num(sec.votes[v].target) : 0]),
      out: out ? num(out) : 0 });
    s.step = null;
    s.voted = [];
    sec.votes = {};
    const tied = top > 0 && leaders.length > 1 ? leaders.sort((a, b) => num(a) - num(b)) : [];
    if (st.why === 'sheriff' || st.why === 'sheriffpk') {
      if (out) {
        setBadge(s, out);
        say(t, s, 'sheriff', { channel: 'public', text: `${label(out)} is elected sheriff.`, action: { kind: 'sheriff', target: out, meta: { why: st.why } } });
      } else if (st.why === 'sheriff' && tied.length) {
        say(t, s, 'sheriff', { channel: 'public', text: `Tie for sheriff: ${tied.map(label).join(', ')} speak again.`, action: { kind: 'tie', meta: { why: st.why, tied: tied.map(num) } } });
        s.queue.unshift({ do: 'speak', why: 'sheriffpk', order: tied }, { do: 'vote', why: 'sheriffpk', cands: tied, voters: st.order });
      } else {
        setBadge(s, null);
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
      if (!isHuman(s, actor) || packSize > 1) {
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
  const batched = (s, a) => a && !isHuman(s, a.seat) && (a.kind === 'vote' || a.kind === 'run' || (a.kind === 'night' && s.night.step === 'wolves'));
  function bindNext(s, t) {
    const a = current(s);
    if (batched(s, a) && !s.table.activeSeat) t.beginSeatTurn(a.seat);
  }
  const afterNightMove = (s, t, rng) => {
    const step = s.night.step;
    s.secret.pending.shift();
    if (!s.secret.pending.length) nextStep(s, t, rng);
    if (s.phase === 'night' && s.night.step === step && s.secret.pending.length) bindNext(s, t);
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
  function explode(s, t, actor, rng) {
    if (s.table.activeSeat) t.endSeatTurn({ advanceCursor: false });
    const during = s.step.why;
    const campaign = during === 'campaign' || during === 'sheriffpk';
    kill(s, t, actor, 'explode');
    say(t, s, during, { channel: 'public', text: `${label(actor)} reveals as a wolf and explodes: the day ends.`, action: { kind: 'explode', target: actor } });
    s.step = null;
    s.queue = dying(s, actor, 'explode', true);
    if (campaign) {
      setBadge(s, null, s.table.nextSeq - 1);
      s.queue.push({ do: 'announce', talk: false });
    }
    go(s, t, rng);
  }

  function voteMove(s, actor, target, reason) {
    s.secret.votes[actor] = { target, reason: reason || '' };
    s.voted.push(actor);
  }
  function afterVote(s, t, rng) {
    while (s.step.at < s.step.order.length && s.voted.includes(s.step.order[s.step.at])) s.step.at++;
    if (s.step.at >= s.step.order.length) tally(s, t, rng);
    else bindNext(s, t);
  }

  function shoot(s, t, actor, target) {
    if (target) {
      kill(s, t, target, 'shot', actor);
      say(t, s, 'day', { channel: 'public', text: `${label(actor)} shoots ${label(target)}.`, action: { kind: 'shot', target, meta: { by: num(actor) } } });
      s.queue.unshift(...dying(s, target, 'shot', true));
    } else {
      // Said to the seat alone: in public it would name the hunter or the wolfking.
      say(t, s, 'day', { channel: 'private:' + actor, text: 'You do not shoot.', action: { kind: 'noshot', meta: { by: num(actor) } } });
    }
  }
  function chooseMove(s, t, actor, target, rng) {
    if (s.phase === 'night') { s.secret.shot = { seat: actor, target }; leaveStep(s, t, rng); return; }
    const why = s.step.why;
    s.step = null;
    if (why === 'shoot') shoot(s, t, actor, target);
    else if (why === 'claw' && target) {
      kill(s, t, target, 'claw');
      say(t, s, 'day', { channel: 'public', text: `${label(actor)} takes ${label(target)} down too.`, action: { kind: 'claw', target, meta: { by: num(actor) } } });
      s.queue.unshift(...dying(s, target, 'claw', true));
    } else if (why === 'badge') {
      setBadge(s, target || null);
      say(t, s, 'day', { channel: 'public', text: target ? `${label(actor)} hands the badge to ${label(target)}.` : `${label(actor)} tears up the badge.`,
        action: { kind: 'badge', target: target || null, meta: { by: num(actor) } } });
    }
    go(s, t, rng);
  }

  // ---- AI commands: a model answer advances the seat's cursor, a fallback leaves it for the retry
  const aiValidate = (kind) => (s) => {
    const a = current(s);
    if (!a || a.kind !== kind || isHuman(s, a.seat)) return 'Not an AI seat\'s turn';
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
        const line = s.night.step === 'wolves' ? args.packChat : '';
        nightMove(s, t, actor, use, target, rng, false, line);
        if (args.privateNote) t.pushThought(actor, { round: s.day, phase: 'night', text: args.privateNote, target });
        t.endSeatTurn({ advanceCursor: model });
        afterNightMove(s, t, rng);
        return [{ type: 'night:acted' }];
      }
      if (kind === 'speak') {
        speakMove(s, t, actor, args.speech.trim(), seatOf(args.suspect), args.privateNote, !model, claimOf(s, actor, args));
        t.endSeatTurn({ advanceCursor: model });
        if (model && args.explode === true && canExplode(s, actor)) explode(s, t, actor, rng);
        else {
          if (model && shotNext(s, actor)) {
            const target = seatOf(args.shootSeat);
            s.queue[0] = { do: 'shot', seat: actor, target: chooseOptions(s, actor, 'shoot').includes(target) ? target : null };
          }
          afterSpeak(s, t, rng);
        }
        return [{ type: 'speech', seat: actor }];
      }
      if (kind === 'run') {
        if (args.privateNote) t.pushThought(actor, { round: s.day, phase: 'campaign', text: args.privateNote });
        t.endSeatTurn({ advanceCursor: model });
        runMove(s, t, actor, args.choice, rng);
        return [{ type: 'run' }];
      }
      if (kind === 'choose') {
        const { why } = current(s);
        const allowed = chooseOptions(s, actor, why);
        const pick = T.validateSeatTarget(seatOf(args.target), allowed, { allowAbstain: why !== 'claw', fallback: why === 'claw' ? 'first' : 'abstain', rng }).target ?? null;
        if (args.privateNote) t.pushThought(actor, { round: s.day, phase: why, text: args.privateNote, target: pick });
        t.endSeatTurn({ advanceCursor: model });
        chooseMove(s, t, actor, pick, rng);
        return [{ type: 'chose', seat: actor }];
      }
      const allowed = s.step.cands.filter((id) => id !== actor);
      const target = T.validateSeatTarget(seatOf(args.target), allowed, { allowAbstain: true, fallback: 'abstain', rng }).target ?? null;
      voteMove(s, actor, target, args.privateReason);
      t.endSeatTurn({ advanceCursor: model });
      afterVote(s, t, rng);
      return [{ type: 'voted', seat: actor }];
    };
  }
  // The rule-book move, filled by autoMove: what a seat plays in the local preview (no contexts).
  const autoCommand = (kind) => ({
    description: `One AI seat plays its fallback: ${kind}`,
    sources: ['system'],
    schema: AUTO_SCHEMA[kind],
    validate: aiValidate(kind),
    apply: aiApply(kind, false),
  });
  // The seats a night step may pick, told to the seat as options.
  function nightOptions(s, seat) {
    const step = s.night.step;
    return aliveIds(s).filter((id) => (step === 'wolves' ? !isWolf(s.secret.roles[id]) : step === 'guard' ? id !== s.secret.lastGuard : id !== seat));
  }
  // The seats to pick from where the step cannot go without one: no seat is ever picked for a model.
  const mustPick = (s, a) => (a.kind === 'night' && ['wolves', 'seer'].includes(s.night.step) ? nightOptions(s, a.seat)
    : a.kind === 'choose' && a.why === 'claw' ? chooseOptions(s, a.seat, a.why) : null);
  // A seat's answer. The platform has checked its fields against the tool; the rules check the rest,
  // and a refusal is what the seat is told on its retry.
  const toolCommand = (name) => ({
    description: `One AI seat answers with ${name}`,
    sources: ['model'],
    schema: SEAT_TOOLS[name].schema,
    validate(s, args) {
      const base = aiValidate(STEP_TASK[name])(s);
      if (base) return base;
      if (toolFor(s) !== name) return `This turn calls ${toolFor(s)}.`;
      if ('speech' in args && !args.speech.trim()) return 'speech was empty: it is what the table hears.';
      const options = mustPick(s, current(s));
      return options && !options.includes(args.target) ? `target must be one of ${options.join(', ')}.` : null;
    },
    apply: (s, args, ctx) => aiApply(STEP_TASK[name], true)(s, fitAnswer(args, current(s).why), ctx),
  });

  const resolveHuman = (s, seat) => {
    if (seat !== undefined) return isHuman(s, seat) ? seat : null;
    const list = humansOf(s);
    return list.length === 1 && isHuman(s, list[0]) ? list[0] : null;
  };
  const humanValidate = (kind) => (s, args) => {
    const actor = resolveHuman(s, args?.seat);
    const a = current(s);
    return actor && a && a.kind === kind && a.seat === actor ? null : 'Not your turn';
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
      ...(isWolf(role) ? { packmates: packOf(s, seatId) } : {}),
      people: seatPeople(s),
      language: s.lang,
      persona: personaOf(s, seatId).play,
    };
  }
  const packOf = (s, seatId) => s.seats.filter((id) => id !== seatId && isWolf(s.secret.roles[id]));
  const seatPeople = (s) => Object.fromEntries(s.seats.map((id) => [id, `${label(id)} (${personaOf(s, id).label})`]));
  // A match dealt before the current brief keeps its first brief in the record. Each turn of
  // such a match carries what changed since (the persona, the seat names, the playbook pointer),
  // which replaces the old; the role and the rest of the brief stand. A current brief needs
  // nothing, so its turns stay small.
  function briefUpdate(s, seatId) {
    const event = s.table.channel && s.table.events.find((e) => e.kind === 'brief' && e.channel === `private:${seatId}`);
    if (!event) return null;
    let stored;
    try { stored = JSON.parse(event.text); } catch { return null; }
    const now = { persona: personaOf(s, seatId).play, people: seatPeople(s), playbook: playbookFor(s.secret.roles[seatId]) };
    const changed = Object.entries(now).filter(([k, v]) => JSON.stringify(stored[k]) !== JSON.stringify(v));
    return changed.length ? Object.fromEntries(changed) : null;
  }
  // What a player at a real table never forgets. The brief, the private lines and the early days are
  // in the seat's stream, but once the platform summarises that stream they are only as good as the
  // summary, so the game states them itself. In matches of three and four days the summary kept them.
  function seatSelf(s, seatId) {
    const { roles, log, checks, potions } = s.secret;
    const role = roles[seatId];
    const did = role === 'seer' ? checks.map((c) => [c.night, `${c.target} is ${c.wolf ? 'a wolf' : 'good'}`])
      : role === 'guard' ? log.filter((n) => n.guard).map((n) => [n.night, `guarded ${n.guard}`])
        : role === 'witch' ? log.flatMap((n) => [
          ...(n.saved ? [[n.night, `saved ${n.kill}`]] : n.witchSaw ? [[n.night, `wolves attacked ${n.witchSaw} (did not save)`]] : []),
          ...(n.poison ? [[n.night, `poisoned ${n.poison}`]] : []),
        ]) : [];
    return {
      role,
      ...(isWolf(role) ? { packmates: Object.fromEntries(packOf(s, seatId).map((id) => [id, s.out.includes(id) ? 'out' : 'alive'])) } : {}),
      ...(role === 'witch' ? { potionsLeft: Object.keys(potions).filter((k) => potions[k]) } : {}),
      ...(did.length ? { did: did.map(([night, what]) => `night ${night}: ${what}`) } : {}),
    };
  }
  // The finished days in short: every vote as "voters > target", and who went out. A seat gets it with
  // its day speech and its first night turn, not every turn: it grows by a line a day and every copy
  // stays in the seat's stream. A summary keeps the last two turns whole, so whichever turn it falls
  // on, a living seat still has the table in one of them or in the turn itself.
  function pastDays(s) {
    return Array.from({ length: s.day - 1 }, (_, i) => i + 1).map((day) => {
      const votes = s.votes.filter((v) => v.day === day).map((v) => {
        const by = new Map();
        for (const [voter, target] of v.ballots) by.set(target, [...(by.get(target) ?? []), voter]);
        return `${VOTE_NAMES[v.why]} ${[...by].map(([target, from]) => `${from.join(' ')} > ${target || 'nobody'}`).join(', ')}`;
      });
      const out = s.deaths.filter((d) => d.day === day).map((d) => `seat ${num(d.seat)} (${d.how})`);
      return `day ${day}: ${[...votes, `out ${out.join(', ') || 'nobody'}`].join('; ')}`;
    });
  }
  // Finished nights' wolf pack chat: Night 1 (initial role split) plus the latest finished night,
  // one latest line per speaking wolf, fair-share capped per night so ordinary games keep full
  // role-split plans while worst-case long matches stay bounded. Sent on the pastDays cadence.
  const PACK_TALK_NIGHT_CHARS = 90;
  function packTalkNight(events, round) {
    const byWolf = new Map();
    for (const e of events) {
      if (e.channel === 'wolves' && e.kind === 'chat' && e.text && e.round === round) {
        byWolf.set(e.speaker, e.text.trim());
      }
    }
    const entries = [...byWolf.entries()].filter(([, text]) => text);
    if (!entries.length) return null;
    // Fair-share the night budget so short acks leave full room for the main plan line.
    const cap = new Map();
    let rem = PACK_TALK_NIGHT_CHARS;
    let left = entries.map(([seat, text]) => ({ seat, text }));
    while (left.length) {
      const share = Math.max(1, Math.floor(rem / left.length));
      const next = [];
      let used = 0;
      for (const item of left) {
        if (item.text.length <= share) {
          cap.set(item.seat, item.text);
          used += item.text.length;
        } else {
          next.push(item);
        }
      }
      if (next.length === left.length) {
        for (const item of next) {
          const take = Math.max(1, Math.floor(rem / next.length));
          cap.set(item.seat, item.text.length > take ? `${item.text.slice(0, Math.max(1, take - 1))}…` : item.text);
        }
        break;
      }
      rem -= used;
      left = next;
    }
    return `N${round}: ${entries.map(([seat]) => `${num(seat)} ${cap.get(seat)}`).join('; ')}`;
  }
  function packTalk(s) {
    const nights = s.day <= 2 ? [1] : [1, s.day - 1];
    return nights.map((r) => packTalkNight(s.table.events, r)).filter(Boolean);
  }
  function seatNow(s, seatId, task, tool) {
    const role = s.secret.roles[seatId];
    const a = current(s);
    const why = a?.seat === seatId ? a.why : null;
    const periodic = s.day > 1 && ((task === 'speak' && why === 'day') || (why === 'shoot' && s.phase === 'night') || (task === 'night' && !(why === 'wolves' && s.secret.packRound > 1)));
    const packChats = periodic && isWolf(role) ? packTalk(s) : [];
    return {
      day: s.day,
      count: countOf(s),
      sheriff: s.sheriff,
      task,
      tool,
      ...(why ? { why } : {}),
      ...(task === 'night' ? { nightStep: s.night?.step ?? null } : {}),
      ...(task === 'night' && isWolf(role) && s.night?.step === 'wolves' ? { packRound: s.secret.packRound } : {}),
      ...(task === 'night' && role === 'witch' ? { potions: { ...s.secret.potions }, canSaveSelf: s.day === 1 } : {}),
      ...(task === 'night' && s.night?.step ? { options: nightOptions(s, seatId) } : {}),
      ...(task === 'vote' && s.step?.cands ? { candidates: s.step.cands.filter((id) => id !== seatId) } : {}),
      ...((task === 'choose' && why) || tool === 'last_words_shot' ? { options: chooseOptions(s, seatId, task === 'choose' ? why : 'shoot') } : {}),
      ...(task === 'choose' && s.phase === 'night' ? { outTonight: nightDeaths(s).map((d) => d.seat) } : {}),
      ...(task === 'speak' && a?.seat === seatId && s.step?.kind === 'speak' ? { speakingOrder: speakingOrder(s.step) } : {}),
      ...(periodic ? { pastDays: pastDays(s) } : {}),
      ...(packChats.length ? { packTalk: packChats } : {}),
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
    for (const [tool, task] of Object.entries(STEP_TASK)) {
      steps[`${tool}_${ctx}`] = T.defineTableStep({
        context: ctx, tool, purpose: TASK_PURPOSE[task], input: 'channel',
        repairHint: (_s, _input, spec) => repairLine(tool, spec),
        // A host without the card stream sends each seat the events since its last turn, and its
        // brief every turn: its history keeps the earlier turns. A whole record every turn would
        // pile up in that history, about three times faster.
        now: (s, _input, { seatId }) => ({ ...seatNow(s, seatId, task, tool), ...(s.table.channel ? { you: seatSelf(s, seatId) } : { brief: { seatId, ...seatBrief(s, seatId) } }) }),
        // No automatic fallback: a seat that fails stops the table, and the player chooses to
        // retry or switch that seat's model.
      });
    }
  }

  const freshSecret = () => ({ roles: {}, pending: [], picks: {}, kill: null, witchSaw: null, saved: false, poisoned: null, guarded: null, shot: null, lastGuard: null, packLead: null,
    potions: { save: true, poison: true }, checks: [], votes: {}, runs: {}, dawn: [], log: [] });
  const seatRows = (s, roles) => s.seats.map((id) => ({
    seatId: id, isHuman: isHuman(s, id), ...(isHuman(s, id) ? {} : { contextId: s.ctx[id] }),
    channels: roles ? channels(id, roles[id]) : ['public'], label: label(id),
  }));
  const LOBBY = { n: 6, human: 'seat_1' };
  const lobbySeats = ALL_SEATS.slice(0, LOBBY.n);
  const lobbyCtx = Object.fromEntries(lobbySeats.filter((id) => id !== LOBBY.human).map((id, i) => [id, AI_CONTEXTS[i]]));

  return {
    // A new id, not a saveVersion bump: matches saved under 'wolf-table' and their pending turns
    // name tools and steps that no longer exist, so this game must not read them. The page lists them.
    id: 'wolf-table-2',
    saveVersion: 1,
    initial: (seed) => {
      const s = {
        phase: 'lobby', seed: String(seed), match: 0, day: 0, turnId: 0, lang: 'en', n: LOBBY.n, level: 'easy', human: LOBBY.human, humans: [LOBBY.human], takeover: [], seats: lobbySeats,
        ctx: lobbyCtx, cast: {}, night: null, step: null, queue: [], out: [], voted: [], deaths: [], sheriff: null, badgeLost: false, badges: [],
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
      phase: s.phase, match: s.match, day: s.day, n: s.n, level: s.level, human: s.human, humans: humansOf(s), takeover: takeoverOf(s), seats: s.seats, cast: s.cast,
      nightStep: s.phase === 'night' ? s.night.step : null, step: s.step, out: s.out, voted: s.voted, deaths: s.deaths,
      sheriff: s.sheriff, votes: s.votes, winner: s.winner, revealed: s.revealed, log: s.log, table: tableOf(s).publicView(),
    }),
    commands: {
      deal: {
        description: 'Deal roles for a board and start the first night',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['players', 'level', 'prefer', 'lang'],
          properties: { players: { enum: SIZES }, level: { enum: LEVELS }, prefer: { enum: ['random', ...ROLES] }, lang: { type: 'string', maxLength: 16 }, pack: { type: 'object' }, mix: { type: 'object' },
            humans: { type: 'array', items: { enum: ALL_SEATS }, uniqueItems: true },
            cast: { type: 'object' } } },
        validate(s, { players, level, pack, mix, humans }) {
          if (s.phase !== 'lobby' && s.phase !== 'end') return 'A match is already running';
          if (!BOARDS[players]?.[level]) return 'No such board';
          if (pack && !readPack(pack, { dealt: true }).pack) return 'This character pack cannot be read';
          if (mix && !readMix(mix, { n: players, own: PERSONAS }).mix) return 'This cast cannot be read';
          if (humans !== undefined) {
            const seats = ALL_SEATS.slice(0, players);
            if (!humans.every((id) => seats.includes(id))) return 'Human seat is not at this table';
            if (players - humans.length > AI_CONTEXTS.length) return 'Too many AI seats for this table';
          }
          return null;
        },
        apply(s, { players, level, prefer, lang, pack: raw, mix: picked, humans: givenHumans, cast: givenCast }, { rng }) {
          const board = BOARDS[players][level];
          const deck = Object.entries(board).flatMap(([r, k]) => Array(k).fill(r));
          const seats = ALL_SEATS.slice(0, players);
          const humanList = givenHumans === undefined ? [seats[rng.int(players)]] : seats.filter((id) => givenHumans.includes(id));
          const human = humanList[0] ?? null;
          const roles = {};
          if (human && prefer !== 'random' && deck.includes(prefer)) { deck.splice(deck.indexOf(prefer), 1); roles[human] = prefer; }
          for (let i = deck.length - 1; i > 0; i--) { const j = rng.int(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
          for (const id of seats) if (!roles[id]) roles[id] = deck.shift();
          const pack = raw ? readPack(raw, { dealt: true }).pack : null;
          const mix = picked ? readMix(picked, { n: players, own: PERSONAS }).mix : null;
          let pool = mix ? [...mix.ids] : pack ? pack.people.map((p) => p.key) : Object.keys(PERSONAS);
          // A picked cast has nobody to spare: with the empty places the draw takes as many numbers
          // as any other, and the match after it runs the same.
          while (pool.length < PACK_PEOPLE) pool.push(null);
          for (let i = pool.length - 1; i > 0; i--) { const j = rng.int(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
          pool = pool.filter(Boolean);
          // The player's person changes places with whoever was drawn for that seat.
          if (human && mix?.mine) { const at = seats.indexOf(human), from = pool.indexOf(mix.mine); [pool[at], pool[from]] = [pool[from], pool[at]]; }
          let castMap = Object.fromEntries(seats.map((id, i) => [id, pool[i]]));
          if (!pack && !mix && givenCast && typeof givenCast === 'object' && !Array.isArray(givenCast)) {
            const entries = Object.entries(givenCast);
            const used = new Set();
            let valid = entries.length > 0;
            for (const [seatId, key] of entries) {
              if (!seats.includes(seatId) || typeof key !== 'string' || !Object.hasOwn(PERSONAS, key) || used.has(key)) {
                valid = false;
                break;
              }
              used.add(key);
            }
            if (valid) {
              const rest = pool.filter((k) => !used.has(k));
              castMap = Object.fromEntries(seats.map((id) => [id, Object.hasOwn(givenCast, id) ? givenCast[id] : rest.shift()]));
            }
          }
          s.match++;
          Object.assign(s, {
            n: players, level, human, humans: humanList, takeover: [], seats,
            ctx: Object.fromEntries(seats.filter((id) => !humanList.includes(id)).map((id, i) => [id, AI_CONTEXTS[i]])),
            cast: castMap,
            day: 1, turnId: 0, lang, night: null, step: null, queue: [], out: [], voted: [], deaths: [], sheriff: null, badgeLost: false, badges: [],
            campaign: null, lastNight: [], votes: [], winner: null, revealed: null, log: null,
          });
          // Kept whole in the match: the DLC may be off, gone or changed the next time it is opened.
          const kept = mix ? mix.pack : pack ? castFrom(pack, Object.values(s.cast)) : null;
          if (kept) s.pack = kept; else delete s.pack;
          s.secret = { ...freshSecret(), roles };
          // A table saved before the stream records nowhere: the next match starts on a stream one.
          if (!s.table.channel) s.table = T.createTableState({ runId: 'lobby', seats: seatRows(s, null), limits: TABLE_LIMITS, channel: true });
          fitLimits(s);
          const t = tableOf(s);
          t.resetRun(T.deriveRunId(s.seed, s.match), seatRows(s, roles));
          for (const id of seats) if (!isHuman(s, id)) t.pushBrief(id, { seatId: id, ...seatBrief(s, id) });
          const wolves = seats.filter((id) => isWolf(roles[id]));
          say(t, s, 'deal', { channel: 'wolves', text: `The wolves are ${wolves.map((id) => `${label(id)} (${roles[id]})`).join(', ')}.`, action: { kind: 'pack' } });
          startNight(s, t, rng);
          return [{ type: 'deal', match: s.match }];
        },
      },
      takeover: {
        description: 'Temporarily hand a human seat to AI control',
        sources: ['player', 'system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { enum: ALL_SEATS } } },
        validate(s, { seat }) {
          if (s.phase === 'lobby' || s.phase === 'end') return 'No match is running';
          if (!isHumanSeat(s, seat)) return 'Not a human seat';
          if (isAiTakenOver(s, seat)) return 'Seat is already taken over by AI';
          return null;
        },
        apply(s, { seat }, { rng }) {
          if (!Array.isArray(s.humans)) s.humans = humansOf(s);
          if (!Array.isArray(s.takeover)) s.takeover = [];
          s.takeover.push(seat);
          const t = tableOf(s);
          const row = s.table.seats.find((x) => x.seatId === seat);
          // Bind a dedicated AI context to this seat for the rest of the match so another seat
          // can never inherit this seat's private brief on the channel stream.
          let ctx = s.ctx[seat] ?? null;
          if (!ctx && row?.alive) {
            const used = new Set(Object.values(s.ctx));
            ctx = AI_CONTEXTS.find((id) => !used.has(id)) ?? null;
            if (ctx) s.ctx[seat] = ctx;
          }
          if (row) {
            row.isHuman = false;
            row.contextId = ctx;
            row.instanceKey = ctx ? (s.table.channel ? T.channelInstanceKey(ctx) : T.makeInstanceKey(s.table.runId, seat)) : null;
          }
          if (ctx && s.table.channel) {
            // Bump channel match number so game-core marks the stream stale and replays the kept
            // brief plus all prior visible events (including public/wolf/private lines) for `ctx`.
            s.table.channel += 1;
            if (!s.table.events.some((e) => e.kind === 'brief' && e.channel === `private:${seat}`)) {
              t.pushBrief(seat, { seatId: seat, ...seatBrief(s, seat) });
            }
          }
          if (s.phase === 'day' && s.step?.kind === 'choose' && s.step.why === 'direction' && s.step.seat === seat) {
            s.step = null;
            s.queue.unshift({ do: 'talkFrom', dir: rng.int(2) ? 1 : -1 });
            go(s, t, rng);
          }
          return [{ type: 'takeover', seat }];
        },
      },
      handback: {
        description: 'Return an AI-taken-over human seat to human control',
        sources: ['player', 'system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { enum: ALL_SEATS } } },
        validate(s, { seat }) {
          if (s.phase === 'lobby' || s.phase === 'end') return 'No match is running';
          if (!isHumanSeat(s, seat)) return 'Not a human seat';
          if (!isAiTakenOver(s, seat)) return 'Seat is not taken over by AI';
          return null;
        },
        apply(s, { seat }, { rng }) {
          s.takeover = takeoverOf(s).filter((id) => id !== seat);
          const t = tableOf(s);
          if (s.table.activeSeat === seat) t.endSeatTurn({ advanceCursor: false });
          const row = s.table.seats.find((x) => x.seatId === seat);
          if (row) {
            row.isHuman = true;
            row.contextId = null;
            row.instanceKey = null;
          }
          // If AI was mid-night-shot for this seat, cancel it so the human hunter decides after dawn.
          if (s.phase === 'night' && s.secret.shot?.asked && s.secret.shot.seat === seat) {
            s.secret.shot = null;
            leaveStep(s, t, rng);
          }
          return [{ type: 'handback', seat }];
        },
      },
      begin_turn: {
        description: 'Bind the AI seat that acts next',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seatId'], properties: { seatId: { enum: ALL_SEATS } } },
        validate: (s, { seatId }) => (!isHuman(s, seatId) && current(s)?.seat === seatId ? null : 'That seat is not up'),
        apply(s, { seatId }) {
          const t = tableOf(s);
          t.beginSeatTurn(seatId);
          return [{ type: 'turn' }];
        },
      },
      ...Object.fromEntries(Object.keys(SEAT_TOOLS).map((name) => [name, toolCommand(name)])),
      night_auto: autoCommand('night'),
      speak_auto: autoCommand('speak'),
      vote_auto: autoCommand('vote'),
      choose_auto: autoCommand('choose'),
      run_auto: autoCommand('run'),
      night_choice: {
        description: 'The player\'s night action',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['use', 'target'],
          properties: { use: { enum: ['guard', 'kill', 'save', 'poison', 'check', 'pass'] }, target: { enum: [...ALL_SEATS, null] },
            say: { type: 'string', maxLength: LIMITS.say }, seat: { enum: ALL_SEATS } } },
        validate(s, args) {
          const { use, target, say: line, seat } = args;
          const no = humanValidate('night')(s, args);
          if (no) return no;
          const actor = resolveHuman(s, seat);
          const want = { guard: ['guard', 'pass'], wolves: ['kill'], seer: ['check'], witch: ['save', 'poison', 'pass'] }[s.night.step];
          if (!want.includes(use)) return 'Not this night step';
          const draft = structuredClone(s);
          return nightMove(draft, tableOf(draft), actor, use, use === 'pass' ? null : target, null, true, line?.trim());
        },
        apply(s, { use, target, say: line, seat }, { rng }) {
          const actor = resolveHuman(s, seat);
          const t = tableOf(s);
          nightMove(s, t, actor, use, use === 'pass' ? null : target, null, true, line?.trim());
          afterNightMove(s, t, rng);
          return [{ type: 'night:acted' }];
        },
      },
      signal: {
        description: 'A wolf player signals the pack',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['key'], properties: { key: { enum: Object.keys(SIGNALS) }, seat: { enum: ALL_SEATS } } },
        validate(s, { seat }) {
          const actor = resolveHuman(s, seat);
          if (!actor || s.phase !== 'night' || !isWolf(s.secret.roles[actor]) || !aliveIds(s).includes(actor)) return 'Only a wolf signals, at night';
          return s.table.events.some((e) => e.kind === 'signal' && e.round === s.day && e.speaker === actor) ? 'One signal a night' : null;
        },
        apply(s, { key, seat }) {
          const actor = resolveHuman(s, seat);
          tableOf(s).pushEvent({ round: s.day, phase: 'night', channel: 'wolves', speaker: actor, kind: 'signal', text: SIGNALS[key] });
          return [{ type: 'signal' }];
        },
      },
      run: {
        description: 'The player runs for sheriff or stays out; asked again after the speeches, stays in the race (join) or withdraws',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['join'], properties: { join: { type: 'boolean' }, seat: { enum: ALL_SEATS } } },
        validate(s, { seat }) {
          const actor = resolveHuman(s, seat);
          if (!actor || s.phase !== 'day' || s.step?.kind !== 'run' || !s.step.order.includes(actor)) return 'Not your turn';
          return actor in s.secret.runs ? 'Already answered' : null;
        },
        apply(s, { join, seat }, { rng }) {
          const actor = resolveHuman(s, seat);
          const [yes, no] = s.step.why === 'run' ? ['run', 'stay'] : ['stay', 'withdraw'];
          runMove(s, tableOf(s), actor, join ? yes : no, rng);
          return [{ type: 'run' }];
        },
      },
      speak: {
        description: 'The player speaks',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string', maxLength: LIMITS.playerSpeech }, seat: { enum: ALL_SEATS } } },
        validate: humanValidate('speak'),
        apply(s, { text, seat }, { rng }) {
          const actor = resolveHuman(s, seat);
          fitLimits(s);
          const t = tableOf(s);
          speakMove(s, t, actor, text.trim(), null, '');
          afterSpeak(s, t, rng);
          return [{ type: 'speech', seat: actor }];
        },
      },
      explode: {
        description: 'A wolf player reveals and explodes during a speech round',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, properties: { seat: { enum: ALL_SEATS } } },
        validate: (s, { seat }) => {
          const actor = resolveHuman(s, seat);
          return actor && canExplode(s, actor) ? null : 'Only a living wolf, during speeches';
        },
        apply(s, { seat }, { rng }) {
          const actor = resolveHuman(s, seat);
          explode(s, tableOf(s), actor, rng);
          return [{ type: 'explode' }];
        },
      },
      vote: {
        description: 'The player votes, or abstains with null',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['target'], properties: { target: { enum: [...ALL_SEATS, null] }, seat: { enum: ALL_SEATS } } },
        validate(s, { target, seat }) {
          const actor = resolveHuman(s, seat);
          if (!actor || s.phase !== 'day' || s.step?.kind !== 'vote' || !s.step.order.includes(actor)) return 'Not your turn';
          if (s.voted.includes(actor)) return 'Already voted';
          return target === null || (target !== actor && s.step.cands.includes(target)) ? null : 'Pick one of the candidates';
        },
        apply(s, { target, seat }, { rng }) {
          const actor = resolveHuman(s, seat);
          const t = tableOf(s);
          voteMove(s, actor, target, '');
          afterVote(s, t, rng);
          return [{ type: 'voted', seat: actor }];
        },
      },
      choose: {
        description: 'The player picks a seat (shoot, badge, claw) or a direction for the day\'s speeches',
        sources: ['player'],
        schema: { type: 'object', additionalProperties: false, required: ['target'],
          properties: { target: { enum: [...ALL_SEATS, null] }, dir: { enum: [1, -1] }, seat: { enum: ALL_SEATS } } },
        validate(s, args) {
          const { target, dir, seat } = args;
          const no = humanValidate('choose')(s, args);
          if (no) return no;
          const actor = resolveHuman(s, seat);
          const why = s.step.why;
          if (why === 'direction') return dir === 1 || dir === -1 ? null : 'Pick a direction';
          if (target === null) return why === 'claw' ? 'Pick a seat' : null;
          return chooseOptions(s, actor, why).includes(target) ? null : 'Pick another living seat';
        },
        apply(s, { target, dir, seat }, { rng }) {
          const actor = resolveHuman(s, seat);
          const t = tableOf(s);
          if (s.step.why === 'direction') {
            s.step = null;
            s.queue.unshift({ do: 'talkFrom', dir });
            go(s, t, rng);
          } else chooseMove(s, t, actor, target, rng);
          return [{ type: 'chose' }];
        },
      },
    },
    steps,
  };
}
