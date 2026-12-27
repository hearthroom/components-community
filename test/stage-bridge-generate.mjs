// Run with --write after updating the reviewed public contract.
import { readFileSync, writeFileSync } from 'node:fs'

const source = new URL('../contracts/stage-public.json', import.meta.url)
const target = new URL('../shared/stage-methods.mjs', import.meta.url)
const contract = JSON.parse(readFileSync(source, 'utf8'))
const methods = Object.entries(contract.methods)
  .filter(([, { kind }]) => kind === 'call' || kind === 'read')
  .map(([name, method]) => [
    name, method.kind, method.params.map(({ name: parameter, optional, type }) => [parameter, optional, type]),
    Boolean(method.cancel), method.callback === 'delta',
  ])
const events = Object.entries(contract.events)
  .filter(([, event]) => event.supported)
  .map(([name, { source }]) => [name, source])
const rows = entries => '[\n' + entries.map(row => '  ' + JSON.stringify(row) + ',').join('\n') + '\n]'
const output = [
  '// Generated from contracts/stage-public.json. Verified by stage-bridge-methods.test.mjs.',
  'export const bridgeVersion = ' + contract.bridgeVersion,
  'export const methods = ' + rows(methods),
  'export const events = ' + rows(events),
  '',
].join('\n')
if (process.argv[2] === '--write') writeFileSync(target, output)
else if (readFileSync(target, 'utf8') !== output) {
  console.error('shared/stage-methods.mjs differs from the frozen contract. Run this script with --write.')
  process.exitCode = 1
}
