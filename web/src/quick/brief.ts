/** Local, reviewable suggestions for a narrow subset of Chinese campaign copy.
 * Unrecognized lines always remain visible, with the exact source and a reason.
 */
import { amounts, conditionReason } from './money'
import { compact, terms, validate } from './verdict'
import type { Brief } from './types'
type Field = 'forbidden' | 'price' | 'intro' | 'outro' | 'required'
export const label: Record<Field, string> = {
  forbidden: '避用词',
  price: '约定价',
  intro: '片头 3 秒',
  outro: '片尾 3 秒',
  required: '全片画面',
}
export type Draft = { source: string; field?: Field; values: string[]; reason: string }
const timed = /[0-9一二两三四五六七八九十百]+\s*(秒|分|帧)|\d+:\d+/
const uncertain =
  /最好|希望|有条件的话|可以|可选|建议|比如|例如|尽量|或者|也行|不一定|不用|不需要|无需|不强制|不限制|不必|能否|不限|不禁止|不能不|不要不|假如|如果|待定|[?？]|(?:^|[^如])若|暂不/
const blocked =
  /禁止|不许|不能|不要|不可|别用|不准|不得|避免|避开|禁用|避用|去掉|删除|禁词|敏感词|不出现|不允许/
const heard = /口播|口头|音频|说出|配音|旁白|声音|念出|读出/
const head = /开场|片头|开头|前\s*(?:3|三)\s*秒/
const tail = /结尾|收尾|片尾|最后\s*(?:3|三)\s*秒|末尾/
const show = /需要|必须|务必|确保|要有|出现|露出|展示|保留|显示|写上|打上|文案|字幕|标注|标明|放上|加上/
const price = /约定价|定价|到手价|到手|最终售价|成交价|售价|活动价|实付|现价|标价|价格|卖价|只要|要卖/
const extraConditions =
  /原价|定金|预付|满减|满\s*[0-9一二三四五六七八九]|券后|会员|条件|返现|低至|起售|不低|不高|不能超过|以[上下]|至多|不到|最多|尾款|赠送|运费|减免|省下|优惠券/
function literals(source: string) {
  const parts = [
    ...source.matchAll(/“([^“”\n]{1,60})”|「([^「」\n]{1,60})」|"([^"\n]{1,60})"|《([^《》\n]{1,60})》/g),
  ].map((m) => (m[1] || m[2] || m[3] || m[4]).trim())
  if (parts.length) return parts
  const at = source.search(/[：:]/)
  if (at < 0) return []
  const value = source.slice(at + 1).trim()
  if (value.length <= 60 && !/[\s“”「」"《》]/.test(value)) return value.split('、')
  return []
}
function suggestion(source: string, poster: boolean): Draft {
  const skip = (reason: string): Draft => ({ source, values: [], reason })
  const use = (field: Field, values: string[]): Draft => ({ source, field, values, reason: '' })
  const text = source
    .normalize('NFKC')
    .replace(/^(?:[-•*]|\d{1,2}[.、)])\s*/, '')
    .trim()
  if (!text || text.length > 220) return skip('请拆成更短的单条要求')
  if (uncertain.test(text)) return skip('可能是建议、举例或条件表达')
  const ban = blocked.test(text)
  const opening = head.test(text),
    ending = tail.test(text)
  const money = amounts(text)
  if (price.test(text) && money.length) {
    const why = conditionReason(text)
    if (why) return skip(why + '，请人工确认')
    if (
      ban ||
      uncertain.test(text) ||
      extraConditions.test(text) ||
      money.length !== 1 ||
      money[0].context ||
      /不是|不卖|不要|不止|并非|不为|或|[~至]|[0-9]-[0-9]/.test(text)
    )
      return skip('金额或条件有歧义，请自行填写约定价')
    if (opening || ending || heard.test(text) || /画面|角标|字幕/.test(text))
      return skip('还指定了位置或渠道，请拆开检查')
    return use('price', [String(money[0].cents / 100)])
  }
  if (price.test(text) && !money.length && /[¥0-9一二两三四五六七八九十]/.test(text))
    return skip('金额或单位不够明确，请确认完整原文')
  if (ban && (opening || ending || heard.test(text) || timed.test(text) || /画面|视频中段/.test(text)))
    return skip('避用范围有限，请手动核对指定时段和渠道')
  if (heard.test(text)) return skip('这条要求需要回听原声')
  if ((opening && ending) || (poster && (opening || ending))) return skip('时间条件无法直接套用')
  if (
    timed.test(text) &&
    (!/^(?:.*?)(?:开头|开场|片头|前|片尾|结尾|收尾|最后|末尾)\s*(?:前|最后)?\s*(?:3|三)\s*秒/.test(text) ||
      /时长|持续|至少|停留|每隔|之[后前]|到第|至第/.test(text))
  )
    return skip('仅支持片头或片尾 3 秒的文字要求')
  if (!ban && !show.test(text)) return skip('未识别为明确的文字要求')
  const words = literals(source)
  if (!words.length || words.some((s) => !compact(s) || s.length > 30 || /[,，、;；\n]/.test(s)))
    return skip('请用引号圈出短语，每个词不超过 30 字')
  if (/但|却|改成|改为|换成|而是|除了|不是|再加|保留.*(?:禁|不要)|不要.*改/.test(text))
    return skip('一句含多个操作，请拆分')
  if (/(?:不能|不得|不要|别|不允许|禁止)(?:缺|忘|漏|省|删)|没有|别忘/.test(text))
    return skip('请确认否定词的指向')
  if (ban) return use('forbidden', words)
  return use(opening ? 'intro' : ending ? 'outro' : 'required', words)
}
export function draftBrief(raw: string, poster: boolean): Draft[] {
  const parts = raw
    .replace(/\r/g, '')
    .split(/[\n。；;！!]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!parts.length) return []
  if (raw.length > 4800 || parts.length > 40) throw Error('一次最多整理 40 条、4800 个字符。请拆成几次处理。')
  const rows = parts.map((s) => suggestion(s, poster))
  const prices = new Set(rows.filter((r) => r.field === 'price').flatMap((r) => r.values))
  return rows.map((r) =>
    r.field === 'price' && prices.size > 1
      ? { source: r.source, values: [], reason: '多条口径给出了不同金额' }
      : r,
  )
}
export function applyDraft(rows: Draft[], selected: boolean[], base: Brief, poster: boolean) {
  const draft = { ...base }
  const groups = new Map<Field, string[]>()
  rows.forEach((row, i) => {
    if (!selected[i] || !row.field) return
    groups.set(row.field, [...(groups.get(row.field) || []), ...row.values])
  })
  for (const [field, items] of groups) {
    const list = terms(items.join('，'))
    if (field === 'price' && list.length !== 1) throw Error('请只选择一个约定价。')
    draft[field] = list.join('，')
    if (draft[field].length > 248) throw Error('单个字段太长，请减少所选要求。')
  }
  const reason = validate(draft, poster)
  if (reason) throw Error(reason)
  return draft
}
