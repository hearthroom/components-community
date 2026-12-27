// No timers during play. Load once before a round, then call choose synchronously.
function policy(score, source) {
  return {
    source,
    choose(candidates) {
      let winner = null
      let best = -Infinity
      for (const { id, legal, distance, danger } of candidates) {
        if (legal !== true || !Number.isFinite(distance) || distance < 0 || distance > 10 ||
            !Number.isFinite(danger) || danger < 0 || danger > 1) continue
        const value = score(distance, danger)
        if (value > best) {
          winner = id
          best = value
        }
      }
      return winner
    }
  }
}

const rules = policy(distance => -distance, 'rules')
const finite = n => Number.isFinite(n) && Math.abs(n) <= 2.000001

function verify({ version, features, w, bias, checks }) {
  if (version !== 1 || !Array.isArray(features) || features.length !== 2 ||
      features[0] !== 'distance/10' || features[1] !== 'danger' ||
      !Array.isArray(w) || w.length !== 2 || !w.every(finite) || !finite(bias) ||
      Math.hypot(...w) < 1e-6 ||
      !Array.isArray(checks) || checks.length !== 3 || !checks.every(finite)) {
    throw Error('Wrong model format')
  }
  const score = (distance, danger) => w[0] * (distance / 10) + w[1] * danger + bias
  const actual = [score(0, 0), score(10, 0), score(0, 1)]
  if (actual.some((v, i) => Math.abs(v - checks[i]) > 1e-9)) throw Error('Score mismatch')
  return policy(score, 'model')
}

// Resolve the manifest key inside the fallback boundary. Only accept a tiny JSON asset.
export async function loadPolicy(getURL, { signal, timeoutMs = 1000 } = {}) {
  const controller = new AbortController()
  let reader
  function stop() {
    controller.abort()
    reader?.cancel().catch(() => {})
  }
  const timer = setTimeout(stop, timeoutMs)
  signal?.addEventListener('abort', stop, { once: true })
  try {
    if (signal?.aborted) return rules
    const response = await fetch(getURL(), { signal: controller.signal })
    if (!response.ok) throw Error('Missing weights')
    reader = response.body.getReader()
    const bytes = new Uint8Array(4096)
    let length = 0
    while (true) {
      const { done, value } = await reader.read()
      if (controller.signal.aborted) return rules
      if (done) break
      bytes.set(value, length) // throws before copying if the body would exceed 4 KiB
      length += value.length
    }
    return verify(JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(bytes.subarray(0, length))))
  } catch {
    stop()
    return rules
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
    reader?.releaseLock()
  }
}
