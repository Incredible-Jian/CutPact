import { demoAsset } from '../assets'
export const portable = import.meta.env.MODE === 'portable'
export const sampleUrl = (name: string) => demoAsset('./showcase/' + name)
export async function loadSample(version: number, signal: AbortSignal) {
  const res = await fetch(sampleUrl('v' + version + '/proxy.mp4'), { signal, credentials: 'omit' })
  if (!res.ok) throw Error('样片还未加载，请检查网络后重试。')
  return new File([await res.blob()], '青柚气泡水 · 样片 V' + version + '.mp4', { type: 'video/mp4' })
}
