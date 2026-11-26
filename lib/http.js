// 极简 HTTP 客户端：超时、重试、429/5xx 退避。
//
// 本机（Android + proot）上 api.openalex.org 走 Cloudflare，偶发 ETIMEDOUT；
// api.crossref.org 也会掉连接。所以统一在这里做「3 次尝试 + 退避」。

export class HttpError extends Error {
  /**
   * @param {string} message
   * @param {{status?: number, url?: string, body?: string}} [info]
   */
  constructor(message, info = {}) {
    super(message)
    this.name = 'HttpError'
    this.status = info.status ?? 0
    this.url = info.url ?? ''
    this.body = info.body ?? ''
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * GET 一个 JSON 接口。
 * @param {string} url
 * @param {{timeout?: number, retries?: number, headers?: Record<string,string>}} [options]
 * @returns {Promise<any>}
 */
export async function getJson(url, options = {}) {
  const timeout = options.timeout ?? 25_000
  const retries = options.retries ?? 2
  const headers = {
    'User-Agent': 'dsh-tcm-lit/0.1 (DeepSeek Harness plugin; Chinese TCM literature search)',
    Accept: 'application/json',
    ...(options.headers ?? {})
  }

  /** @type {HttpError | undefined} */
  let lastError
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (attempt > 0) await sleep(600 * attempt + Math.random() * 400)
    let response
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) })
    } catch (error) {
      lastError = new HttpError(`网络请求失败：${describeNetworkError(error)}`, { url })
      continue
    }

    const text = await response.text().catch(() => '')
    if (response.ok) {
      try {
        return JSON.parse(text)
      } catch {
        lastError = new HttpError('接口返回的不是 JSON（可能被拦截或改版）', {
          status: response.status,
          url,
          body: text.slice(0, 200)
        })
        continue
      }
    }

    // 429 / 5xx 值得重试；4xx 直接判失败
    if (response.status === 429 || response.status >= 500) {
      lastError = new HttpError(`接口暂时不可用（HTTP ${response.status}）`, {
        status: response.status,
        url,
        body: text.slice(0, 300)
      })
      if (response.status === 429) await sleep(1200)
      continue
    }
    throw new HttpError(`接口拒绝请求（HTTP ${response.status}）`, {
      status: response.status,
      url,
      body: text.slice(0, 300)
    })
  }
  throw lastError ?? new HttpError('请求失败', { url })
}

/** 把 undici 的嵌套错误压成一句人话。 */
function describeNetworkError(error) {
  const cause = error && typeof error === 'object' ? error.cause : undefined
  const code = cause && typeof cause === 'object' ? cause.code : undefined
  if (code === 'ETIMEDOUT' || error?.name === 'TimeoutError') return '连接超时'
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '域名解析失败'
  if (code === 'ECONNRESET' || code === 'ECONNREFUSED') return '连接被重置'
  return (code ?? error?.message ?? '未知错误').toString().slice(0, 80)
}
