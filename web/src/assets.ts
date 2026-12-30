/** The optional single-file edition resolves only the bundled, synthetic demo assets. */
const objects = new Map<string, string>()
export const offlineDemo = import.meta.env.MODE === 'offline'

export function demoAsset(path: string): string {
  if (!offlineDemo && !['portable', 'feedback'].includes(import.meta.env.MODE)) return path
  const old = objects.get(path)
  if (old) return old
  const entry = document.getElementById('sample:' + path)
  if (!entry?.dataset.mime || !entry.textContent) throw new Error('Missing bundled demo asset')
  const raw = atob(entry.textContent)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  const url = URL.createObjectURL(new Blob([bytes], { type: entry.dataset.mime }))
  objects.set(path, url)
  entry.remove()
  return url
}
