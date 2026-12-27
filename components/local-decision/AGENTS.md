# Local decisions

Load the installed library with the card's component loader. It is a pure module. It owns no timer, DOM, network, event hooks or game state. Supply one immutable view per step and apply results only after all decisions finish. Recheck legality in the game before acting. A null choice means idle.

```js
const { pick, step, resolvePlan } = await use('local-decision')
const actions = [{ id:'rest', legal:true, score:2 }, { id:'help', legal:true, score:4 }]
const one = pick(actions, {current:'rest', margin:1, debug:true})
const frame = {tick:0, actors:[{id:'ally', actions, wake:true}]}
const {state, choices} = step(null, frame, {seed:'path', batchSize:2, interval:4})
```

## Interfaces

```ts
type Action = {id:string, legal:boolean, score:number, estimate?:{score:number, expiresAt:number}}
type Order = {allow?:string[], prefer?:Record<string,number>}
type Tuning = {margin?:number, tie?:'first'|'seeded', seed?:string, debug?:boolean,
  mistake?:{chance:number,top:number,gap:number},
  scoreFn?:(action:Action, observation:unknown)=>number}
type Actor = {id:string, actions:Action[], observation?:unknown, order?:Order, wake?:boolean}
type Choice = {id:string|null, reason:string, trace?:Array<{id:string, reason:string,
  base?:number, source?:string, score?:number, bonus?:number, total?:number}>}
type State = {version:1, tick:number, seed:string, reserve:boolean, wakes:string[],
  queue:Array<{id:string,current:string|null,last:number|null}>}
type Plan = {epoch:number|string, round:number, options:string[]}
declare function pick(actions:Action[], options?:Tuning & {order?:Order, current?:string|null,
  observation?:unknown, actor?:string, tick?:number}):Choice
declare function step(state:State|null, frame:{tick:number,actors:Actor[]},
  options?:Tuning & {interval?:number,batchSize?:number}):
  {state:State,choices:Array<Choice & {actor:string,evaluated:boolean,slot?:'wake'|'due'}>}
declare function resolvePlan(previous:string|null, request:Plan & {expiresAt:number},
  reply:{status:string, settled:boolean, text:string}|null,
  now:Plan & {tick:number,fallback?:string}):{id:string|null,reason:string}
```

## Selection and scheduling

- Nonblank IDs must be unique within the roster or action list. Only literal true qualifies. Omitted allow permits any legal ID. An empty allow permits none. Reject nonfinite baselines, bonuses and totals. A synchronous scoreFn overrides the baseline. An error or bad return falls back to baseline. Otherwise without a scorer use a finite estimate only before its exclusive expiresAt. Compute Worker or GPU estimates before making the frame. Match the observation revision yourself, discard stale outputs and keep a finite baseline. Never block the loop or pass a promise as a score.
- Add per-ID bonuses, sort descending, stable by input order. Retain an eligible current action if the lead is at most margin (default 0). Otherwise ties use the first entry or a seeded draw. Optional mistake draws a different action among the first top entries within gap of the highest total, still above the incumbent by more than margin. The default chance is 0, top 2, gap 0. Chance lies in [0,1], top is an integer at least 2, gap and margin are finite and nonnegative. Adjust hesitation, reaction interval and close-call mistakes independently. Debug adds per-action trace. Keep observations and scores local.
- Start with null. Carry the returned state in the game save. Use strictly increasing nonnegative safe integer ticks. The entire roster is supplied each step. Absence removes the actor, its pending wake and action. Positive integer interval defaults to 1 and batchSize defaults to the roster size. Event wakes bypass interval and coalesce until served. Pass wake on a hit or changed order. An urgent slot reserves the next slot for an ordinary due actor when one exists, even across steps. Served actors move to the back. Results follow input order. Unevaluated actors retain only valid actions. Invalid IDs and settings can throw TypeError or RangeError. There are no asynchronous error events.
- Persist inputs, order, options and applied plan with its effective tick. Replay uses no platform calls. Match input order and provide deterministic scores or record them. For seed draws start with unsigned 2166136261. For each of seed, actor ID, decimal tick, lane, fold the UTF-16 length then each UTF-16 unit via `h = (h XOR value) * 16777619` modulo 2^32. Lanes are tie, chance and alternative. See dist/index.mjs for the final unsigned mixing and test/vectors.json for portable examples. Seed and actor default to empty strings and the standalone draw tick defaults to zero.
- resolvePlan accepts a trimmed exact ID in both lists only for the same epoch and round, before the deadline, with complete status and settled true. Otherwise keep the previous legal ID, then a legal fallback, then null. Only send authorized summaries to a declared context. Treat any external output as data. Existing SDK permissions, confirmation and billing apply even to discarded replies. Client decisions are unsuitable for awarding credits or enforcing hidden information.
