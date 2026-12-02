const DEFAULT_GEMINI_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
]

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504])

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta'
const REQUEST_TIMEOUT_MS = 45000
const MODEL_REQUEST_TIMEOUT_MS = 18000
const MODEL_LIST_TIMEOUT_MS = 8000
const MAX_MODEL_ATTEMPTS = 8
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000

const MAX_MESSAGES = 16
const MAX_REQUEST_MESSAGES = 64
const MAX_MESSAGE_LENGTH = 4000
const MAX_TOTAL_LENGTH = 24000
const MAX_BODY_LENGTH = 100_000
const RATE_LIMIT_WINDOW_MS = 60_000
const RATE_LIMIT_MAX_REQUESTS = 12

const MODEL_CACHE_KEY = '__kredoriumGeminiModelCache'
const RATE_LIMIT_KEY = '__kredoriumChatRateLimits'

const modelCache = globalThis[MODEL_CACHE_KEY] ?? { models: [], expiresAt: 0 }
globalThis[MODEL_CACHE_KEY] = modelCache

const rateLimitStore = globalThis[RATE_LIMIT_KEY] ?? new Map()
globalThis[RATE_LIMIT_KEY] = rateLimitStore

const LANGUAGE_NAMES = {
  uz: 'o‘zbek tilida',
  en: 'ingliz tilida',
  ru: 'rus tilida',
  de: 'nemis tilida',
}

const BASE_SYSTEM_PROMPT = [
  'Siz Kredorium AI — o‘quv yordamchisiz.',
  'Foydalanuvchiga tushunarli, qisqa va amaliy javob bering.',
  'Murakkab mavzularni oddiy misollar va qadam-baqadam tushuntirish bilan izohlang.',
  'Agar savol o‘quv yoki umumiy bilimga oid bo‘lmasa, qisqa va xushmuomala javob bering.',
  'Matematik formulalarni tushunarli matn yoki Unicode belgilar bilan yozing; LaTeX va $ belgilaridan foydalanmang.',
  'Foydalanuvchi so‘ramasa, juda uzun javob bermang.',
]

function normalizeLanguage(value) {
  const code = String(value ?? '')
    .trim()
    .toLowerCase()

  return Object.prototype.hasOwnProperty.call(LANGUAGE_NAMES, code) ? code : 'uz'
}

function buildSystemPrompt(language) {
  const languageName = LANGUAGE_NAMES[normalizeLanguage(language)]

  return [
    ...BASE_SYSTEM_PROMPT,
    `Javobni foydalanuvchi savoli yozilgan tilda bering. Agar savol tili noaniq yoki aralash bo‘lsa, ${languageName} javob bering.`,
  ].join('\n')
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.end(JSON.stringify(payload))
}

function logSafe(level, message, meta = {}) {
  let suffix = ''

  try {
    const entries = Object.entries(meta).filter(([, value]) => value !== undefined && value !== '')
    if (entries.length > 0) suffix = ` ${JSON.stringify(Object.fromEntries(entries))}`
  } catch {
    suffix = ''
  }

  const line = `[api/chat] ${message}${suffix}`

  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.info(line)
}

function clientKey(req) {
  const forwarded = req.headers?.['x-forwarded-for']
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded
  const ip = typeof raw === 'string' ? raw.split(',')[0].trim() : ''

  return ip || req.socket?.remoteAddress || 'unknown'
}

function takeRateLimit(key) {
  const now = Date.now()

  if (rateLimitStore.size > 1000) {
    for (const [entryKey, entry] of rateLimitStore) {
      if (entry.resetAt <= now) rateLimitStore.delete(entryKey)
    }
  }

  const current = rateLimitStore.get(key)

  if (!current || current.resetAt <= now) {
    const resetAt = now + RATE_LIMIT_WINDOW_MS
    rateLimitStore.set(key, { count: 1, resetAt })
    return { allowed: true, remaining: RATE_LIMIT_MAX_REQUESTS - 1, resetAt }
  }

  if (current.count >= RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, remaining: 0, resetAt: current.resetAt }
  }

  current.count += 1

  return {
    allowed: true,
    remaining: RATE_LIMIT_MAX_REQUESTS - current.count,
    resetAt: current.resetAt,
  }
}

function applyRateLimitHeaders(res, limit) {
  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS))
  res.setHeader('X-RateLimit-Remaining', String(Math.max(limit.remaining, 0)))
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(limit.resetAt / 1000)))
}

