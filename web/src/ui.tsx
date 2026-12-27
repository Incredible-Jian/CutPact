import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  FileCheck2,
  LoaderCircle,
  MessageSquareText,
  X,
} from 'lucide-react'
import { clsx } from 'clsx'
import { demoAsset } from './assets'
import { repo, status } from './service'
import type { Finding } from './types'

export function Brand() {
  return (
    <span className="brand">
      <img src={demoAsset('./mark.svg')} width="34" height="34" alt="" />
      <strong>帧契</strong>
      <b>CutPact</b>
    </span>
  )
}
export function GitHub({ label = 'GitHub' }: { label?: string }) {
  return (
    <a className="btn" href={repo} target="_blank" rel="noreferrer">
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M12 .6C5.6.6.5 5.8.5 12.2c0 5.1 3.3 9.4 7.9 11 .6.1.8-.3.8-.6v-2.2c-3.2.7-3.9-1.4-3.9-1.4-.5-1.3-1.3-1.7-1.3-1.7-1.1-.8.1-.8.1-.8 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.7.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0C17.3 4.9 18.3 5.2 18.3 5.2c.6 1.6.2 2.8.1 3.1.7.8 1.2 1.8 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.1v3.4c0 .3.2.7.8.6 4.6-1.6 7.9-5.9 7.9-11C23.6 5.8 18.4.6 12 .6Z" />
      </svg>
      {label}
      <ArrowUpRight size={13} />
    </a>
  )
}
export function Spin({ text }: { text?: string }) {
  return (
    <span className="inline">
      <LoaderCircle size={16} className="spin" />
      {text}
    </span>
  )
}
export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <FileCheck2 size={31} />
      {children}
    </div>
  )
}
export function ErrorLine({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="error">
      <CircleAlert size={16} />
      {text}
    </p>
  ) : null
}
export function Modal({
  title,
  hint,
  children,
  onClose,
  wide = false,
  locked = false,
}: {
  title: string
  hint?: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = old
    }
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) onClose()
      }}
      className={clsx('modal', { wide })}
      onClick={(e) => {
        if (e.target === ref.current && !locked) onClose()
      }}
    >
      <div className="modalWrap">
        <div className="modalHead spread">
          <h2>{title}</h2>
          <button className="icon" disabled={locked} aria-label="关闭" onClick={onClose}>
            <X size={19} />
          </button>
        </div>
        <div className="modalBody">
          {hint && <p className="hint">{hint}</p>}
          {children}
        </div>
      </div>
    </dialog>
  )
}
export function Indicator({ value, compact = false }: { value: Finding['status']; compact?: boolean }) {
  const Icon =
    value === 'conflict'
      ? CircleAlert
      : value === 'manual'
        ? MessageSquareText
        : value === 'uncertain'
          ? CircleHelp
          : value === 'matched'
            ? CircleCheck
            : Check
  return (
    <span className={clsx('indicator', value, { compact })}>
      <Icon size={compact ? 18 : 14} strokeWidth={compact ? 2 : 2.2} />
      {!compact && status[value]}
    </span>
  )
}
export function useNotice() {
  const [notice, set] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )
  return [
    notice,
    (s: string) => {
      if (timer.current) clearTimeout(timer.current)
      set(s)
      timer.current = setTimeout(() => set(''), 3600)
    },
  ] as const
}
