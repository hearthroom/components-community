# AI player lobby

Load the bundle from the card's asset manifest and mount the lobby before the match:

    const { createRoster } = await import(url('roster'));
    const roster = createRoster({ sdk, minPlayers: 2, maxPlayers: 4,
      slots: [{ seatId: 's1', contextId: 'bot-1', allowHuman: true },
              { seatId: 's2', contextId: 'bot-2' }, { seatId: 's3', contextId: 'bot-3' }],
      personas: [{ id: 'bold', label: 'Bold', hint: 'Takes risks', promptVars: { style: 'aggressive' } }],
      onChange: (state) => updateStart(state) });
    await roster.mount(lobbyElement);

- Every contextId must be a context the card declares; each AI seat talks through its
  own context and its model is that context's model.
- getState() returns { spectating, seats }. Each seat has kind 'human', 'bot' or
  'empty', plus seatId, contextId, name, modelId, modelName, personaId and error.
  Count non-empty seats yourself to enable your start button.
- A seat with modelId null follows the card's model. Switching the card's model moves
  only following seats; seats with their own pick keep it.
- Persona promptVars are never shown to the player. Read them with
  roster.seatVars(seatId) when you build that seat's prompt.
- When a step fails because the seat's model cannot run it, call
  roster.markSeatError(seatId, 'MODEL_UNSUPPORTED'); picking a working model clears it.
- The lobby only lists seats and opens the model and style menus. Your card draws the
  start button, in-game seat badges and everything after the lobby.
- To open the series-grouped model picker for one AI seat at any time (for example from
  community/game-turn-ux's onSwitchModel callback when a seat fails), call
  await roster.pickModel(seatId, { container?, title?, opener? }). It loads the full
  catalog via sdk.context.models(contextId), groups models by series, mounts inside
  [data-chat="author-stage"], and calls sdk.context.setModel only for that seat's context.
  It works with or without roster.mount() (pass container in config or options when not
  mounted, and pass an anonymous title during secret phases so the seat name stays hidden).
  Resolves to { ok: true, cancelled: false, seatId, contextId, modelId, modelName, lane }
  on selection, { ok: false, cancelled: true, seatId, contextId } on cancel/Esc/close, or
  { ok: false, error } on invalid seat or setModel error. When sdk.context.models fails
  (network, guard, server, or invalid payload), the menu shows an explicit load-failure
  notice with a Retry button; only a successful zero-model list shows the empty-list note.
- Call roster.unmount() when leaving the lobby or card.
