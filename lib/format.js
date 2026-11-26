// 题录 → 人读的 Markdown / GB/T 7714-2015 著录串。

const MAX_AUTHORS = 3

/** 作者串：超过 3 位用「等」。 */
export function authorLine(authors) {
  const list = (Array.isArray(authors) ? authors : []).filter((name) => String(name ?? '').trim() !== '')
  if (list.length === 0) return '佚名'
  const shown = list.slice(0, MAX_AUTHORS).join(', ')
  return list.length > MAX_AUTHORS ? `${shown}, 等` : shown
}

/** GB/T 7714-2015 顺序编码制的一条著录。 */
export function toGbt7714(work) {
  const type = typeMark(work?.type)
  const head = `${authorLine(work?.authors)}. ${work?.title ?? ''}[${type}].`

  // 期刊部分：刊名, 年, 卷(期): 页。缺哪段就少哪段，不要留空逗号。
  const published = []
  let issued = ''
  if (Number.isFinite(work?.year)) issued = String(work.year)
  if (work?.volume) issued = issued === '' ? String(work.volume) : `${issued}, ${work.volume}`
  if (work?.issue) issued = issued === '' ? `(${work.issue})` : `${issued}(${work.issue})`

  if (work?.journal) published.push(work.journal)
  if (issued !== '') published.push(issued)

  let tail = published.join(', ')
  if (work?.pages) tail = tail === '' ? work.pages : `${tail}: ${work.pages}`

  const parts = [head]
  if (tail !== '') parts.push(`${tail}.`)
  if (work?.doi) parts.push(`DOI: ${work.doi}.`)
  return parts.join(' ')
}

function typeMark(type) {
  const value = String(type ?? '').toLowerCase()
  if (value.includes('book')) return 'M'
  if (value.includes('preprint')) return 'EB/OL'
  if (value === '' || value.includes('article') || value.includes('journal')) return 'J'
  return 'J'
}

/** 检索结果 → Markdown。 */
export function renderSearch(query, payload) {
  const { sourceLabel, total, results, note, options } = payload
  const lines = []
  lines.push(`## 中文中医文献检索：${query}`)
  const filters = []
  if (options?.chineseOnly !== false) filters.push('中文文献')
  if (Number.isFinite(options?.yearFrom) || Number.isFinite(options?.yearTo)) {
    const from = Number.isFinite(options?.yearFrom) ? options.yearFrom : '不限'
    const to = Number.isFinite(options?.yearTo) ? options.yearTo : '不限'
    filters.push(`${from}–${to} 年`)
  }
  lines.push(`- 数据源：**${sourceLabel}**，命中 ${total} 条，列出 ${results.length} 条${filters.length > 0 ? `；筛选 ${filters.join('、')}` : ''}`)
  if (note) lines.push(`- 说明：${note}`)
  lines.push('')

  if (results.length === 0) {
    lines.push('没有检索到题录。可以换更宽的关键词（例如只留方名、病名或证型），或把年份范围去掉。')
    return lines.join('\n')
  }

  results.forEach((work, index) => {
    lines.push(`${index + 1}. **${work.title}**`)
    const meta = [authorLine(work.authors), work.journal || '（未标注刊名）', work.year ?? '（未标注年份）']
    if (work.cited > 0) meta.push(`被引 ${work.cited}`)
    lines.push(`   ${meta.join(' · ')}`)
    if (work.doi) lines.push(`   DOI [${work.doi}](https://doi.org/${work.doi})`)
    else if (work.id) lines.push(`   OpenAlex [${work.id}](https://openalex.org/${work.id})`)
    if (work.abstract) lines.push(`   摘要：${truncate(work.abstract, 160)}`)
  })

  lines.push('')
  lines.push('> 题录来自开放元数据（OpenAlex / Crossref）。中文期刊的摘要入库很少，需要摘要或全文请点 DOI 链接；英文/PubMed 文献用 `zhongzhong_evidence` 查。')
  return lines.join('\n')
}

/** 单篇详情 → Markdown。 */
export function renderDetail(work, meta) {
  const lines = []
  lines.push(`## ${work.title || '（无题名）'}`)
  lines.push('')
  lines.push(`- 作者：${authorLine(work.authors)}`)
  lines.push(`- 出处：${work.journal || '（未标注刊名）'}${Number.isFinite(work.year) ? `，${work.year}` : ''}${work.volume ? `，${work.volume}` : ''}${work.issue ? `(${work.issue})` : ''}${work.pages ? `：${work.pages}` : ''}`)
  if (work.doi) lines.push(`- DOI：${work.doi}（https://doi.org/${work.doi}）`)
  if (work.cited > 0) lines.push(`- 被引：${work.cited}`)
  if (work.references > 0) lines.push(`- 参考文献数：${work.references}`)
  if (work.topics && work.topics.length > 0) lines.push(`- 主题：${work.topics.join('、')}`)
  if (work.oaUrl) lines.push(`- 开放获取：${work.oaUrl}`)
  lines.push(`- 数据源：${meta?.sourceLabel ?? '未知'}`)
  lines.push('')
  lines.push('### 摘要')
  if (work.abstract) {
    lines.push(work.abstract)
  } else if (work.doi) {
    lines.push('该库未收录本篇中文摘要（中文期刊摘要入库率低）。请打开 DOI 链接查看原文摘要。')
  } else {
    lines.push('该库未收录摘要，也没有 DOI。可按「刊名 + 年份 + 题名」去知网/万方检索原文。')
  }
  lines.push('')
  lines.push('### GB/T 7714-2015 著录')
  lines.push('```')
  lines.push(toGbt7714(work))
  lines.push('```')
  return lines.join('\n')
}

function truncate(text, max) {
  const value = String(text ?? '')
  return value.length <= max ? value : `${value.slice(0, max)}…`
}
