// Crossref 客户端：兜底数据源 + 中文期刊题录补充。
//
// 定位：
//   · OpenAlex 每日额度用尽（429）或断网时，用 Crossref 顶上；
//   · Crossref 对中文 OA 期刊（汉斯、部分中医药刊）有完整题录与 DOI；
//   · 摘要只有少数刊提供，有就给，没有不编。

import { getJson } from './http.js'
import { hasChinese, normalizeDoi } from './openalex.js'

const BASE = 'https://api.crossref.org'
const MAILTO = 'dsh-tcm-lit@example.com'
const SELECT = [
  'DOI',
  'title',
  'author',
  'container-title',
  'issued',
  'type',
  'abstract',
  'is-referenced-by-count',
  'URL',
  'volume',
  'issue',
  'page',
  'language'
].join(',')

/**
 * Crossref 检索。
 * @param {{query: string, limit?: number, yearFrom?: number, yearTo?: number, chineseOnly?: boolean}} options
 */
export async function searchWorks(options) {
  const limit = Math.min(25, Math.max(1, Math.trunc(Number(options.limit ?? 10)) || 10))
  const filters = []
  if (Number.isFinite(options.yearFrom)) filters.push(`from-pub-date:${options.yearFrom}-01-01`)
  if (Number.isFinite(options.yearTo)) filters.push(`until-pub-date:${options.yearTo}-12-31`)

  const params = new URLSearchParams({
    query: options.query,
    rows: String(Math.min(40, limit * 3)),
    select: SELECT,
    mailto: MAILTO
  })
  if (filters.length > 0) params.set('filter', filters.join(','))

  const data = await getJson(`${BASE}/works?${params.toString()}`)
  const message = data?.message ?? {}
  let results = (Array.isArray(message.items) ? message.items : []).map(normalizeCrossrefWork).filter((work) => work.title !== '')
  if (options.chineseOnly !== false) {
    const chinese = results.filter((work) => hasChinese(work.title))
    // 中文命中太少时不要硬过滤到空，宁可把剩下的交回上层并标明
    if (chinese.length > 0) results = chinese
  }
  return {
    source: 'crossref',
    sourceLabel: 'Crossref',
    total: Number(message['total-results'] ?? results.length),
    results: results.slice(0, limit),
    note: ''
  }
}

/** 按 DOI 取单篇。 */
export async function getWork(doi) {
  const key = String(doi).trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
  const data = await getJson(`${BASE}/works/${encodeURIComponent(key)}?mailto=${MAILTO}`)
  return normalizeCrossrefWork(data?.message ?? {})
}

/** Crossref message → 插件内部题录结构（与 OpenAlex 同形）。 */
export function normalizeCrossrefWork(message) {
  const title = Array.isArray(message?.title) ? message.title[0] ?? '' : String(message?.title ?? '')
  const container = Array.isArray(message?.['container-title']) ? message['container-title'][0] ?? '' : ''
  const issued = message?.issued?.['date-parts']?.[0] ?? []
  const authors = (Array.isArray(message?.author) ? message.author : [])
    .map((author) => {
      if (typeof author?.name === 'string' && author.name.trim() !== '') return author.name.trim()
      const given = typeof author?.given === 'string' ? author.given.trim() : ''
      const family = typeof author?.family === 'string' ? author.family.trim() : ''
      if (given === '' && family === '') return ''
      // 中文作者按「姓+名」拼，别留成「成振 徐」
      if (hasChinese(given) && hasChinese(family)) return `${family}${given}`
      return [given, family].filter((part) => part !== '').join(' ')
    })
    .filter((name) => name !== '')
  return {
    id: '',
    title: clean(title),
    authors,
    journal: clean(container),
    year: Number.isInteger(issued[0]) ? issued[0] : null,
    volume: clean(message?.volume ?? ''),
    issue: clean(message?.issue ?? ''),
    pages: clean(message?.page ?? ''),
    doi: normalizeDoi(message?.DOI),
    cited: Number(message?.['is-referenced-by-count'] ?? 0),
    language: String(message?.language ?? ''),
    type: String(message?.type ?? ''),
    oaUrl: '',
    abstract: stripJats(message?.abstract ?? ''),
    references: 0,
    topics: []
  }
}

function stripJats(abstract) {
  if (typeof abstract !== 'string' || abstract.trim() === '') return ''
  const text = abstract
    .replace(/<jats:title[^>]*>[\s\S]*?<\/jats:title>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length < 20 ? '' : text
}

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}
