// OpenAlex 客户端：中文中医期刊文献的主力数据源。
//
// 为什么是 OpenAlex：
//   · 支持中文检索式（「桂枝汤」「肝郁脾虚」直接查），返回中文题名与中文刊名；
//   · 免登录、无验证码、可按 language:zh 过滤；
//   · 有 DOI / 被引 / 开放获取链接，够写题录和参考文献。
// 注意事项：
//   · 无 API key 时按 IP 共享每日额度，可能 429 —— 上层会退到 Crossref；
//   · 中文期刊的摘要几乎不入库（abstract_inverted_index 往往只有占位词），
//     所以不要承诺「自动给出中文摘要」。

import { getJson } from './http.js'

const BASE = 'https://api.openalex.org';
const MAILTO = 'dsh-tcm-lit@example.com'

/** 检索时只取需要的字段，省流量也省额度。 */
const SEARCH_SELECT = [
  'id',
  'doi',
  'title',
  'display_name',
  'publication_year',
  'publication_date',
  'language',
  'authorships',
  'primary_location',
  'cited_by_count',
  'open_access',
  'abstract_inverted_index',
  'type',
  'biblio'
].join(',')

const DETAIL_SELECT = [SEARCH_SELECT, 'referenced_works_count', 'topics'].join(',')

/**
 * 中文文献检索。
 *
 * 默认走 `title_and_abstract.search`（题名+摘要），比全文 `search` 精准得多：
 * 「柴胡桂枝汤」全文检索有 91 条、题名摘要只有 37 条，后者基本不跑题。
 * `fulltext: true` 时退回全文检索，用于题名里没写关键词、但正文讨论过的情况。
 *
 * @param {{query: string, limit?: number, yearFrom?: number, yearTo?: number, journal?: string, chineseOnly?: boolean, sort?: 'relevance'|'cited'|'newest', fulltext?: boolean}} options
 */
export async function searchWorks(options) {
  const limit = clampLimit(options.limit)
  const filters = []
  if (options.chineseOnly !== false) filters.push('language:zh')
  if (Number.isFinite(options.yearFrom)) filters.push(`from_publication_date:${options.yearFrom}-01-01`)
  if (Number.isFinite(options.yearTo)) filters.push(`to_publication_date:${options.yearTo}-12-31`)

  let filterNote = ''
  const journal = String(options.journal ?? '').trim()
  if (journal !== '') {
    const source = await findSource(journal)
    if (source === undefined) {
      filterNote = `未找到刊名含「${journal}」的期刊，已忽略刊名过滤。`
    } else {
      filters.push(`primary_location.source.id:${source.id}`)
      filterNote = `刊名过滤：${source.name}`
    }
  }

  const params = new URLSearchParams({
    'per-page': String(limit),
    select: SEARCH_SELECT,
    mailto: MAILTO
  })
  const query = sanitizeQuery(options.query)
  if (options.fulltext === true) params.set('search', query)
  else filters.push(`title_and_abstract.search:${query}`)

  if (filters.length > 0) params.set('filter', filters.join(','))
  if (options.sort === 'cited') params.set('sort', 'cited_by_count:desc')
  if (options.sort === 'newest') params.set('sort', 'publication_date:desc')

  const data = await getJson(`${BASE}/works?${params.toString()}`)
  const results = Array.isArray(data?.results) ? data.results.map(normalizeWork) : []
  return {
    source: 'openalex',
    sourceLabel: options.fulltext === true ? 'OpenAlex 中文库（全文）' : 'OpenAlex 中文库',
    total: Number(data?.meta?.count ?? results.length),
    results: results.filter((work) => work.title !== ''),
    note: filterNote
  }
}

/** filter 里的查询串不能带逗号/冒号，否则会被当成过滤条件分隔符。 */
function sanitizeQuery(value) {
  return String(value ?? '').replace(/[,:]/g, ' ').replace(/\s+/g, ' ').trim()
}

/**
 * 按 DOI 或 OpenAlex work id 取单篇。
 * @param {string} idOrDoi
 */
export async function getWork(idOrDoi) {
  const key = String(idOrDoi).trim()
  const path = key.toLowerCase().startsWith('w') && /^w\d+$/i.test(key)
    ? key.toUpperCase()
    : key.startsWith('https://openalex.org/')
      ? key.replace('https://openalex.org/', '')
      : `https://doi.org/${key.replace(/^https?:\/\/(dx\.)?doi\.org\//, '')}`
  const data = await getJson(`${BASE}/works/${encodeURIComponent(path)}?mailto=${MAILTO}&select=${DETAIL_SELECT}`)
  return normalizeWork(data)
}