async function readJsonBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (req.body.length > MAX_BODY_LENGTH) return null

      try {
        return JSON.parse(req.body)
      } catch {
        return null
      }
    }

    if (typeof req.body === 'object') {
      try {
        if (JSON.stringify(req.body).length > MAX_BODY_LENGTH) return null
      } catch {
        return null
      }

      return req.body
    }
  }

  let raw = ''

  try {
    for await (const chunk of req) {
      raw += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
      if (raw.length > MAX_BODY_LENGTH) return null
    }
  } catch {
    return null
  }

  if (!raw) return null

  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function normalizeRole(role) {
  if (role === 'assistant' || role === 'model') return 'model'
  if (role === 'user') return 'user'
  return null
}

function getMessageText(message) {
  if (typeof message === 'string') return message.trim().slice(0, MAX_MESSAGE_LENGTH)
  if (!message || typeof message !== 'object') return ''

  const value =
    typeof message.text === 'string'
      ? message.text
      : typeof message.content === 'string'
        ? message.content
        : ''

  return value.trim().slice(0, MAX_MESSAGE_LENGTH)
}

function buildContents(messages) {
  const recent = messages.slice(-MAX_MESSAGES)
  const firstUserIndex = recent.findIndex((message) => normalizeRole(message?.role) === 'user')
  if (firstUserIndex === -1) return []

  const contents = []
  let totalLength = 0

  for (const message of recent.slice(firstUserIndex)) {
    const role = normalizeRole(message?.role)
    const text = getMessageText(message)
    if (!role || !text) continue

    const remaining = MAX_TOTAL_LENGTH - totalLength
    if (remaining <= 0) break

    const clipped = text.slice(0, remaining)
    totalLength += clipped.length

    const previous = contents[contents.length - 1]

    if (previous?.role === role) {
      previous.parts[0].text += `\n\n${clipped}`
    } else {
      contents.push({ role, parts: [{ text: clipped }] })
    }
  }

  return contents
}

function buildRequestContents(body) {
  if (Array.isArray(body?.messages) && body.messages.length) {
    return buildContents(body.messages)
  }

  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
  if (!prompt) return []

  return [{ role: 'user', parts: [{ text: prompt.slice(0, MAX_TOTAL_LENGTH) }] }]
}

