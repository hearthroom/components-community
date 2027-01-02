// node shot.mjs wide                 Opens the scene in Chrome, saves wide.png and prints what the page logged.
// node shot.mjs wide shots/a.png     Saves it under another name.
// node shot.mjs wide left right      Takes several pictures.
// node shot.mjs walk                 Takes the walk your scene returns as trip (see guide/code/walk.mjs).
// The picture is what the canvas shows. HTML placed over the canvas is not in it.
// CHROME=/path/to/chrome if Chrome is not found. LIMIT=300 to wait longer than 180 seconds for one picture.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url)), [first = 'wide', second, ...more] = process.argv.slice(2), limit = Number(process.env.LIMIT ?? 180) * 1000;
const jobs = second?.endsWith('.png') ? [[first, second]] : [first, second, ...more].filter(Boolean).map(view => [view, `${view}.png`]);
const bad = jobs.find(([view]) => !/^[a-z][a-z0-9-]*$/.test(view));
if (bad) { console.error(`"${bad[0]}" is not a view name. Use lowercase letters, then digits or hyphens.`); process.exit(1); }
const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(f => f && existsSync(f));
if (!chrome) { console.error('Chrome was not found. Set CHROME to its full path.'); process.exit(1); }
if (!existsSync(path.join(root, 'node_modules/three'))) { console.error('three.js is missing. Run npm install in this folder first.'); process.exit(1); }

const type = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.png': 'image/png', '.json': 'application/json' };
const server = createServer((q, r) => { const p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html')); if (!p.startsWith(root + path.sep) || !existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': type[path.extname(p)] ?? 'application/octet-stream' }).end(readFileSync(p)); });
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const profile = mkdtempSync(path.join(tmpdir(), 'scene-')), child = spawn(chrome, ['--headless=new', '--mute-audio', '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(ok => setTimeout(ok, ms)), portFile = path.join(profile, 'DevToolsActivePort');
let failed = false;

try {
  for (let i = 0; i < 200 && !(existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n')); i++) await sleep(100);
  const [port, where] = readFileSync(portFile, 'utf8').split('\n'), socket = new WebSocket(`ws://127.0.0.1:${port}${where}`), waiting = new Map(); let id = 0;
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  const gone = new Promise((_, no) => { socket.onclose = () => no(new Error('Chrome closed the connection')); }); gone.catch(() => {});
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { waiting.get(m.id)?.(m.result ?? m); waiting.delete(m.id); }
    else if (m.method === 'Runtime.consoleAPICalled') console.log(m.params.args.map(a => a.value ?? a.description).join(' '));
    else if (m.method === 'Runtime.exceptionThrown') console.error('PAGE ERROR', m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}, sessionId) => new Promise(ok => { waiting.set(++id, ok); socket.send(JSON.stringify({ id, method, params, sessionId })); });

  async function take(view, file, sessionId) {
    const ask = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result?.value;
    await send('Runtime.enable', {}, sessionId);
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false }, sessionId);
    await send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?view=${view}` }, sessionId);
    while (!await ask('window.ready === true')) {
      const why = await ask('window.failed');
      if (why) throw new Error(why);
      await sleep(100);
    }
    // Read the canvas in pieces. Node drops the connection when one message is over about 4 MB, and a detailed picture is,
    // so Page.captureScreenshot would never come back. The page colour goes underneath, as it does on screen.
    if (view !== 'walk') await ask(`{ const from = document.querySelector('canvas'), to = document.createElement('canvas'), box = from.getBoundingClientRect(); to.width = Math.round(box.width * devicePixelRatio); to.height = Math.round(box.height * devicePixelRatio);
      const pen = to.getContext('2d', { willReadFrequently: true }); pen.fillStyle = getComputedStyle(document.body).backgroundColor; pen.fillRect(0, 0, to.width, to.height); pen.imageSmoothingEnabled = getComputedStyle(from).imageRendering !== 'pixelated'; pen.drawImage(from, 0, 0, to.width, to.height); window.saves = { png: to.toDataURL() }; 1 }`);
    let picture = '';
    for (const long = await ask('window.saves.png.length'); picture.length < long;) picture += await ask(`window.saves.png.slice(${picture.length}, ${picture.length + 5e5})`);
    picture = picture.slice(picture.indexOf('base64,') + 7);
    mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, Buffer.from(picture, 'base64'));
  }

  for (const [view, name] of jobs) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' }), { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    let timer; // A page that never finishes must not hold up the pictures after it.
    const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`The page did not finish drawing within ${limit / 1000} seconds`)), limit); });
    try { await Promise.race([take(view, path.resolve(name), sessionId), late, gone]); console.log('saved', name); }
    catch (error) { failed = true; console.error(`${view}: ${error.message}`); }
    finally { clearTimeout(timer); send('Target.closeTarget', { targetId }); }
  }
  send('Browser.close');
} finally { await sleep(300); if (child.exitCode === null) child.kill('SIGKILL'); server.close(); server.closeAllConnections?.(); await sleep(300); rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(failed ? 1 : 0);
