import type { Brief } from './types'
export function BriefFields({
  value,
  change,
  poster,
  locked = false,
}: {
  value: Brief
  change: (v: Brief) => void
  poster: boolean
  locked?: boolean
}) {
  const field = (id: 'forbidden' | 'required' | 'intro' | 'outro', label: string, placeholder: string) => (
    <label className="qc-field">
      {label}
      <input
        type="text"
        placeholder={placeholder}
        value={value[id]}
        maxLength={248}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => change({ ...value, [id]: e.target.value })}
      />
    </label>
  )
  return (
    <fieldset className="qc-fields" disabled={locked}>
      <legend>
        {locked ? '沿用上一版的要求' : '交付要求'}
        <span>{locked ? '同一组规则对比' : '选填 · 多个词用逗号隔开'}</span>
      </legend>
      <div className="qc-grid">
        <label className="qc-field">
          约定到手价
          <span className="qc-amount">
            <input
              type="text"
              inputMode="decimal"
              value={value.price}
              maxLength={14}
              placeholder="如 39.90"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => change({ ...value, price: e.target.value })}
            />
            <i>元</i>
          </span>
        </label>
        {field('required', '画面里必须出现', '如 品牌名、产品名')}
      </div>
      {field('forbidden', poster ? '画面避用词' : '画面、口播和字幕避用词', '如 绝对有效，全网最低')}
      {!poster && (
        <div className="qc-grid">
          {field('intro', '片头 3 秒须出现', '如 青柚')}
          {field('outro', '片尾 3 秒须出现', '如 立即选购')}
        </div>
      )}
    </fieldset>
  )
}