function extractResponseText(data) {
  const parts = data?.candidates?.[0]?.content?.parts
  if (!Array.isArray(parts)) return ''

  return parts
    .map((part) => (typeof part?.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim()
}

function redactSecret(value, secret) {
  const text = String(value ?? '')
  if (!secret) return text

  return text.split(secret).join('[hidden]')
}

function truncate(value, limit = 240) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

function readApiKey() {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
    process.env.GOOGLE_API_KEY,
  ]

  for (const raw of candidates) {
    const value = String(raw ?? '')
      .trim()
      .replace(/^['"]|['"]$/g, '')
      .trim()

    if (!value) continue
    if (/^(your|replace|change|paste|insert)[-_\s]/i.test(value)) continue
    if (/^(gemini_api_key|api_key|undefined|null)$/i.test(value)) continue

    return value
  }

  return ''
}

function normalizeModelName(value) {
  const name = String(value ?? '')
    .trim()
    .replace(/^models\//i, '')
    .replace(/^['"]|['"]$/g, '')
    .trim()

  if (!name) return ''
  if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name)) return ''
  if (/^(embedding|aqa|imagen|veo|tts|audio|live)/i.test(name)) return ''

  return name
}

function getConfiguredModels() {
  const raw = process.env.GEMINI_MODELS ?? process.env.GEMINI_MODEL ?? ''

  return String(raw)
    .split(/[,;\s]+/)
    .map(normalizeModelName)
    .filter(Boolean)
}

function rankModelNames(names) {
  const preferred = DEFAULT_GEMINI_MODELS
  const seen = new Set()

  const unique = names
    .map(normalizeModelName)
    .filter((name) => {
      if (!name || seen.has(name)) return false
      seen.add(name)
      return true
    })

  const score = (name) => {
    let value = 0

    if (/2\.5/i.test(name)) value += 30
    else if (/2\.0/i.test(name)) value += 20
    else if (/1\.5/i.test(name)) value += 10
    if (/flash/i.test(name)) value += 12
    if (/lite|8b/i.test(name)) value += 4
    if (/pro/i.test(name)) value += 6
    if (/preview|exp/i.test(name)) value -= 4
    if (/latest/i.test(name)) value += 2
    if (/embedding|aqa|imagen|veo|tts|audio|live|vision|image|learnlm|gemma/i.test(name)) {
      value -= 50
    }

    return value
  }

  return unique.sort((a, b) => {
    const aIndex = preferred.indexOf(a)
    const bIndex = preferred.indexOf(b)

    if (aIndex !== -1 || bIndex !== -1) {
      if (aIndex === -1) return 1
      if (bIndex === -1) return -1
      return aIndex - bIndex
    }

    return score(b) - score(a)
  })
}

function getCachedModels() {
  if (modelCache.expiresAt > Date.now() && modelCache.models.length > 0) {
    return modelCache.models
  }

  return null
}

function cacheModels(models) {
  modelCache.models = models
  modelCache.expiresAt = Date.now() + MODEL_CACHE_TTL_MS
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs))

  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function readErrorDetail(response, apiKey) {
  const text = await response.text().catch(() => '')
  if (!text) return ''

  let detail

  try {
    const data = JSON.parse(text)
    detail = String(data?.error?.message || data?.error || text)
  } catch {
    detail = text
  }

  return truncate(redactSecret(detail, apiKey), 500)
}

function isApiKeyError(detail) {
  return /api[\s_-]?key|invalid.*key|key.*invalid|unauthenticated|unregistered caller|permission denied|access not configured/i.test(
    String(detail || '')
  )
}

function isModelUnavailableDetail(detail) {
  return /model.*(not found|not supported|does not exist|is not available|unsupported)|not found.*model|unknown model|no such model|does not support.*generateContent|only supports/i.test(
    String(detail || '')
  )
}

function isRetryableBadRequest(detail) {
  return /system.?instruction|unsupported|not supported|does not support|invalid.*(?:model|argument|field)|unknown.*(?:field|name)|model.*(?:not|does not)/i.test(
    String(detail || '')
  )
}

function clampRetryAfter(value) {
  return Math.min(Math.max(Math.round(value), 1), 3600)
}

function parseRetryAfter(value) {
  const text = String(value ?? '').trim()
  if (!text) return 0

  if (/^\d+$/.test(text)) return clampRetryAfter(Number(text))

  const timestamp = Date.parse(text)
  if (Number.isNaN(timestamp)) return 0

  return clampRetryAfter((timestamp - Date.now()) / 1000)
}

function readRetryAfter(response) {
  try {
    return parseRetryAfter(response?.headers?.get?.('retry-after'))
  } catch {
    return 0
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))
}

async function discoverModels(apiKey, deadline) {
  const cached = getCachedModels()
  if (cached) return { models: cached, status: 0, detail: '' }

  const remaining = deadline - Date.now()
  if (remaining < 1000) return { models: [], status: 0, detail: '' }

  let response

  try {
    response = await fetchWithTimeout(
      `${GEMINI_API_BASE}/models?pageSize=1000`,
      {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
      },
      Math.min(MODEL_LIST_TIMEOUT_MS, remaining)
    )
  } catch (error) {
    logSafe('warn', 'Model list request failed', { reason: error?.name || 'network' })
    return { models: [], status: 0, detail: '' }
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response, apiKey)
    logSafe('warn', 'Model list request rejected', {
      status: response.status,
      detail: truncate(detail, 160),
    })
    return { models: [], status: response.status, detail }
  }

  const data = await response.json().catch(() => null)
  const names = (Array.isArray(data?.models) ? data.models : [])
    .filter(
      (model) =>
        Array.isArray(model?.supportedGenerationMethods) &&
        model.supportedGenerationMethods.includes('generateContent')
    )
    .map((model) => normalizeModelName(model?.name))
    .filter(Boolean)

  const ranked = rankModelNames(names)

  if (ranked.length > 0) {
    cacheModels(ranked)
    logSafe('info', 'Gemini models discovered', {
      count: ranked.length,
      top: ranked.slice(0, 3).join(', '),
    })
  }

  return { models: ranked, status: 0, detail: '' }
}

async function callModel(model, apiKey, contents, deadline, systemPrompt) {
  const remaining = deadline - Date.now()
  if (remaining <= 500) return { kind: 'deadline', model }

  const timeoutMs = Math.min(MODEL_REQUEST_TIMEOUT_MS, remaining)
  let response

  try {
    response = await fetchWithTimeout(
      `${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            topP: 0.95,
            maxOutputTokens: 1200,
          },
        }),
      },
      timeoutMs
    )
  } catch (error) {
    if (error?.name === 'AbortError') return { kind: 'timeout', model }
    logSafe('warn', 'Gemini request failed', { model, reason: error?.name || 'network' })
    return { kind: 'network', model }
  }

  if (!response.ok) {
    const detail = await readErrorDetail(response, apiKey)

    if (response.status === 404 || isModelUnavailableDetail(detail)) {
      logSafe('info', 'Gemini model unavailable, trying fallback', {
        model,
        status: response.status,
      })
      return { kind: 'model-missing', status: response.status, detail, model }
    }

    logSafe('warn', 'Gemini model returned an error', {
      model,
      status: response.status,
      detail: truncate(detail, 160),
    })

    return {
      kind: 'http-error',
      status: response.status,
      detail,
      model,
      retryAfter: readRetryAfter(response),
    }
  }

  const data = await response.json().catch(() => null)
  if (!data) return { kind: 'invalid-json', status: 502, model }

  const reply = extractResponseText(data)
  if (reply) return { kind: 'success', reply, model }

  const finishReason = data?.candidates?.[0]?.finishReason
  const blockReason = data?.promptFeedback?.blockReason

  if (finishReason === 'SAFETY' || blockReason) {
    return { kind: 'blocked', model, finishReason, blockReason }
  }

  return { kind: 'empty', model, finishReason }
}

function mergeCandidates(current, discovered, tried) {
  const merged = []

  for (const model of rankModelNames(discovered)) {
    if (!tried.has(model) && !merged.includes(model)) merged.push(model)
  }

  for (const model of current) {
    if (!merged.includes(model)) merged.push(model)
  }

  return merged
}

function finalErrorPayload(failure, retryAfter = 0) {
  if (!failure) {
    return {
      status: 502,
      error: 'AI xizmatiga ulanib bo‘lmadi. Birozdan so‘ng qayta urinib ko‘ring.',
    }
  }

  if (failure.kind === 'timeout' || failure.kind === 'deadline') {
    return {
      status: 504,
      error: 'AI javobi vaqtida kelmadi. Internet aloqasini tekshirib, qayta urinib ko‘ring.',
    }
  }

  if (retryAfter > 0) {
    return {
      status: 429,
      retryAfter,
      error: `So‘rovlar limiti tugadi. Taxminan ${retryAfter} soniyadan so‘ng qayta urinib ko‘ring.`,
    }
  }

  if (failure.kind === 'model-missing') {
    return {
      status: 502,
      error:
        'AI modeli hozircha javob bermayapti. Birozdan so‘ng qayta urinib ko‘ring. Muammo davom etsa, administrator GEMINI_API_KEY va model sozlamalarini tekshirsin.',
    }
  }

  if (failure.kind === 'blocked') {
    return {
      status: 502,
      error: 'Bu so‘rovga javob berilmadi. Savolni boshqacha ifodalab ko‘ring.',
    }
  }

  if (failure.kind === 'empty') {
    return {
      status: 502,
      error: 'Bo‘sh javob keldi. Savolni qisqaroq yoki aniqroq yozib ko‘ring.',
    }
  }

  if (failure.kind === 'http-error' && failure.status === 429) {
    const wait = retryAfter > 0 ? retryAfter : 15

    return {
      status: 429,
      retryAfter: wait,
      error: `So‘rovlar limiti tugadi. Taxminan ${wait} soniyadan so‘ng qayta urinib ko‘ring.`,
    }
  }

  if (failure.kind === 'http-error' && (failure.status === 401 || failure.status === 403)) {
    return {
      status: 500,
      error: 'AI xizmati kaliti yoki ruxsatlari sozlanmagan. Administratorga murojaat qiling.',
    }
  }

  return {
    status: 502,
    error: 'AI xizmatida xatolik yuz berdi. Birozdan so‘ng qayta urinib ko‘ring.',
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return sendJson(res, 405, { error: 'Faqat POST so‘rovlari qabul qilinadi.' })
  }

  const limit = takeRateLimit(clientKey(req))
  applyRateLimitHeaders(res, limit)

  if (!limit.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000))
    res.setHeader('Retry-After', String(retryAfter))
    return sendJson(res, 429, {
      error: `So‘rovlar juda ko‘p. Taxminan ${retryAfter} soniyadan so‘ng qayta urinib ko‘ring.`,
      retryAfter,
    })
  }

  const contentType = String(req.headers?.['content-type'] || '').toLowerCase()
  if (contentType && !contentType.includes('application/json')) {
    return sendJson(res, 415, { error: 'Content-Type application/json bo‘lishi kerak.' })
  }

  const apiKey = readApiKey()

  if (!apiKey) {
    logSafe('error', 'GEMINI_API_KEY is missing or empty')
    return sendJson(res, 500, {
      error:
        'AI xizmati sozlanmagan. Administrator Vercel’da GEMINI_API_KEY environment variable’ini qo‘shishi kerak.',
    })
  }

  const body = await readJsonBody(req)

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return sendJson(res, 400, { error: 'So‘rov tanasi noto‘g‘ri yoki bo‘sh.' })
  }

  if (Array.isArray(body.messages) && body.messages.length > MAX_REQUEST_MESSAGES) {
    return sendJson(res, 400, { error: 'Juda ko‘p xabar yuborildi.' })
  }

  const contents = buildRequestContents(body)

  if (!contents.length) {
    return sendJson(res, 400, { error: 'Savol matni topilmadi (prompt yoki messages kerak).' })
  }

  const systemPrompt = buildSystemPrompt(body.language)
  const deadline = Date.now() + REQUEST_TIMEOUT_MS
  const tried = new Set()
  let candidates = rankModelNames([...getConfiguredModels(), ...DEFAULT_GEMINI_MODELS])
  let discoveryRequested = false
  let attempts = 0
  let lastFailure = null
  let retryAfter = 0

  while (candidates.length > 0 && attempts < MAX_MODEL_ATTEMPTS && Date.now() < deadline) {
    const model = candidates.shift()

    if (!model || tried.has(model)) continue

    tried.add(model)
    attempts += 1

    const result = await callModel(model, apiKey, contents, deadline, systemPrompt)

    if (result.kind === 'success') {
      logSafe('info', 'Gemini reply generated', { model })
      return sendJson(res, 200, { reply: result.reply })
    }

    lastFailure = result

    if (result.kind === 'blocked') {
      return sendJson(res, 502, {
        error: 'Bu so‘rovga javob berilmadi. Savolni boshqacha ifodalab ko‘ring.',
      })
    }

    if (result.kind === 'http-error') {
      if (result.retryAfter > 0) retryAfter = Math.max(retryAfter, result.retryAfter)

      if (result.status === 401 || result.status === 403 || isApiKeyError(result.detail)) {
        logSafe('error', 'Gemini API key rejected', {
          status: result.status,
          detail: truncate(result.detail, 160),
        })
        return sendJson(res, 500, {
          error:
            'AI xizmati kaliti noto‘g‘ri yoki ruxsatlari yetarli emas. Administratorga murojaat qiling.',
        })
      }

      if (
        result.status === 400 &&
        !isModelUnavailableDetail(result.detail) &&
        !isRetryableBadRequest(result.detail)
      ) {
        return sendJson(res, 502, {
          error: 'AI so‘rovni qabul qilmadi. Savolni qisqaroq yozib, qayta urinib ko‘ring.',
        })
      }

      if (
        RETRYABLE_STATUS_CODES.has(result.status) &&
        candidates.length > 0 &&
        Date.now() + 600 < deadline
      ) {
        await sleep(result.status === 429 ? 400 : 300)
      }
    }

    const needsDiscovery =
      result.kind === 'model-missing' ||
      (result.kind === 'http-error' && isModelUnavailableDetail(result.detail))

    if (needsDiscovery && !discoveryRequested) {
      discoveryRequested = true
      const discovery = await discoverModels(apiKey, deadline)

      if (
        discovery.status === 401 ||
        discovery.status === 403 ||
        isApiKeyError(discovery.detail)
      ) {
        logSafe('error', 'Gemini model list rejected', {
          status: discovery.status,
          detail: truncate(discovery.detail, 160),
        })
        return sendJson(res, 500, {
          error:
            'AI xizmati kaliti noto‘g‘ri yoki ruxsatlari yetarli emas. Administratorga murojaat qiling.',
        })
      }

      candidates = mergeCandidates(candidates, discovery.models, tried)
    }

    if (result.kind === 'timeout' && deadline - Date.now() < 5000) {
      return sendJson(res, 504, {
        error: 'AI javobi vaqtida kelmadi. Internet aloqasini tekshirib, qayta urinib ko‘ring.',
      })
    }
  }

  const failure = finalErrorPayload(lastFailure, retryAfter)
  logSafe('warn', 'Gemini request failed after all attempts', {
    attempts,
    kind: lastFailure?.kind || 'unknown',
    status: lastFailure?.status || 0,
    retryAfter,
  })

  if (failure.retryAfter) {
    res.setHeader('Retry-After', String(failure.retryAfter))
  }

  return sendJson(res, failure.status, {
    error: failure.error,
    ...(failure.retryAfter ? { retryAfter: failure.retryAfter } : {}),
  })
}

export const config = {
  maxDuration: 60,
}
