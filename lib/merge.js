// 同一篇文献在 OpenAlex 与 Crossref 里字段互补：
//   · OpenAlex 中文题名准，但英文刊物的中文文章常只留英文题名；
//   · Crossref 有卷期页和部分摘要，作者名却可能是「名 姓」。
// 合并规则：先挑「有中文题名」的那份当底，再用另一份补空缺字段。

import { hasChinese } from './openalex.js'

/**
 * @param {any} primary
 * @param {any | undefined} secondary
 */
export function mergeWorks(primary, secondary) {
  if (secondary === undefined || secondary === null) return { ...primary }
  const merged = { ...primary }
  for (const key of ['title', 'journal', 'volume', 'issue', 'pages', 'doi', 'abstract', 'type']) {
    if (!merged[key] && secondary[key]) merged[key] = secondary[key]
  }
  for (const key of ['year', 'cited', 'references']) {
    if (!Number.isFinite(merged[key]) && Number.isFinite(secondary[key])) merged[key] = secondary[key]
  }
  if (!Array.isArray(merged.authors) || merged.authors.length === 0) merged.authors = secondary.authors ?? []
  if (!Array.isArray(merged.topics) || merged.topics.length === 0) merged.topics = secondary.topics ?? []
  if (!merged.oaUrl && secondary.oaUrl) merged.oaUrl = secondary.oaUrl
  if (!merged.language && secondary.language) merged.language = secondary.language
  return merged
}

/**
 * 两份题录里优先取「中文题名」的那份。
 * @param {any | undefined} a
 * @param {any | undefined} b
 */
export function preferChinese(a, b) {
  if (a === undefined || a === null) return b
  if (b === undefined || b === null) return a
  const aChinese = hasChinese(a.title)
  const bChinese = hasChinese(b.title)
  if (aChinese && !bChinese) return mergeWorks(a, b)
  if (bChinese && !aChinese) return mergeWorks(b, a)
  if (String(a.title ?? '').length >= String(b.title ?? '').length) return mergeWorks(a, b)
  return mergeWorks(b, a)
}
