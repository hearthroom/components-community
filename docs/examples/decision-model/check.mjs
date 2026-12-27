// Local smoke check. The card passes a manifest URL instead of standard input.
import { readFileSync } from 'node:fs'
import { loadPolicy } from './policy.mjs'

const bytes = readFileSync(0)
const policy = await loadPolicy(() => 'data:application/json;base64,' + bytes.toString('base64'))
const choice = policy.choose([
  { id: 'near',   legal: true,  distance: 2, danger: 0.1 },
  { id: 'urgent', legal: true,  distance: 8, danger: 0.9 },
  { id: 'blocked',legal: false, distance: 0, danger: 1 }
])
console.log(policy.source, choice)