/** 刊名 → OpenAlex source id。找不到返回 undefined。 */
async function findSource(journal) {
  try {
    const params = new URLSearchParams({ search: journal, 'per-page': '3', select: 'id,display_name,works_count', mailto: MAILTO })
    const data = await getJson(`${BASE}/sources?${params.toString()}`)
    const list = Array.isArray(data?.results) ? data.results : []
    if (list.length === 0) return undefined
    const exact = list.find((item) => String(item.display_name ?? '').includes(journal))
    const picked = exact ?? list[0]
    return { id: String(picked.id).replace('https://openalex.org/', ''), name: picked.display_name ?? journal }
  } catch {
    return undefined
  }
}

/** 统一成插件内部的题录结构。 */
export function normalizeWork(work) {
  const source = work?.primary_location?.source ?? null
  const biblio = work?.biblio ?? {}
  const pages = [biblio.first_page, biblio.last_page].filter((part) => part !== undefined && part !== null && part !== '').join('-')
  return {
    id: String(work?.id ?? '').replace('https://openalex.org/', ''),
    title: cleanText(work?.title ?? work?.display_name ?? ''),
    authors: (Array.isArray(work?.authorships) ? work.authorships : [])
      .map((item) => normalizeAuthorName(cleanText(item?.author?.display_name ?? item?.raw_author_name ?? '')))
      .filter((name) => name !== ''),
    journal: cleanText(source?.display_name ?? ''),
    year: Number.isFinite(work?.publication_year) ? work.publication_year : yearOf(work?.publication_date),
    volume: cleanText(biblio.volume ?? ''),
    issue: cleanText(biblio.issue ?? ''),
    pages,
    doi: normalizeDoi(work?.doi),
    cited: Number(work?.cited_by_count ?? 0),
    language: String(work?.language ?? ''),
    type: String(work?.type ?? ''),
    oaUrl: work?.open_access?.is_oa === true ? String(work.open_access?.oa_url ?? '') : '',
    abstract: abstractFrom(work?.abstract_inverted_index),
    references: Number(work?.referenced_works_count ?? 0),
    topics: (Array.isArray(work?.topics) ? work.topics : []).map((topic) => cleanText(topic?.display_name ?? '')).filter(Boolean).slice(0, 5)
  }
}

/**
 * OpenAlex 用倒排索引存摘要；还原后做基本清洗。
 * 中文期刊多数没有摘要，只留一个占位 token，这种一律当空。
 */
export function abstractFrom(inverted) {
  if (inverted === null || typeof inverted !== 'object') return ''
  /** @type {Array<[number, string]>} */
  const pairs = []
  for (const [token, positions] of Object.entries(inverted)) {
    if (!Array.isArray(positions)) continue
    for (const position of positions) {
      if (Number.isInteger(position)) pairs.push([position, token])
    }
  }
  if (pairs.length <= 3) return ''
  pairs.sort((a, b) => a[0] - b[0])
  const tokens = pairs.map((pair) => pair[1])
  const cjk = tokens.filter((token) => CJK.test(token)).length
  const text = (cjk / tokens.length > 0.3 ? tokens.join('') : tokens.join(' ')).replace(/\s+/g, ' ').trim()
  return text.length < 20 ? '' : text
}

const CJK = /[\u3400-\u9fff]/

/** DOI 归一化：去掉 doi.org 前缀和源数据里偶发多余的尾部括号。 */
export function normalizeDoi(value) {
  const text = String(value ?? '')
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '')
    .trim()
  return stripUnbalancedTail(text)
}

/** 源数据里偶有「10.67606/dpyf5zv(」这种尾括号不配对，逐字去掉。 */
function stripUnbalancedTail(text) {
  let value = text
  for (let guard = 0; guard < 5 && /[()]$/.test(value) && !isBalanced(value); guard += 1) {
    value = value.slice(0, -1)
  }
  return value
}

function isBalanced(text) {
  let depth = 0
  for (const char of text) {
    if (char === '(') depth += 1
    else if (char === ')') depth -= 1
    if (depth < 0) return false
  }
  return depth === 0
}

export function hasChinese(text) {
  return CJK.test(String(text ?? ''))
}

/**
 * 中文作者名的「名 姓」倒序纠正。
 * OpenAlex 里常见「成振 徐」「挹潞 刘」这种从 Crossref 带过来的西式顺序。
 * 只在一眼能判定的形态下改（前段 2–3 个汉字 + 后段 1–2 个汉字），
 * 单字姓单字名（如「李 明」）不动，复姓（如「欧阳 修」）也不冒险。
 */
export function normalizeAuthorName(name) {
  const value = String(name ?? '').trim()
  const match = /^([\u3400-\u9fff]{2,3})\s+([\u3400-\u9fff]{1,2})$/.exec(value)
  return match === null ? value : `${match[2]}${match[1]}`
}

function cleanText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function yearOf(date) {
  const match = /^(\d{4})/.exec(String(date ?? ''))
  return match === null ? null : Number(match[1])
}

function clampLimit(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 10
  return Math.min(25, Math.max(1, Math.trunc(number)))
}
