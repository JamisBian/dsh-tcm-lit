# dsh-tcm-lit

中文中医文献检索插件（DeepSeek Harness / Cordis）。补的是 `dsh-zhongzhong` 没覆盖的那块：**中文期刊文献题录**。

## 工具

| 工具 | 作用 |
| --- | --- |
| `tcm_lit_search` | 中文检索式查中医期刊文献：题名、作者、刊名、年份、DOI、被引 |
| `tcm_lit_detail` | 单篇详情（DOI / OpenAlex id / 题名）+ GB/T 7714-2015 著录 |

## 数据源

- **OpenAlex 中文库**（主）：免登录、支持中文检索式、可按 `language:zh` 过滤。无 API key 时按 IP 共享每日额度，可能 429。
- **Crossref**（兜底）：OpenAlex 限流/断网时自动切换，中文题录同样可用。

## 边界（重要）

- 只返回库中真实存在的题录字段，**不生成摘要**。中文期刊摘要入库率低，`abstract` 常为空，工具会提示用户点 DOI 看原文。
- **不含古籍原文**。《伤寒论》《金匮要略》《医学衷中参西录》与 PubMed 仍由 `dsh-zhongzhong` 的 `zhongzhong_evidence` 负责。
- 知网、万方、维普、SinoMed 需要登录或反爬（验证码 / JS 校验 / 重定向登录），本机抓不稳，所以没有接入。

## 安装

本地 link 安装（与 `dsh-zhongzhong` 相同）：

```bash
dsh plugin --profile web add link:/root/workspace/tcm-lit-build/dsh-tcm-lit
```

并在 profile 的 `package.json` 的 `dsh.profile.bundles` 里追加 `dsh-tcm-lit`，或用 `plugin_manager` 的 `install_bundle`。

## 自测

```bash
node scripts/selftest.mjs
```

会真实请求 OpenAlex / Crossref，打印中文检索结果与 GB/T 7714 著录串。
