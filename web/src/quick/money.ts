import policy from '../../../cutpact/price_policy.json' with { type: 'json' }

export type Amount = { cents: number; raw: string; context: string }
export function printPrice(cents: number) {
  return (cents / 100).toFixed(2).replace(/\.?0+$/, '') + ' 元'
}
export function yuan(text: string): number | null {
  const value = text
    .normalize('NFKC')
    .trim()
    .replace(/^[¥￥]\s*/, '')
    .replace(/元$/, '')
    .trim()
  if (!/^(0|[1-9]\d{0,5})(?:\.\d{1,2})?$/.test(value)) return null
  const [major, minor = ''] = value.split('.')
  return +major * 100 + Number(minor.padEnd(2, '0'))
}
const digit: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
}
const unit: Record<string, number> = { 十: 10, 百: 100, 千: 1000 }
function integer(text: string): number | null {
  if (/^\d{1,6}$/.test(text)) return Number(text)
  if (text.length === 1 && digit[text] !== undefined) return digit[text]
  if (!/^[零〇一二两三四五六七八九十百千]+$/.test(text)) return null
  let total = 0,
    last = 10000,
    n = -1,
    zero = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (digit[c] === 0) {
      if (!total || n !== -1 || zero || last <= 10) return null
      zero = true
    } else if (digit[c] !== undefined) {
      if (n !== -1) return null
      n = digit[c]
    } else {
      const power = unit[c]
      if (power >= last || (n === -1 && !(i === 0 && power === 10))) return null
      total += Math.max(1, n) * power
      last = power
      n = -1
      zero = false
    }
  }
  if (zero && n === -1) return null
  if (total && n !== -1 && last >= 100 && !zero) return null // "一百二" may mean 120 or 102.
  return total + Math.max(0, n)
}

const A = '0-9一二两三四五六七八九十百千零〇'
const D = '0-9一二三四五六七八九零〇两'
const numeric = '[' + A + ']{1,10}(?:[.点][' + D + ']{1,2})?'
const explicit = '(?:¥|人民币|RMB|到手价?|券后价?|售价|限时价|活动价|直播价|单价|只要|现价|原价)'
const amountRE = new RegExp(
  '(?<![' +
    A +
    '点.万亿])(?:(' +
    explicit +
    ')[:为是]?)?(' +
    numeric +
    ')(?![' +
    A +
    '点万亿]|\\.\\d)(元|块钱|块)?',
  'gi',
)
const fraction = new RegExp('^([' + D + '])(毛|角|分)(?:([' + D + '])分)?')
const shortFraction = new RegExp('^([' + D + '])(?=$|[!?。，,！了啊哦哈哟就能])')
const one = (c: string) => digit[c] ?? Number(c)
// Published literals only. Keep campaign conditions identical in both implementations.
const conditions = policy.map(({ pattern, reason }) => ({ pattern: new RegExp(pattern), reason }))
const acousticRisk =
  /事实|指要食|[持食拾石时实布][一二三四五六七八九十百千万不止元块]|布止|部是|不需|不只|[^一二两三四五六七八九百千万]零[一二三四五六七八九]/
export function conditionReason(s: string): string {
  const text = s.normalize('NFKC').replace(/\s/g, '')
  return conditions.find(({ pattern }) => pattern.test(text))?.reason || ''
}
export function conditional(s: string) {
  return !!conditionReason(s)
}
export function amounts(input: string): Amount[] {
  const normalized = input.normalize('NFKC')
  // Group the whole number before removing commas. Never turn 1,29.90 into 1 or 29.90.
  if (/\d\s+\d/.test(normalized)) return []
  const text = normalized
    .replace(/\s/g, '')
    .replace(/(?<![\d.])(?<!\d,)\d{1,3}(?:,\d{3})+(?!\d|,\d)/g, (s) => s.replaceAll(',', ''))
  if (/\d,\d|\d[eE][+-]?\d|\d\.\d{3}|\d\.\d*\.|[−-]¥?\d|¥[−-]\d/.test(text)) return []
  const out: Amount[] = []
  for (const match of text.matchAll(amountRE)) {
    const [base, prefix, number, suffix] = match
    let raw = base
    if (!prefix && !suffix) continue
    const next = text.slice(match.index! + raw.length)
    if (!suffix && /^[.\d万亿折号天个件百秒分时毫升罐盒包套瓶杯张倍克斤人岁次年期折%]/.test(next)) continue
    if (suffix === '元' && /^[素旦宵音件]/.test(next)) continue
    if (suffix === '块' && /^[饼糕糖石地肉布蛋钱巧点手表面木鱼冰砖屏肥橡]/.test(next)) continue
    const [left, right = ''] = number.split(/[.点]/)
    const whole = integer(left)
    if (whole === null) continue
    const zeroFen = /^[零〇0](?=[0-9一二两三四五六七八九零〇]分)/.test(next)
    const rest = zeroFen ? next.slice(1) : next
    const tail = suffix && !right ? rest.match(fraction) || rest.match(shortFraction) : null
    const extra = right
      ? one(right[0]) * 10 + (right[1] ? one(right[1]) : 0)
      : tail
        ? one(tail[1]) * (tail[2] === '分' ? 1 : 10) + (tail[3] ? one(tail[3]) : 0)
        : 0
    if (
      tail &&
      ((tail[2] === '分' && tail[3]) ||
        /^[0-9一二两三四五六七八九零〇角毛分厘]/.test(rest.slice(tail[0].length)))
    )
      continue
    if (!tail && suffix && /^[0-9一二两三四五六七八九零〇]+[角毛分厘]/.test(next)) continue
    if (tail) raw += (zeroFen ? next[0] : '') + tail[0]
    if (!Number.isFinite(extra)) continue
    const reason = conditionReason(text)
    const context =
      reason || /^起/.test(next) || /^[0-9一二两三四五六七八九十]+[件罐份瓶盒个]/.test(next)
        ? reason || '存在条件、优惠或比较表述'
        : acousticRisk.test(text)
          ? '文字可能含数字同音误识'
          : tail && !tail[2] && suffix === '元'
            ? '小数单位省略'
            : !suffix && !/¥|人民币|RMB/i.test(prefix || '')
              ? '未标货币单位'
              : ''
    out.push({ cents: whole * 100 + extra, raw, context })
  }
  if (new Set(out.map((o) => o.cents)).size > 1) for (const item of out) item.context = '同一句出现多个金额'
  return out
}
