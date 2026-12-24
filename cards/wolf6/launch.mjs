// The launch rule: it loads the game's program and its components side by side, shows what is
// happening while they come, and offers another try when one does not. The program itself is
// app.mjs, a file of its own (build.json): with its five languages it would not fit a rule.
import { BOOT, wolfLocale } from './copy.mjs';

const manifest = /*hr:manifest*/{ version: 1, assets: {} }/*/hr:manifest*/;
const engine = /*hr:engine*/'dom'/*/hr:engine*/;
const sdk = window.sdk;
const SLOW_MS = 20000;
if (sdk?.stage && engine === 'dom') start();

function start() {
  const [loading, failed, means, again, chat, broken] = BOOT[wolfLocale(sdk.user?.get?.()?.locale)];
  const keys = Object.keys(manifest.assets).filter((key) => manifest.assets[key].group === 'boot' && manifest.assets[key].kind === 'script'), modules = new Map();
  let tries = 0, playing = false;
  sdk.stage.open('full');
  // Styled by hand: the page's style comes with the program.
  const make = (tag, text, style, press) => {
    const el = Object.assign(document.createElement(tag), { textContent: text });
    el.style.cssText = style;
    if (press) el.addEventListener('click', press);
    return el;
  };
  const BUTTON = 'min-height:48px;padding:0 22px;border:0;border-radius:8px;font:inherit;font-size:17px;font-weight:700;cursor:pointer;';
  function show(...rows) {
    const box = make('div', '', 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;background:#1c1512;color:#fbeed9;font:16px/1.6 system-ui,sans-serif');
    box.setAttribute('role', 'status');
    box.append(...rows);
    sdk.stage.el()?.replaceChildren(box);
  }
  const back = () => make('button', chat, BUTTON + 'background:#4a3a30;color:#fbeed9', () => sdk.stage.close());
  // A browser may remember that a URL failed, so another try asks under another one.
  async function load(key) {
    if (modules.has(key)) return;
    const url = new URL(manifest.assets[key].url, location.href);
    if (tries) url.searchParams.set('try', String(tries));
    const loaded = await import(url.href);
    if (!modules.has(key)) modules.set(key, loaded);
  }
  function attempt() {
    let waiting = true;
    // Most loads are over before this: a word that only flashes says nothing.
    const soon = setTimeout(() => { if (waiting && !playing) show(make('p', loading, 'margin:0')); }, tries ? 0 : 400);
    const stop = (error) => {
      if (!waiting || playing) return;
      waiting = false; tries += 1;
      clearTimeout(soon); clearTimeout(slow);
      console.warn('Werewolf did not finish loading', error?.message || error);
      const row = make('div', '', 'display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:8px');
      row.append(back(), make('button', again, BUTTON + 'background:#27468f;color:#fff', attempt));
      show(make('b', failed, 'font-size:20px'), make('p', means, 'margin:0'), row);
    };
    const slow = setTimeout(() => stop('slow'), SLOW_MS);
    // What comes after the time is up still counts: the game starts then, whatever the page says.
    Promise.all(keys.map(load)).then(() => {
      if (playing) return;
      playing = true;
      clearTimeout(soon); clearTimeout(slow);
      modules.get('app').play(sdk, manifest, (key) => modules.get(key)).catch((error) => {
        console.error('Werewolf failed to start', error);
        show(make('p', broken, 'margin:0'), back());
      });
    }).catch(stop);
  }
  attempt();
}
