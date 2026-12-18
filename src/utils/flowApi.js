const DEFAULT_BASE = 'https://flow.hands-on-technology.org/api'

/** FLOW's API base: VITE_FLOW_API_URL, otherwise production. */
export function flowApiBase() {
  const env = import.meta.env ?? {}
  return String(env.VITE_FLOW_API_URL || DEFAULT_BASE)
    .trim()
    .replace(/\/+$/, '')
}
