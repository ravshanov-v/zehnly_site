const CHAT_ENDPOINT = '/api/chat'
const REQUEST_TIMEOUT_MS = 45000
const MAX_MESSAGES = 16
const MAX_MESSAGE_LENGTH = 4000
const MAX_TOTAL_LENGTH = 24000

const ERROR_MESSAGES = {
  uz: {
    emptyQuestion: 'Savol matni bo‘sh. Iltimos, savolingizni yozing.',
    invalidRequest: 'So‘rov formati noto‘g‘ri. Savolni qisqaroq yozib, qayta urinib ko‘ring.',
    notFound: 'AI xizmati topilmadi. Sahifani yangilab, qayta urinib ko‘ring.',
    unsupported: 'AI xizmati so‘rovni qabul qilmadi. Sahifani yangilab, qayta urinib ko‘ring.',
    rateLimited: (seconds) =>
      `So‘rovlar limiti tugadi. Taxminan ${seconds} soniyadan so‘ng qayta urinib ko‘ring.`,
    rateLimitedNoWait: 'So‘rovlar limiti tugadi. Bir oz kutib, qayta urinib ko‘ring.',
    timeout:
      'So‘rov 45 soniya ichida javob olmadi. Internet aloqasini tekshirib, qayta urinib ko‘ring.',
    unavailable: 'AI servisi vaqtincha band. Bir oz kutib, qayta urinib ko‘ring.',
    serverError: (status) => `Server xatosi (${status}). Qayta urinib ko‘ring.`,
    unexpectedResponse:
      'AI serveri kutilmagan javob qaytardi. Sahifani yangilab, qayta urinib ko‘ring.',
    emptyReply: 'Bo‘sh javob keldi. Savolni qisqaroq yoki aniqroq yozib ko‘ring.',
    network: 'Tarmoq xatosi yuz berdi. Internet aloqasini tekshirib, qayta urinib ko‘ring.',
    unknown: 'Noma’lum xatolik yuz berdi. Qayta urinib ko‘ring.',
    aborted: 'So‘rov bekor qilindi.',
  },
  en: {
    emptyQuestion: 'Your question is empty. Please type something.',
    invalidRequest: 'The request was invalid. Try a shorter question and try again.',
    notFound: 'The AI service was not found. Refresh the page and try again.',
    unsupported: 'The AI service rejected the request. Refresh the page and try again.',
    rateLimited: (seconds) =>
      `You have reached the request limit. Try again in about ${seconds} seconds.`,
    rateLimitedNoWait: 'You have reached the request limit. Please wait a moment and try again.',
    timeout: 'The request timed out after 45 seconds. Check your connection and try again.',
    unavailable: 'The AI service is temporarily busy. Please wait a moment and try again.',
    serverError: (status) => `Server error (${status}). Please try again.`,
    unexpectedResponse:
      'The AI server returned an unexpected response. Refresh the page and try again.',
    emptyReply: 'The reply was empty. Try a shorter or clearer question.',
    network: 'A network error occurred. Check your internet connection and try again.',
    unknown: 'Something went wrong. Please try again.',
    aborted: 'The request was cancelled.',
  },
  ru: {
    emptyQuestion: 'Текст вопроса пуст. Пожалуйста, напишите свой вопрос.',
    invalidRequest: 'Неверный формат запроса. Сократите вопрос и попробуйте снова.',
    notFound: 'Сервис AI не найден. Обновите страницу и попробуйте снова.',
    unsupported: 'Сервис AI отклонил запрос. Обновите страницу и попробуйте снова.',
    rateLimited: (seconds) =>
      `Лимит запросов исчерпан. Попробуйте снова примерно через ${seconds} секунд.`,
    rateLimitedNoWait: 'Лимит запросов исчерпан. Подождите немного и попробуйте снова.',
    timeout: 'Запрос не получил ответа за 45 секунд. Проверьте подключение и попробуйте снова.',
    unavailable: 'Сервис AI временно занят. Подождите немного и попробуйте снова.',
    serverError: (status) => `Ошибка сервера (${status}). Попробуйте снова.`,
    unexpectedResponse: 'Сервер AI вернул неожиданный ответ. Обновите страницу и попробуйте снова.',
    emptyReply: 'Пришёл пустой ответ. Попробуйте более короткий или точный вопрос.',
    network: 'Произошла сетевая ошибка. Проверьте подключение к интернету и попробуйте снова.',
    unknown: 'Произошла неизвестная ошибка. Попробуйте снова.',
    aborted: 'Запрос отменён.',
  },
  de: {
    emptyQuestion: 'Deine Frage ist leer. Bitte schreibe etwas.',
    invalidRequest: 'Die Anfrage war ungültig. Formuliere die Frage kürzer und versuche es erneut.',
    notFound: 'Der KI-Dienst wurde nicht gefunden. Lade die Seite neu und versuche es erneut.',
    unsupported: 'Der KI-Dienst hat die Anfrage abgelehnt. Lade die Seite neu und versuche es erneut.',
    rateLimited: (seconds) =>
      `Das Anfragelimit ist erreicht. Versuche es in etwa ${seconds} Sekunden erneut.`,
    rateLimitedNoWait: 'Das Anfragelimit ist erreicht. Warte einen Moment und versuche es erneut.',
    timeout: 'Die Anfrage hat nach 45 Sekunden nicht geantwortet. Prüfe die Verbindung und versuche es erneut.',
    unavailable: 'Der KI-Dienst ist vorübergehend ausgelastet. Warte einen Moment und versuche es erneut.',
    serverError: (status) => `Serverfehler (${status}). Bitte versuche es erneut.`,
    unexpectedResponse:
      'Der KI-Server hat eine unerwartete Antwort zurückgegeben. Lade die Seite neu und versuche es erneut.',
    emptyReply: 'Die Antwort war leer. Versuche eine kürzere oder klarere Frage.',
    network: 'Ein Netzwerkfehler ist aufgetreten. Prüfe deine Internetverbindung und versuche es erneut.',
    unknown: 'Ein unbekannter Fehler ist aufgetreten. Bitte versuche es erneut.',
    aborted: 'Die Anfrage wurde abgebrochen.',
  },
}

