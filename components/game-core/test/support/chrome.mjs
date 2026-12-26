// A real Chrome for tests that need one: pages, input and screenshots over its debugging port. Tests
// that use it run in CI and with BROWSER_TESTS=1; CHROME names another browser.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sleep } from './tabs.mjs';

const chrome = [process.env.CHROME, '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((file) => file && existsSync(file));
export const skip = !(process.env.CI || process.env.BROWSER_TESTS) ? 'set BROWSER_TESTS=1 to run it here' : !chrome ? 'no Chrome' : false;

export async function browser() {
  const profile = mkdtempSync(path.join(tmpdir(), 'hg-browser-'));
  const child = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-sandbox', '--password-store=basic', '--use-mock-keychain', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let n = 0; n < 300 && !(existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n')); n++) await sleep(100);
  const [port, where] = readFileSync(portFile, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${where}`), waiting = new Map();
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  socket.onmessage = ({ data }) => { const { id: of, result, error } = JSON.parse(data); waiting.get(of)?.(error ? { error } : result); waiting.delete(of); };
  const send = (method, params = {}, sessionId) => new Promise((resolve) => { waiting.set(++id, resolve); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  return {
    async page(url) {
      const { targetId } = await send('Target.createTarget', { url, newWindow: true });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId))?.result?.value;
      const shot = async (file, width = 390, height = 780) => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }, sessionId); await sleep(150); const { data } = await send('Page.captureScreenshot', { format: 'png' }, sessionId); writeFileSync(file, Buffer.from(data, 'base64')); };
      return { run, shot, send: (method, params) => send(method, params, sessionId), reload: () => send('Page.reload', {}, sessionId), look: async () => JSON.parse(await run('window.look?.()') ?? 'null') };
    },
    async close() {
      const gone = new Promise((resolve) => { child.once('exit', resolve); });
      void send('Browser.close');
      await Promise.race([gone, sleep(5000)]);
      if (child.exitCode === null) { child.kill('SIGKILL'); await gone; }
      rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
