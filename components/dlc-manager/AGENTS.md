# In-game DLC manager

Lists the card author's own published DLC and switches them from inside the game.
Load the bundle from the card's asset manifest:

    const { createDlcManager } = await import(url('dlc-manager'));

    const dlc = createDlcManager({
      sdk,                                         // sandbox sdk, or window.stage
      beforeReload: () => (playing ? game.save.checkpoint() : true),  // required
      screen: () => currentScreen,                 // optional, small JSON value
      onResume: (screen) => openScreen(screen),    // optional, after the reload
      copy: { title: 'Expansions' },               // optional wording
    });

    await restoreGame();                           // load the save first
    await dlc.load();

    const remove = dlc.render(container);          // draws the list

## Signatures

    createDlcManager({ sdk, beforeReload, screen?, onResume?, locale?, copy?, store? }) -> {
      load(): Promise<void>
      set(id: string, on: boolean): Promise<void>
      getState(): State
      subscribe(listener: (state: State) => void): () => void
      dismiss(): void
      dispose(): void
      render(container: Element, { heading?: boolean }?): () => void
      locale: string, text: object
    }
    createDlcCore(options)      // the same without render, locale and text
    DLC_TEXT, dlcLocale(locale), failureKey(error)

    State = {
      phase: 'loading' | 'ready' | 'error' | 'unsupported'
      scope: 'chat' | 'new'
      canChange: boolean
      items: Item[]
      busy: null | { id, on, reloading }
      notice: null
        | { kind: 'changed', id, name, on, scope, lore, opening, costs }
        | { kind: 'failed', key, id, name, on }
    }
    Item = { id, name, summary, coverUrl, rating, kinds, on, state, costs, reloads, confirm, locked }
      state:  'on' | 'off' | 'at_start' (added once a chat starts) | 'reload' (saved, not on this page yet)
      locked: null | 'login' | 'default' (added by default; can be turned off once a chat starts)

## Rules

- Call `set()` directly in the click handler, with no `await` before it. The platform
  accepts a switch only from a player's click.
- `beforeReload` must save everything the player would lose. A throw, `false` or
  `{ ok: false }` cancels the switch. The platform waits up to 5 seconds.
- DLC with display content reload the page when switched on or off. Everything in memory
  is gone afterwards, so restore the game from its save and then call `load()`.
- `onResume` runs once, after `load()` has read the list on the page that follows the
  reload. It receives what `screen()` returned before the reload.
- When no game has started, `game.save.checkpoint()` has nothing to save and answers
  `{ ok: false }`. Return `true` in that case, or DLC with display content cannot be
  switched from the title screen.
- Create one manager per page. `render()` can be called more than once.
- `store`, if you pass one, must answer at once, without promises.
- In a chat, a switch changes that chat only. Without a chat it applies to new chats.
  Show `scope` if you draw your own list.
- Put the list in a settings or menu screen, not in the middle of a match. A switch is
  refused while the AI is replying.
- Copy what a match needs from a DLC into the game state when the match starts. The DLC
  may be off the next time that save is opened.
- When `phase` is `unsupported`, offer to call `load()` again and mention Extensions in
  the chat menu. `render()` already does.
- `name`, `summary` and `coverUrl` are empty while `confirm` is true. Show a placeholder;
  the platform opens the age confirmation when the DLC is turned on.

## Failure keys

`gesture`, `login`, `adult`, `save`, `default`, `unavailable`, `busy_set`, `busy_reply`,
`busy_calls`, `network`, `unchanged`, `other`. Each has a sentence in `text.failed`.
After `network`, call `load()`: the notice then says whether the switch was saved.

## Styling

Colours come from `--chat-surface`, `--chat-text`, `--chat-text-muted`,
`--chat-border`, `--chat-accent` and `--chat-danger`. Component styles are in
`@layer hr-comp`, so unlayered card CSS for `.hr-dlc-*` takes priority.

## Local check

`hearthroom game preview <card-dir> --serve` answers `sdk.workshop.dlc` with samples.
Put your own samples in `preview/game-dlc.json`. Add `?dlc=before-start`, `?dlc=off` or
`?dlcConfirm=deny` to the address to see the other cases.