function messagesFor(language) {
  return ERROR_MESSAGES[language] || ERROR_MESSAGES.uz
}

function buildRequestMessages(conversation) {
  let remaining = MAX_TOTAL_LENGTH
  const messages = []

  for (const message of conversation.slice(-MAX_MESSAGES).reverse()) {
    const role = message?.role === 'assistant' ? 'assistant' : 'user'
    const raw = typeof message?.text === 'string' ? message.text.trim() : ''
    const text = raw.slice(0, Math.min(MAX_MESSAGE_LENGTH, remaining))

    if (!text) continue

    remaining = Math.max(remaining - text.length, 0)
    messages.push({ role, text })
  }

  return messages.reverse()
}

function createApiError(message, status = 0, cause) {
  const error = new Error(message, cause ? { cause } : undefined)
  error.name = 'ChatApiError'
  error.status = status
  return error
}

async function readResponsePayload(response) {
  const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase()
  const text = await response.text().catch(() => '')

  if (!text) return { data: null, isJson: contentType.includes('json') }

  if (contentType && !contentType.includes('json')) {
    return { data: null, isJson: false }
  }

  try {
    return { data: JSON.parse(text), isJson: true }
  } catch {
    return { data: null, isJson: false }
  }
}

function readRetryAfter(response, data) {
  const fromBody = Number(data?.retryAfter)
  if (Number.isFinite(fromBody) && fromBody > 0) return Math.ceil(fromBody)

  try {
    const header = Number(response.headers?.get?.('retry-after'))
    return Number.isFinite(header) && header > 0 ? Math.ceil(header) : 0
  } catch {
    return 0
  }
}

async function readApiError(response, errors) {
  const { data } = await readResponsePayload(response)
  const retryAfter = readRetryAfter(response, data)
  const { status } = response

  if (status === 429) {
    return retryAfter > 0 ? errors.rateLimited(retryAfter) : errors.rateLimitedNoWait
  }

  if (status === 400) return errors.invalidRequest
  if (status === 404) return errors.notFound
  if (status === 405 || status === 415) return errors.unsupported
  if (status === 504) return errors.timeout
  if (status >= 500) return errors.unavailable

  return errors.serverError(status)
}

function extractReply(data) {
  if (typeof data?.reply === 'string') return data.reply.trim()
  if (typeof data?.text === 'string') return data.text.trim()
  return ''
}

export async function generateGeminiReply(conversation, externalSignal, language = 'uz') {
  const messages = buildRequestMessages(conversation)
  const errors = messagesFor(language)

  if (!messages.length) {
    throw createApiError(errors.emptyQuestion)
  }

  const controller = new AbortController()
  let timedOut = false

  const handleExternalAbort = () => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort()
    else externalSignal.addEventListener('abort', handleExternalAbort, { once: true })
  }

  const timeoutId = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(CHAT_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ messages, language }),
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    })

    if (!response.ok) {
      throw createApiError(await readApiError(response, errors), response.status)
    }

    const { data, isJson } = await readResponsePayload(response)

    if (!isJson || !data) {
      throw createApiError(errors.unexpectedResponse, response.status)
    }

    const answer = extractReply(data)

    if (!answer) {
      throw createApiError(errors.emptyReply, response.status)
    }

    return answer
  } catch (error) {
    if (error?.name === 'AbortError') {
      if (externalSignal?.aborted && !timedOut) {
        const abortedError = new Error(errors.aborted, { cause: error })
        abortedError.name = 'AbortError'
        throw abortedError
      }

      const timeoutError = new Error(errors.timeout, { cause: error })
      timeoutError.name = 'TimeoutError'
      throw timeoutError
    }

    if (error instanceof TypeError) {
      const networkError = new Error(errors.network, { cause: error })
      networkError.name = 'NetworkError'
      throw networkError
    }

    if (error instanceof Error) throw error

    throw createApiError(errors.unknown, 0, error)
  } finally {
    window.clearTimeout(timeoutId)
    externalSignal?.removeEventListener('abort', handleExternalAbort)
  }
}
