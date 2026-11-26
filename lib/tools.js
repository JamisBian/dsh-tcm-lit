// dsh-tcm-lit 工具集（Host 侧）
//
// 两个工具：
//   tcm_lit_search —— 中文中医文献题录检索（OpenAlex 中文库 → Crossref 兜底）
//   tcm_lit_detail —— 单篇详情 + GB/T 7714-2015 著录
//
// 设计约束（写给自己，也写在 README 里）：
//   · 只给「查得到的」：题录、DOI、被引；不编摘要、不编刊名年份。
//   · 中文期刊摘要入库率低，输出里必须说清楚，别让模型以为「没有摘要＝没有这篇」。

import * as openalex from './openalex.js'
import * as crossref from './crossref.js'
import { renderSearch, renderDetail, toGbt7714 } from './format.js'
import { preferChinese } from './merge.js'

const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
const num = (description) => ({ type: 'number', description })
const obj = (description) => ({ type: 'object', description })
const TEXT_ONLY = (_value, text) => [{ type: 'text', text }]

function tool(definition) {
  return {
    name: definition.name,
    description: definition.description,
    parameters: definition.parameters,
    output: definition.output,
    async execute(args, exec) {
      return definition.execute(args, exec)
    }
  }
}

const SORTS = { 相关度: 'relevance', 被引: 'cited', 最新: 'newest' }

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function registerTcmLitTools(ctx) {
  ctx.tools.register(
    tool({
      name: 'tcm_lit_search',
      description:
        '中文中医文献检索：用中文检索式（方名、药名、病名、证型、治法）查中医期刊文献题录，返回中文题名、作者、刊名、年份、DOI、被引次数。' +
        '数据来自 OpenAlex 中文库（免登录），失败自动退到 Crossref。适合写论文找中文参考文献、查某方某病的现代研究、核对国内临床报道。' +
        '不返回古籍原文（那用 zhongzhong_evidence），也不保证有中文摘要。',
      parameters: {
        type: 'object',
        properties: {
          query: str('中文检索式，例如「桂枝汤」「肝郁脾虚 失眠」「针刺 中风」'),
          limit: { type: 'integer', description: '返回条数 1–25，默认 10' },
          year_from: num('起始年份，例如 2010（可省略）'),
          year_to: num('截止年份，例如 2024（可省略）'),
          journal: str('期刊名过滤，例如「中国针灸」（可省略）'),
          chinese_only: { type: 'boolean', description: '是否只保留中文文献，默认 true；设为 false 可连同英文题录一起看' },
          fulltext: { type: 'boolean', description: '默认只查题名+摘要（精准）；设为 true 改查全文，题名里没写关键词时用，结果更宽也更吵' },
          sort: { type: 'string', enum: Object.keys(SORTS), description: '排序：相关度（默认）/ 被引 / 最新' }
        },
        required: ['query']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'empty', 'error'] },
            source: str('实际使用的数据源'),
            total: { type: 'integer', description: '命中总数' },
            results: { type: 'array', items: { type: 'object' }, description: '题录列表' },
            markdown: str('人读结果'),
            message: str('提示')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, value.markdown ?? `Error: ${value.message ?? '检索失败'}`)
      },
      async execute(args) {
        const query = String(args?.query ?? '').trim()
        if (query === '') {
          return { status: 'error', message: '缺少检索词 query。', markdown: '缺少检索词 `query`。' }
        }
        const options = {
          query,
          limit: Number(args?.limit ?? 10),
          yearFrom: Number.isFinite(Number(args?.year_from)) ? Number(args.year_from) : undefined,
          yearTo: Number.isFinite(Number(args?.year_to)) ? Number(args.year_to) : undefined,
          journal: String(args?.journal ?? '').trim(),
          chineseOnly: args?.chinese_only !== false,
          fulltext: args?.fulltext === true,
          sort: SORTS[args?.sort] ?? 'relevance'
        }
        const attempts = []
        for (const source of ['openalex', 'crossref']) {
          try {
            const payload = source === 'openalex' ? await openalex.searchWorks(options) : await crossref.searchWorks(options)
            const markdown = renderSearch(query, { ...payload, options })
            if (payload.results.length === 0 && attempts.length > 0) {
              return {
                status: 'empty',
                source: payload.source,
                total: payload.total,
                results: [],
                markdown: `${markdown}\n\n（${attempts.join('；')}）`,
                message: '没有命中'
              }
            }
            return {
              status: payload.results.length === 0 ? 'empty' : 'ok',
              source: payload.source,
              total: payload.total,
              results: payload.results,
              markdown,
              message: attempts.length > 0 ? `已切换数据源：${attempts.join('；')}` : ''
            }
          } catch (error) {
            attempts.push(`${source === 'openalex' ? 'OpenAlex' : 'Crossref'} 失败：${messageOf(error)}`)
          }
        }
        return {
          status: 'error',
          message: attempts.join('；'),
          markdown: `# 检索失败\n\n${attempts.map((line) => `- ${line}`).join('\n')}\n\n可能是网络不通或接口限流，稍后重试；也可以先用 \`web_search\` 粗查。`
        }
      }
    })
  )

  ctx.tools.register(
    tool({
      name: 'tcm_lit_detail',
      description:
        '取单篇中文中医文献的详情：题名、作者、刊名卷期页、DOI、被引、主题、摘要（若库中有），并附 GB/T 7714-2015 参考文献著录。' +
        '输入可以是 DOI（10.xxxx/...）、OpenAlex work id（如 W4385318091），或直接给题名（会先检索取第一条）。',
      parameters: {
        type: 'object',
        properties: {
          work: str('DOI、OpenAlex id 或题名'),
          with_abstract: { type: 'boolean', description: '是否附带摘要（默认 true；中文期刊常常没有）' }
        },
        required: ['work']
      },
      output: {
        schema: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok', 'not_found', 'error'] },
            work: obj('题录'),
            citation: str('GB/T 7714-2015 著录'),
            markdown: str('人读详情'),
            message: str('提示')
          }
        },
        render: (_args, value) => TEXT_ONLY(value, value.markdown ?? `Error: ${value.message ?? '查询失败'}`)
      },
      async execute(args) {
        const input = String(args?.work ?? '').trim()
        if (input === '') {
          return { status: 'error', message: '缺少 work 参数。', markdown: '缺少 `work` 参数（DOI / OpenAlex id / 题名）。' }
        }
        const withAbstract = args?.with_abstract !== false
        const key = input.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').trim()

        /** @type {{work: any, sourceLabel: string} | undefined} */
        let found
        const errors = []

        const looksLikeDoi = /^10\.\d{4,9}\//.test(key)
        const looksLikeId = /^W\d+$/i.test(key)
        const looksLikeUrl = /openalex\.org\/W\d+/i.test(key)

        if (looksLikeDoi) {
          // 双源并发取同一篇，再按「有中文题名优先」合并，字段互补
          const [openalexResult, crossrefResult] = await Promise.allSettled([
            openalex.getWork(key),
            crossref.getWork(key)
          ])
          const fromOpenalex = openalexResult.status === 'fulfilled' ? openalexResult.value : undefined
          const fromCrossref = crossrefResult.status === 'fulfilled' ? crossrefResult.value : undefined
          if (openalexResult.status === 'rejected') errors.push(`OpenAlex：${messageOf(openalexResult.reason)}`)
          if (crossrefResult.status === 'rejected') errors.push(`Crossref：${messageOf(crossrefResult.reason)}`)
          if (fromOpenalex !== undefined || fromCrossref !== undefined) {
            found = {
              work: preferChinese(fromOpenalex, fromCrossref),
              sourceLabel: [fromOpenalex ? 'OpenAlex' : '', fromCrossref ? 'Crossref' : ''].filter(Boolean).join(' + ')
            }
          }
        } else if (looksLikeId || looksLikeUrl) {
          found = await firstSuccess([
            async () => ({ work: await openalex.getWork(key), sourceLabel: 'OpenAlex' })
          ], errors)
        } else {
          found = await firstSuccess([
            async () => {
              const payload = await openalex.searchWorks({ query: input, limit: 1, chineseOnly: false })
              if (payload.results.length === 0) throw new Error('OpenAlex 无命中')
              return { work: payload.results[0], sourceLabel: 'OpenAlex' }
            },
            async () => {
              const payload = await crossref.searchWorks({ query: input, limit: 1 })
              if (payload.results.length === 0) throw new Error('Crossref 无命中')
              return { work: payload.results[0], sourceLabel: 'Crossref' }
            }
          ], errors)
        }

        if (found === undefined) {
          return {
            status: 'error',
            message: errors.join('；') || '未找到该文献',
            markdown: `未找到「${input}」。${errors.length > 0 ? `\n\n${errors.map((line) => `- ${line}`).join('\n')}` : ''}`
          }
        }

        const work = found.work
        if (withAbstract === false) work.abstract = ''
        const markdown = renderDetail(work, { sourceLabel: found.sourceLabel })
        return {
          status: 'ok',
          work,
          citation: toGbt7714(work),
          markdown,
          message: work.abstract
            ? ''
            : work.doi
              ? '该库未收录中文摘要，请打开 DOI 看原文。'
              : '该库无摘要也无 DOI，可按「刊名 + 年份 + 题名」去知网/万方检索原文。'
        }
      }
    })
  )
}

/** 依次尝试多个取值函数，返回第一个成功的。 */
async function firstSuccess(fns, errors) {
  for (const fn of fns) {
    try {
      return await fn()
    } catch (error) {
      errors.push(messageOf(error))
    }
  }
  return undefined
}

function messageOf(error) {
  if (error && typeof error === 'object' && typeof error.message === 'string') return error.message.slice(0, 160)
  return String(error).slice(0, 160)
}

export { SORTS }
