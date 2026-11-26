// dsh-tcm-lit host half
//
// 中文中医文献检索插件：补上「中文期刊文献」这个缺口。
// 经方原文 / 衷中参西录原文 / PubMed 由 dsh-zhongzhong 负责，这里只做中文题录检索。
//
// 依赖全部内联，不 import @deepseek-ai/* —— 装进 profile 后没有那套依赖。

import { registerTcmLitTools } from './tools.js'

/** Cordis 插件名，必须与 cordis.patch.yml 中的行名一致。 */
export const name = 'dsh-tcm-lit'

/** Cordis 4 只认「服务名数组」这种 inject 形式。 */
export const inject = ['tools', 'systemPrompt']

/** 运行时技能名：用户可用 `/tcm-lit` 唤起。 */
export const SKILL_NAME = 'tcm-lit'

/** 提示词段落（100–199 是工具指引区；zhongzhong 占 120，这里放 130）。 */
export const SECTION = { name: 'tcm-lit:pointer', order: 130 }

export const POINTER = `# 中文中医文献检索（dsh-tcm-lit）

需要**中文**的中医文献（写参考文献、查某方某病的国内临床报道、核对期刊题录）时：
- \`tcm_lit_search({query})\` —— 中文检索式查题录（中文题名/刊名/年份/DOI/被引）；可加 year_from、year_to、journal、sort。
- \`tcm_lit_detail({work})\` —— DOI / OpenAlex id / 题名 → 单篇详情 + GB/T 7714-2015 著录。

边界：
- 只给查得到的题录，不编摘要。中文期刊摘要入库率低，没有就明说，让用户点 DOI 看原文。
- 古籍原文（《伤寒论》《金匮要略》《医学衷中参西录》）与英文 PubMed 文献仍走 \`zhongzhong_evidence\`，不要用本工具冒充。`

export const SKILL_CONTENT = `# 中文中医文献检索（dsh-tcm-lit）

两个工具，够用就停，不要为了「多查」反复调用。

## 什么时候用
- 用户要写中医论文/综述，需要中文参考文献或 GB/T 7714 著录；
- 需要查某方、某药、某证型、某疗法的**国内期刊**报道（与 zhongzhong_evidence 的古籍/PubMed 互补）；
- 用户给出 DOI 或题名，要完整题录。

## 检索
\`tcm_lit_search({ query, limit?:10, year_from?, year_to?, journal?, chinese_only?:true, sort?:相关度|被引|最新 })\`

- \`query\` 用中文，尽量「方名 + 病名/证型」两三个词，例如「柴胡桂枝汤 失眠」「肝郁脾虚 腹泻」「针刺 中风 康复」。
- 命中太多就加 \`year_from\` 或 \`journal\`；命中为零就去掉年份、换更宽的词。
- 返回里带 \`source\`：openalex 是主源，crossref 是兜底（OpenAlex 限流时会自动切）。

## 单篇
\`tcm_lit_detail({ work })\` —— work 可以是 DOI、OpenAlex id（W...）或题名。
返回 \`citation\` 就是可直接粘进参考文献表的 GB/T 7714-2015 串。

## 硬性纪律
1. **只报工具返回的题录**。作者、刊名、年份、卷期页、DOI 一个都不许补；缺就写缺。
2. **不编摘要**。\`abstract\` 为空是常态（中文期刊入库率低），如实告诉用户「该库无摘要，请点 DOI 看原文」。
3. **不把英文/预印本当中文文献**，也不要把 OpenAlex 的英文题名翻译成中文题名冒充原文。
4. 引用前核对：题名、年份、DOI 与用户要的不是同一篇就换检索词，不要硬凑。
5. 数据源限流（429）时如实说，别反复重试刷额度。`

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  ctx.systemPrompt.section({ name: SECTION.name, order: SECTION.order, text: POINTER })
  registerTcmLitTools(ctx)

  const skills = typeof ctx.get === 'function' ? ctx.get('skills') : ctx.skills
  if (skills !== undefined && typeof skills.register === 'function') {
    ctx.effect(() =>
      skills.register({
        name: SKILL_NAME,
        description:
          '中文中医文献检索：用中文检索式查中医期刊文献题录（题名/作者/刊名/年份/DOI/被引），单篇详情附 GB/T 7714-2015 著录。数据源 OpenAlex 中文库，失败退 Crossref。用户要中文参考文献、查国内临床报道、给 DOI 要题录时使用。',
        whenToUse: '中文中医文献、参考文献、GB/T 7714、文献题录、国内临床研究、期刊检索',
        content: SKILL_CONTENT,
        invocation: { modelInvocable: true, userInvocable: true }
      })
    )
  }
}

export { registerTcmLitTools }
