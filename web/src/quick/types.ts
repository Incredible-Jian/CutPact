export type Box = [number, number, number, number]
export type Line = { text: string; score: number; box: Box }
export type Reading = { lines: Line[]; limited: boolean; ms: number }
export type Cue = {
  text: string
  start: number
  end: number
  score: number | null
  source: 'voice' | 'captions'
}
export type Frame = Reading & { time: number; thumb: string; reason: string }
export type Embedded = Record<string, ArrayBuffer>
export type EngineJob =
  | { type: 'init'; url: string; embedded?: Embedded }
  | { type: 'read'; image: ImageData }
  | { type: 'speech'; pcm: Float32Array; embedded?: Embedded }
export type EngineResult =
  | { type: 'ready' }
  | { type: 'progress'; loaded: number; total: number; stage?: import('./transfer').LoadStage }
  | { type: 'read'; reading: Reading }
  | { type: 'hearing'; value: number }
  | { type: 'spoken'; cues: Cue[] }
  | { type: 'error'; message: string }

export type Clip = { file: File; url: string; width: number; height: number; duration: number; poster: boolean }
export type Brief = {
  price: string
  required: string
  forbidden: string
  intro: string
  outro: string
  voice: boolean
  thorough: boolean
}
export type Session = {
  frames: Frame[]
  cues: Cue[]
  duration: number
  poster: boolean
  spec: Brief
  sampleCount: number
  scanMode?: 'cover' | 'quick' | 'sequential' | 'fallback'
  warnings: string[]
  took: number
}
export type Mark = { decision: 'fix' | 'dismiss' | 'pending'; note: string }
export type Marks = Record<string, Mark>
/** Reviewer-authored notes belong only to the current media. Point is normalized to the source frame. */
export type Pin = { id: number; at: number; text: string; thumb: string; point?: [number, number] }
export type Phase = { label: string; detail: string; value: number }
