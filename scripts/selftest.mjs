// 真实接口自测：注册一个假 ctx，拿到两个工具并实际调用。
// 用法：node scripts/selftest.mjs

import { registerTcmLitTools } from '../lib/tools.js'

const tools = new Map()
const ctx = {
  tools: { register: (definition) => tools.set(definition.name, definition) }
}

registerTcmLitTools(ctx)

const ok = (label, value) => console.log(`\n=== ${label} ===\n${value}`)

const search = tools.get('tcm_lit_search')
const detail = tools.get('tcm_lit_detail')

if (search === undefined || detail === undefined) {
  console.error('工具注册失败')
  process.exit(1)
}

for (const query of ['桂枝汤', '肝郁脾虚 失眠', '针刺 中风']) {
  const result = await search.execute({ query, limit: 5 })
  ok(`tcm_lit_search(${query}) status=${result.status} source=${result.source} total=${result.total}`, result.markdown)
  if (result.results.length > 0) {
    const first = result.results[0]
    console.log('  首条结构化字段：', JSON.stringify({ title: first.title, journal: first.journal, year: first.year, doi: first.doi, authors: first.authors.slice(0, 2) }))
  }
}

const picked = await search.execute({ query: '桂枝汤', limit: 1 })
const doi = picked.results?.[0]?.doi
if (doi) {
  const info = await detail.execute({ work: doi })
  ok(`tcm_lit_detail(${doi}) status=${info.status}`, info.markdown)
  console.log('  citation:', info.citation)
} else {
  console.log('无 DOI，跳过 detail 测试')
}

const byTitle = await detail.execute({ work: '桂枝汤“三禁”小议' })
ok(`tcm_lit_detail(题名) status=${byTitle.status}`, byTitle.markdown?.slice(0, 500) ?? byTitle.message)
