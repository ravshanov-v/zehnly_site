import { useEffect, useRef, useState } from 'react'
import {
  allCategoryMeta,
  categoryGroups,
  getCategoryMeta,
  loadCategory,
  prefetchCategory,
  totalQuestions,
} from './Categories/index.js'
import {
  addHistoryRecord,
  computeStats,
  createHistoryRecord,
  getHistory,
  updateHistoryRecord,
} from '../../utils/quizHistory.js'
import {
  advanceCategoryProgress,
  getCategoryBatch,
  resetCategoryProgress,
} from '../../utils/quizProgress.js'
import { recordQuizResult } from '../../utils/profileStore.js'
import { getCategoryTitle } from '../../utils/categoryTitles.js'
import { formatQuestionCount, formatQuestionTotal } from '../../utils/questionCount.js'
import { useLanguage } from '../../context/useLanguage.js'
import { useQuizProgress } from '../../hooks/useQuizProgress.js'
import { ArrowRight, ArrowUpRight } from '../../Components/Marks.jsx'
import Reveal from '../../Components/Reveal.jsx'
import TiltBoard from '../../Components/TiltBoard.jsx'

const ARENA_SECONDS = 30
const TIMER_RADIUS = 19
const TIMER_CIRCUMFERENCE = 2 * Math.PI * TIMER_RADIUS

const EMPTY_STATS = {
  totalAnswered: 0,
  correctCount: 0,
  wrongCount: 0,
  totalEarnedXP: 0,
}

const formattedTotal = formatQuestionTotal(totalQuestions)

function notifySessionResult(title, body) {
  try {
    if (localStorage.getItem('kredorium_notifications') !== 'true') return
    if (!('Notification' in window) || Notification.permission !== 'granted') return

    new Notification(title, { body })
  } catch {
    // Bildirishnoma yuborilmasa ham sessiya saqlanadi
  }
}

function subjectMark(title) {
  const mark = title
    .split(/\s+/)
    .map((word) => word.replace(/[^A-Za-zʻ‘’']/g, ''))
    .filter(Boolean)
    .map((word) => word[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return mark || title.slice(0, 2).toUpperCase()
}

function shuffle(items) {
  const next = [...items]

  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[next[i], next[j]] = [next[j], next[i]]
  }

  return next
}

function buildSessionQueue(categories) {
  const queue = categories.flatMap((category) => {
    const meta = getCategoryMeta(category.id)
    const questions = Array.isArray(category.questions) ? category.questions : []

    return questions.map((question) => ({
      ...question,
      categoryId: category.id,
      categoryTitle: meta?.title ?? category.title,
      categoryGroup: meta?.category ?? category.category,
    }))
  })

  return shuffle(queue)
}

function pickMixedCategoryIds() {
  const school = allCategoryMeta.filter((category) => category.category === 'Maktab fanlari')
  const rest = allCategoryMeta.filter((category) => category.category !== 'Maktab fanlari')
  const picks = [...shuffle(school).slice(0, 1), ...shuffle(rest).slice(0, 2)]

  if (picks.length > 0) return picks.map((category) => category.id)

  const fallback = allCategoryMeta[0]?.id
  return fallback ? [fallback] : []
}

export default function Zakovat() {
  const { t } = useLanguage()
  const [gameState, setGameState] = useState('lobby')
  const [timeLeft, setTimeLeft] = useState(ARENA_SECONDS)
  const [selectedOption, setSelectedOption] = useState(null)
  const [isAnswered, setIsAnswered] = useState(false)
  const [sessionQuestions, setSessionQuestions] = useState([])
  const [questionIndex, setQuestionIndex] = useState(0)
  const [sessionStartCursor, setSessionStartCursor] = useState(0)
  const [sessionTotal, setSessionTotal] = useState(0)
  const [activeCategoryId, setActiveCategoryId] = useState(null)
  const [stats, setStats] = useState(EMPTY_STATS)
  const [loadingCategoryId, setLoadingCategoryId] = useState(null)
  const [loadError, setLoadError] = useState('')
  const resolvedQuestionRef = useRef(false)
  const sessionRecordIdRef = useRef(null)
  const arenaLoadingRef = useRef(false)
  const flushSessionRef = useRef(() => {})

  const historyStats = computeStats(getHistory())
  const progressState = useQuizProgress()
  const isLoading = loadingCategoryId !== null

  const persistSessionResult = (snapshot, { notify = false } = {}) => {
    if (!snapshot || snapshot.totalAnswered <= 0) return

    const meta = activeCategoryId ? getCategoryMeta(activeCategoryId) : null
    const record = createHistoryRecord({
      categoryId: activeCategoryId,
      categoryTitle: meta?.title || t('arena.mixed'),
      categoryGroup: meta?.category || 'Arena',
      totalAnswered: snapshot.totalAnswered,
      correctCount: snapshot.correctCount,
      xp: snapshot.totalEarnedXP,
    })

    if (sessionRecordIdRef.current) {
      updateHistoryRecord(sessionRecordIdRef.current, {
        date: record.date,
        totalAnswered: record.totalAnswered,
        correctCount: record.correctCount,
        wrongCount: record.wrongCount,
        xp: record.xp,
        accuracy: record.accuracy,
      })
    } else {
      sessionRecordIdRef.current = record.id
      addHistoryRecord(record)
      recordQuizResult({
        xp: record.xp,
        correctAnswers: record.correctCount,
        totalAnswered: record.totalAnswered,
        testsCompleted: 1,
      }).catch(() => {})
    }

    if (notify) {
      notifySessionResult(
        t('arena.notificationTitle'),
        t('arena.notificationBody', {
          correct: snapshot.correctCount,
          total: snapshot.totalAnswered,
          xp: snapshot.totalEarnedXP,
        })
      )
    }
  }

  const groupTitles = {
    'maktab-fanlari': t('arena.groupSchool'),
    'it-yonalishlari': t('arena.groupIt'),
    tillar: t('arena.groupLanguages'),
  }

  const groupDescriptions = {
    'maktab-fanlari': t('arena.groupSchoolDesc'),
    'it-yonalishlari': t('arena.groupItDesc'),
    tillar: t('arena.groupLanguagesDesc'),
  }

  const getGroupLabel = (category) => {
    if (category === 'Maktab fanlari') return t('arena.groupSchool')
    if (category === "IT yo'nalishlari") return t('arena.groupIt')
    if (category === 'Tillar') return t('arena.groupLanguages')
    return category
  }

  const currentQuestion = sessionQuestions[questionIndex] || null
  const correctOptionId = currentQuestion?.correct ?? null

  const isTimerRunning =
    gameState === 'arena' && !isAnswered && timeLeft > 0 && currentQuestion !== null

  useEffect(() => {
    if (!isTimerRunning) return undefined

    const timer = setInterval(() => {
      setTimeLeft((prev) => Math.max(prev - 1, 0))
    }, 1000)

    return () => clearInterval(timer)
  }, [isTimerRunning, questionIndex, sessionQuestions])

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [gameState, questionIndex])

  const isDone = isAnswered || (gameState === 'arena' && timeLeft <= 0)

  useEffect(() => {
    if (gameState !== 'arena' || isAnswered || timeLeft > 0 || !currentQuestion) return
    if (resolvedQuestionRef.current) return

    resolvedQuestionRef.current = true
    if (activeCategoryId) advanceCategoryProgress(activeCategoryId)
    setStats((prev) => ({
      ...prev,
      totalAnswered: prev.totalAnswered + 1,
      wrongCount: prev.wrongCount + 1,
    }))
  }, [gameState, isAnswered, timeLeft, currentQuestion, activeCategoryId])

  useEffect(() => {
    flushSessionRef.current = () => {
      if (gameState === 'arena') persistSessionResult(stats)
    }
  })

  useEffect(
    () => () => {
      flushSessionRef.current()
    },
    []
  )

  const startArena = async (categoryId = null, { reset = false, shuffle: shouldShuffle = false } = {}) => {
    if (arenaLoadingRef.current || isLoading) return

    arenaLoadingRef.current = true
    setLoadingCategoryId(categoryId ?? 'mixed')
    setLoadError('')

    try {
      if (categoryId) {
        const category = await loadCategory(categoryId)
        const questions = Array.isArray(category.questions) ? category.questions : []

        if (!questions.length) throw new Error('Savollar topilmadi')

        const ids = questions.map((question) => question.id)

        if (reset) resetCategoryProgress(categoryId, ids, { shuffle: shouldShuffle })

        const { batch, start, total, completed } = getCategoryBatch(categoryId, questions)

        setActiveCategoryId(categoryId)
        setSessionStartCursor(start)
        setSessionTotal(total)
        setQuestionIndex(0)
        setTimeLeft(ARENA_SECONDS)
        setSelectedOption(null)
        setIsAnswered(false)
        setStats(EMPTY_STATS)
        resolvedQuestionRef.current = false
        sessionRecordIdRef.current = null

        if (completed) {
          setSessionQuestions([])
          setGameState('cycle-complete')
          return
        }

        setSessionQuestions(batch)
        setGameState('arena')
        return
      }

      const ids = pickMixedCategoryIds()
      if (!ids.length) throw new Error('Savollar topilmadi')

      const categories = await Promise.all(ids.map((id) => loadCategory(id)))
      const queue = buildSessionQueue(categories)

      if (!queue.length) throw new Error('Savollar topilmadi')

      setActiveCategoryId(null)
      setSessionStartCursor(0)
      setSessionTotal(queue.length)
      setSessionQuestions(queue)
      setQuestionIndex(0)
      setTimeLeft(ARENA_SECONDS)
      setSelectedOption(null)
      setIsAnswered(false)
      setStats(EMPTY_STATS)
      resolvedQuestionRef.current = false
      sessionRecordIdRef.current = null
      setGameState('arena')
    } catch {
      setLoadError(t('arena.loadError'))
    } finally {
      arenaLoadingRef.current = false
      setLoadingCategoryId(null)
    }
  }

  const startNextQuestion = () => {
    const nextIndex = questionIndex + 1

    if (activeCategoryId) {
      if (nextIndex >= sessionQuestions.length) {
        finishSession()
        return
      }

      setQuestionIndex(nextIndex)
    } else if (nextIndex >= sessionQuestions.length) {
      setSessionQuestions((prev) => shuffle(prev))
      setQuestionIndex(0)
    } else {
      setQuestionIndex(nextIndex)
    }

    setTimeLeft(ARENA_SECONDS)
    setSelectedOption(null)
    setIsAnswered(false)
    resolvedQuestionRef.current = false
  }

  const finishSession = () => {
    persistSessionResult(stats, { notify: true })
    setGameState('summary')
  }

  const resumeSession = () => {
    if (activeCategoryId) {
      startArena(activeCategoryId)
      return
    }

    startArena()
  }

  const handleSelectOption = (id) => {
    if (isDone || resolvedQuestionRef.current) return

    const isAnswerCorrect = id === correctOptionId
    resolvedQuestionRef.current = true
    if (activeCategoryId) advanceCategoryProgress(activeCategoryId)

    setSelectedOption(id)
    setIsAnswered(true)
    setStats((prev) => ({
      totalAnswered: prev.totalAnswered + 1,
      correctCount: prev.correctCount + (isAnswerCorrect ? 1 : 0),
      wrongCount: prev.wrongCount + (isAnswerCorrect ? 0 : 1),
      totalEarnedXP: prev.totalEarnedXP + (isAnswerCorrect ? currentQuestion?.xp || 0 : 0),
    }))
  }

  const handleBackToLobby = () => {
    if (gameState === 'arena') persistSessionResult(stats)
    setGameState('lobby')
    setSessionQuestions([])
    setQuestionIndex(0)
    setSessionStartCursor(0)
    setSessionTotal(0)
    setSelectedOption(null)
    setIsAnswered(false)
    setTimeLeft(ARENA_SECONDS)
    setStats(EMPTY_STATS)
    resolvedQuestionRef.current = false
    sessionRecordIdRef.current = null
  }

  const isCorrect = isDone && selectedOption === correctOptionId
  const isTimeout = isDone && selectedOption === null
  const activeMeta = activeCategoryId ? getCategoryMeta(activeCategoryId) : null
  const activeProgress = activeCategoryId ? progressState[activeCategoryId] : null
  const activeCursor = activeProgress?.cursor ?? 0
  const activeCount = activeCategoryId
    ? getCategoryMeta(activeCategoryId)?.questionCount ?? sessionTotal
    : sessionQuestions.length
  const activePercent =
    activeCategoryId && activeCount > 0
      ? Math.min(100, Math.round((activeCursor / activeCount) * 100))
      : 0
  const remainingQuestions = activeCategoryId ? Math.max(activeCount - activeCursor, 0) : 0
  const correctOption = Array.isArray(currentQuestion?.options)
    ? currentQuestion.options.find((option) => option.id === correctOptionId)
    : undefined
  const accuracyPercentage =
    stats.totalAnswered > 0 ? Math.round((stats.correctCount / stats.totalAnswered) * 100) : 0
  const questionProgress = sessionQuestions.length
    ? ((questionIndex + 1) / sessionQuestions.length) * 100
    : 0

  return (
    <div className="relative z-10 mx-auto flex w-full max-w-5xl select-none flex-col gap-10 pb-20 pt-6 sm:pt-10">
      {gameState === 'lobby' && (
        <div className="kredorium-fade-in flex flex-col gap-14">
          <Reveal as="header">
            <span className="inline-flex items-center gap-2 rounded-full border border-hairline bg-raised px-3 py-1.5 font-mono text-[9px] uppercase tracking-[0.18em] text-muted">
              <span className="relative flex h-1.5 w-1.5">
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-ember" />
              </span>
              {t('arena.badge')}
            </span>

            <h1 className="mt-6 font-display text-[clamp(2.8rem,6.6vw,5.4rem)] font-semibold leading-[0.98] tracking-[-0.05em] text-ink">
              {t('arena.title')} <span className="text-ember">{t('arena.titleAccent')}</span>
            </h1>

            <div className="mt-5 grid gap-6 sm:grid-cols-[1fr_auto] sm:items-end">
              <p className="max-w-xl text-pretty text-sm leading-7 text-muted sm:text-base">
                {t('arena.heroDesc')}
              </p>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="flex items-baseline gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                  <strong className="font-display text-base font-semibold text-ink">
                    {allCategoryMeta.length}
                  </strong>{' '}
                  {t('arena.subjectLabel')}
                </span>
                <span className="h-3 w-px bg-hairline" />
                <span className="flex items-baseline gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                  <strong className="font-display text-base font-semibold text-ink">
                    {formattedTotal}
                  </strong>{' '}
                  {t('arena.questionLabel')}
                </span>
                <span className="h-3 w-px bg-hairline" />
                <span className="flex items-baseline gap-1.5 font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                  <strong className="font-display text-base font-semibold text-ink">30</strong>{' '}
                  {t('arena.secondsLabel')}
                </span>
              </div>
            </div>
          </Reveal>

          <Reveal delay={80}>
            <TiltBoard
              as="section"
              strength={2.5}
              className="relative overflow-hidden rounded-3xl border border-hairline bg-raised p-6 text-ink sm:p-10"
            >

              <div className="relative grid gap-10 lg:grid-cols-[1fr_auto] lg:items-center">
                <div>
                  <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
                    {t('arena.mixedBadge')}
                  </span>
                  <h2 className="mt-4 max-w-xl font-display text-[clamp(2rem,4.2vw,3.2rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
                    {t('arena.heroTitle')}
                    <br />
                    <span className="text-ember">{t('arena.heroTitleAccent')}</span>
                  </h2>
                  <p className="mt-5 max-w-md text-sm leading-7 text-muted">
                    {t('arena.heroDesc2')}
                  </p>

                  <div className="mt-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                    <button
                      type="button"
                      onClick={() => startArena()}
                      disabled={isLoading}
                      className="group inline-flex h-12 items-center gap-3 rounded-xl bg-ember pl-5 pr-2 text-sm font-semibold text-ember-ink transition-all hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
                    >
                      {loadingCategoryId === 'mixed' ? t('arena.loading') : t('arena.enter')}
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ember-ink/15 transition-transform duration-200 group-hover:translate-x-0.5">
                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-3.5 w-3.5">
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </span>
                    </button>
                    <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                      {t('arena.timerHint')}
                    </span>
                  </div>
                  {loadError && (
                    <p role="alert" className="mt-4 text-xs font-medium text-negative">
                      {loadError}
                    </p>
                  )}
                </div>

                <div className="relative mx-auto flex flex-col items-center gap-5">
                  <div className="relative flex h-40 w-40 items-center justify-center rounded-full border border-hairline sm:h-48 sm:w-48">
                    <div className="absolute inset-3 rounded-full border border-dashed border-hairline" />
                    <div className="absolute inset-9 rounded-full border border-hairline" />
                    <span className="absolute left-1/2 top-3 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-ember" />
                    <div className="text-center">
                      <span className="block font-display text-6xl font-semibold leading-none text-ink">30</span>
                      <span className="mt-2 block font-mono text-[8px] uppercase tracking-[0.2em] text-muted">
                        {t('arena.secondsPerQuestion')}
                      </span>
                    </div>
                  </div>
                  <div className="rounded-lg border border-hairline bg-paper px-4 py-2 font-mono text-[8px] uppercase tracking-[0.16em] text-muted">
                    {t('arena.questionBase', { count: formattedTotal })}
                  </div>
                </div>
              </div>
            </TiltBoard>
          </Reveal>

          <section className="flex flex-col gap-5">
            <Reveal className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="kicker">{t('arena.directions')}</span>
                <h2 className="mt-4 font-display text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
                  {t('arena.chooseSubject')}{' '}
                  <span className="text-ember">{t('arena.chooseSubjectAccent')}</span>
                </h2>
              </div>
              <p className="max-w-xs text-sm leading-6 text-muted sm:text-right">
                {t('arena.chooseSubjectDesc')}
              </p>
            </Reveal>

            {categoryGroups.map((group, groupIndex) => (
              <Reveal key={group.id} delay={groupIndex * 60}>
                <section className="rounded-2xl border border-hairline bg-raised p-5 sm:p-6">
                  <div className="flex flex-wrap items-baseline gap-3">
                    <h3 className="font-display text-xl font-semibold tracking-tight text-ink">
                      {groupTitles[group.id] || group.title}
                    </h3>
                    <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.14em] text-muted">
                      {t('arena.subjectGroupCount', { count: group.items.length })}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-muted">
                    {groupDescriptions[group.id] || group.description}
                  </p>

                  <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                    {group.items.map((subject) => {
                      const subjectProgress = progressState[subject.id]
                      const subjectCursor = Math.min(
                        subjectProgress?.cursor || 0,
                        subject.questionCount || 0
                      )
                      const subjectCompleted =
                        subject.questionCount > 0 && subjectCursor >= subject.questionCount
                      const subjectTitle = getCategoryTitle(subject.id, subject.title, t)

                      return (
                      <button
                        key={subject.id}
                        type="button"
                        onClick={() => startArena(subject.id)}
                        onMouseEnter={() => prefetchCategory(subject.id)}
                        onFocus={() => prefetchCategory(subject.id)}
                        disabled={isLoading}
                        className="group relative flex min-h-[7.5rem] flex-col justify-between overflow-hidden rounded-xl border border-hairline bg-paper p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-ember/50 active:scale-[0.99] disabled:cursor-wait disabled:opacity-60"
                      >
                        <div className="flex w-full items-start justify-between gap-2">
                          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-ember/10 font-display text-sm font-semibold text-ember">
                            {subjectMark(subjectTitle)}
                          </span>
                          <ArrowUpRight className="h-3.5 w-3.5 text-muted transition-all duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-ember" />
                        </div>
                        <div>
                          <h4 className="text-[13px] font-semibold leading-tight text-ink">
                            {subjectTitle}
                          </h4>
                          <span className="mt-1 block font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                            {loadingCategoryId === subject.id
                              ? t('arena.loading')
                              : subjectCompleted
                                ? t('arena.completedCount', {
                                    count: formatQuestionCount(subject.questionCount),
                                  })
                                : subjectCursor > 0
                                  ? t('arena.progressPercent', {
                                      percent: Math.min(
                                        100,
                                        Math.round(
                                          (subjectCursor / subject.questionCount) * 100
                                        )
                                      ),
                                    })
                                  : t('arena.questionCount', {
                                      count: formatQuestionCount(subject.questionCount),
                                    })}
                          </span>
                          {subject.questionCount > 0 && subjectCursor > 0 && (
                            <span className="mt-2 block h-1 w-full overflow-hidden rounded-full bg-ink/[0.06]">
                              <span
                                className="block h-full rounded-full bg-ember transition-all duration-300"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    (subjectCursor / subject.questionCount) * 100
                                  )}%`,
                                }}
                              />
                            </span>
                          )}
                        </div>
                      </button>
                      )
                    })}
                  </div>
                </section>
              </Reveal>
            ))}
          </section>

          <section className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-hairline bg-raised p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  {t('arena.personalRecord')}
                </span>
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ember/10 text-ember">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3.5 w-3.5">
                    <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4ZM5 5H3v2a3 3 0 0 0 3 3M19 5h2v2a3 3 0 0 1-3 3" />
                  </svg>
                </span>
              </div>
              {historyStats.totalTests > 0 ? (
                <>
                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="font-display text-3xl font-semibold leading-none text-ember">
                      {historyStats.bestAccuracy}%
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                      {t('arena.accuracy')}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted">
                    {t('arena.bestSessions', {
                      count: historyStats.totalTests,
                      xp: historyStats.bestXp,
                    })}
                  </p>
                </>
              ) : (
                <>
                  <div className="mt-4 flex items-baseline justify-between">
                    <span className="font-display text-3xl font-semibold leading-none text-ink/25">
                      —
                    </span>
                    <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                      {t('arena.result')}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted">
                    {t('arena.noRecord')}
                  </p>
                </>
              )}
            </div>

            <div className="rounded-2xl border border-hairline bg-raised p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  {t('arena.questionsBase')}
                </span>
                <span className="h-1.5 w-1.5 rounded-full bg-ember/70" />
              </div>
              <div className="mt-4 flex items-baseline justify-between">
                <span className="font-display text-3xl font-semibold leading-none text-ink">
                  {formattedTotal}
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                  {t('arena.questionLabel')}
                </span>
              </div>
              <p className="mt-2 text-xs leading-5 text-muted">
                {t('arena.questionsBaseDesc', {
                  subjects: allCategoryMeta.length,
                  groups: categoryGroups.length,
                })}
              </p>
            </div>

            <div className="rounded-2xl border border-hairline bg-raised p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  {t('arena.yourResult')}
                </span>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    historyStats.totalTests > 0 ? 'bg-positive' : 'bg-muted'
                  }`}
                />
              </div>
              <div className="mt-4 flex items-baseline justify-between">
                <span className="font-display text-3xl font-semibold leading-none text-ink">
                  {historyStats.totalTests}
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                  {t('arena.session')}
                </span>
              </div>
              <p className="mt-2 text-xs leading-5 text-muted">
                {historyStats.totalTests > 0
                  ? t('arena.totalXp', { xp: historyStats.xp.toLocaleString('ru-RU') })
                  : t('arena.startFirst')}
              </p>
            </div>
          </section>
        </div>
      )}

      {gameState === 'arena' && currentQuestion && (
        <div className="kredorium-fade-in flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-hairline bg-raised px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-ember/25 bg-ember/[0.06] px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.1em] text-ember">
                {getGroupLabel(currentQuestion.categoryGroup)} ·{' '}
                {getCategoryTitle(currentQuestion.categoryId, currentQuestion.categoryTitle, t)}
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                {activeCategoryId ? (
                  <>
                    {t('arena.questionOf')}{' '}
                    <strong className="mx-0.5 text-xs text-ink">
                      {Math.min(sessionStartCursor + questionIndex + 1, sessionTotal).toLocaleString(
                        'ru-RU'
                      )}
                    </strong>{' '}
                    · {activePercent}%
                    <span className="ml-2 text-muted/70">
                      ({questionIndex + 1}/{sessionQuestions.length} {t('arena.setOf')})
                    </span>
                  </>
                ) : (
                  <>
                    {t('arena.questionOf')}{' '}
                    <strong className="mx-0.5 text-xs text-ink">{questionIndex + 1}</strong>
                    <span className="ml-2 text-muted/70">
                      ({questionIndex + 1}/{sessionQuestions.length} {t('arena.setOf')})
                    </span>
                  </>
                )}
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted">
                +{currentQuestion.xp} XP
              </span>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative h-11 w-11">
                <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90" aria-hidden="true">
                  <circle
                    cx="22"
                    cy="22"
                    r={TIMER_RADIUS}
                    fill="none"
                    strokeWidth="2"
                    className="stroke-hairline"
                  />
                  <circle
                    cx="22"
                    cy="22"
                    r={TIMER_RADIUS}
                    fill="none"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={TIMER_CIRCUMFERENCE}
                    strokeDashoffset={
                      TIMER_CIRCUMFERENCE * (1 - Math.max(timeLeft, 0) / ARENA_SECONDS)
                    }
                    className={timeLeft <= 10 ? 'text-negative' : 'text-ember'}
                    stroke="currentColor"
                    style={{ transition: 'stroke-dashoffset 1s linear, color 0.3s' }}
                  />
                </svg>
                <span
                  className={`absolute inset-0 flex items-center justify-center font-mono text-xs font-semibold tabular-nums ${
                    timeLeft <= 10 ? 'animate-pulse text-negative' : 'text-ink'
                  }`}
                >
                  {timeLeft}
                </span>
              </div>

              <button
                type="button"
                onClick={finishSession}
                className="rounded-lg border border-hairline px-3.5 py-2 font-mono text-[9px] uppercase tracking-[0.12em] text-muted transition-colors hover:border-negative/50 hover:text-negative"
              >
                {t('arena.finish')}
              </button>
            </div>
          </div>

          <div className="h-1 w-full overflow-hidden rounded-full bg-ink/[0.07]">
            <div
              className="h-full rounded-full bg-ember transition-[width] duration-300"
              style={{ width: `${questionProgress}%` }}
            />
          </div>

          <TiltBoard className="relative overflow-hidden rounded-2xl border border-hairline bg-raised px-6 py-12 text-center sm:px-12 sm:py-14">
            <span className="relative font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
              {t('arena.questionOf')}
            </span>
            <p className="relative mx-auto mt-4 max-w-3xl font-display text-[clamp(1.5rem,3.2vw,2.4rem)] font-semibold leading-[1.15] tracking-[-0.03em] text-ink">
              &ldquo;{currentQuestion.question}&rdquo;
            </p>
          </TiltBoard>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Array.isArray(currentQuestion.options) && currentQuestion.options.length > 0 ? (
              currentQuestion.options.map((option) => {
              const isSelected = selectedOption === option.id
              const isRight = option.id === correctOptionId

              let btnStyle =
                'border-hairline bg-raised text-ink-soft hover:-translate-y-0.5 hover:border-ember/60 hover:bg-ember/[0.04] hover:text-ink'
              let badgeStyle = 'border-hairline bg-paper text-muted'

              if (!isDone && isSelected) {
                btnStyle = 'border-ember/70 bg-ember/[0.07] text-ink'
                badgeStyle = 'border-ember bg-ember text-ember-ink'
              }

              if (isDone) {
                if (isRight) {
                  btnStyle =
                    'border-positive bg-positive/10 text-ink ring-1 ring-positive/30'
                  badgeStyle = 'border-positive bg-positive text-white'
                } else if (isSelected) {
                  btnStyle = 'border-negative/50 bg-negative/[0.05] text-ink'
                  badgeStyle = 'border-negative bg-negative text-white'
                } else {
                  btnStyle = 'border-hairline bg-raised text-muted opacity-45'
                  badgeStyle = 'border-hairline bg-paper text-muted'
                }
              }

              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={isDone}
                  onClick={() => handleSelectOption(option.id)}
                  className={`flex cursor-pointer items-start gap-3.5 rounded-xl border p-4 text-left transition-all duration-200 active:scale-[0.99] disabled:cursor-default disabled:active:scale-100 ${btnStyle}`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border font-mono text-[11px] font-semibold transition-colors ${badgeStyle}`}
                  >
                    {option.id}
                  </span>
                  <span className="pt-1.5 text-sm font-medium leading-6">{option.text}</span>
                  {isDone && isRight && !isSelected && (
                    <span className="ml-auto shrink-0 self-center rounded-full bg-positive/10 px-2 py-0.5 font-mono text-[8px] uppercase tracking-[0.12em] text-positive">
                      {t('arena.correct')}
                    </span>
                  )}
                </button>
              )
              })
            ) : (
              <div className="col-span-full rounded-xl border border-hairline bg-raised px-4 py-6 text-center">
                <p className="text-sm text-muted">{t('arena.noOptions')}</p>
                <button
                  type="button"
                  onClick={startNextQuestion}
                  className="mt-3 inline-flex h-9 items-center rounded-lg bg-ink px-4 text-xs font-semibold text-paper transition-colors hover:bg-ember hover:text-ember-ink"
                >
                  {t('arena.nextQuestion')}
                </button>
              </div>
            )}
          </div>

          {isDone && (
            <div className="kredorium-fade-in flex flex-col gap-4 rounded-2xl border border-hairline bg-raised p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span
                  className={`mt-1.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    isCorrect ? 'bg-positive/15 text-positive' : 'bg-negative/15 text-negative'
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-3 w-3">
                    {isCorrect ? <path d="m5 12.5 4.5 4.5L19 6.5" /> : <path d="M6 18 18 6M6 6l12 12" />}
                  </svg>
                </span>
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {isCorrect
                      ? t('arena.correctBanner', { xp: currentQuestion.xp })
                      : isTimeout
                        ? t('arena.timeoutBanner')
                        : t('arena.wrongBanner')}
                  </p>
                  {!isCorrect && correctOption && (
                    <p className="mt-1 text-xs leading-5 text-muted">
                      {t('arena.correctAnswer')}{' '}
                      <span className="font-medium text-positive">
                        {correctOption.id}) {correctOption.text}
                      </span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={startNextQuestion}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-ink px-4 text-xs font-semibold text-paper transition-colors hover:bg-ember hover:text-ember-ink"
                >
                  {t('arena.nextQuestion')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleBackToLobby}
                  className="inline-flex h-10 items-center rounded-lg border border-hairline px-4 text-xs font-medium text-muted transition-colors hover:border-hairline-strong hover:text-ink"
                >
                  {t('arena.lobby')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {gameState === 'arena' && !currentQuestion && (
        <div className="kredorium-fade-in rounded-2xl border border-hairline bg-raised px-6 py-12 text-center">
          <p className="font-display text-lg font-semibold text-ink">
            {t('arena.noQuestionTitle')}
          </p>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted">
            {t('arena.noQuestionDesc')}
          </p>
          <button
            type="button"
            onClick={handleBackToLobby}
            className="mt-5 inline-flex h-10 items-center rounded-lg bg-ink px-5 text-xs font-semibold text-paper transition-colors hover:bg-ember hover:text-ember-ink"
          >
            {t('arena.backToLobby')}
          </button>
        </div>
      )}

      {gameState === 'cycle-complete' && (
        <div className="kredorium-fade-in">
          <div className="relative overflow-hidden rounded-3xl border border-hairline bg-raised px-6 py-14 text-center text-ink sm:px-12 sm:py-16">

            <div className="relative mx-auto max-w-2xl">
              <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
                {t('arena.cycleBadge', {
                  title: getCategoryTitle(activeCategoryId, activeMeta?.title, t),
                  count: formatQuestionCount(activeCount),
                })}
              </span>
              <h2 className="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
                {t('arena.cycleTitle')}
              </h2>
              <p className="mx-auto mt-5 max-w-lg text-sm leading-7 text-muted">
                {t('arena.cycleDesc', { count: formatQuestionCount(activeCount) })}
              </p>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={() => startArena(activeCategoryId, { reset: true })}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ember px-6 text-xs font-semibold text-ember-ink transition-all hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.98] sm:w-auto"
                >
                  {t('arena.restart')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => startArena(activeCategoryId, { reset: true, shuffle: true })}
                  className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-hairline-strong px-6 text-xs font-semibold text-ink transition-colors hover:border-ember/50 hover:bg-ink/[0.04] sm:w-auto"
                >
                  {t('arena.shuffleContinue')}
                </button>
                <button
                  type="button"
                  onClick={handleBackToLobby}
                  className="inline-flex h-11 w-full items-center justify-center rounded-xl px-4 text-xs font-medium text-muted transition-colors hover:text-ink sm:w-auto"
                >
                  {t('arena.backToLobby')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {gameState === 'summary' && (
        <div className="kredorium-fade-in">
          <div className="relative overflow-hidden rounded-3xl border border-hairline bg-raised px-6 py-14 text-center text-ink sm:px-12 sm:py-16">

            <div className="relative mx-auto max-w-2xl">
              <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
                {t('arena.summaryBadge', {
                  title: getCategoryTitle(activeCategoryId, activeMeta?.title, t),
                })}
              </span>
              <h2 className="mt-4 font-display text-[clamp(2.2rem,5vw,3.6rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">
                {t('arena.summaryTitle')}
              </h2>

              <div className="mt-8 flex items-baseline justify-center gap-3">
                <span className="text-ember font-display text-[clamp(4rem,11vw,6.5rem)] font-semibold leading-none tracking-[-0.04em]">
                  {accuracyPercentage}%
                </span>
                <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-muted">
                  {t('arena.accuracy')}
                </span>
              </div>

              <p className="mt-4 font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                {t('arena.totalAnswered', { count: stats.totalAnswered })}
              </p>
              {activeCategoryId && activeCount > 0 && (
                <p className="mt-2 font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  {t('arena.progressLabel', { percent: activePercent })}
                </p>
              )}

              <div className="mx-auto mt-8 grid max-w-xl divide-y divide-hairline overflow-hidden rounded-2xl border border-hairline sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="p-5">
                  <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-muted">
                    {t('arena.correct')}
                  </span>
                  <p className="mt-2 font-display text-3xl font-semibold leading-none text-ink">
                    {stats.correctCount}
                  </p>
                </div>
                <div className="p-5">
                  <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-muted">
                    {t('arena.wrong')}
                  </span>
                  <p className="mt-2 font-display text-3xl font-semibold leading-none text-ink">
                    {stats.wrongCount}
                  </p>
                </div>
                <div className="p-5">
                  <span className="font-mono text-[8px] uppercase tracking-[0.16em] text-muted">
                    {t('arena.earnedXp')}
                  </span>
                  <p className="mt-2 font-display text-3xl font-semibold leading-none text-ember">
                    +{stats.totalEarnedXP}
                  </p>
                </div>
              </div>

              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={resumeSession}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ember px-6 text-xs font-semibold text-ember-ink transition-all hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.98] sm:w-auto"
                >
                  {activeCategoryId && remainingQuestions > 0
                    ? t('arena.next20')
                    : t('arena.continue')}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeCategoryId && !window.confirm(t('arena.restartConfirm'))) {
                      return
                    }

                    startArena(activeCategoryId, { reset: true })
                  }}
                  className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-hairline-strong px-6 text-xs font-semibold text-ink transition-colors hover:border-ember/50 hover:bg-ink/[0.04] sm:w-auto"
                >
                  {t('arena.restart')}
                </button>
                <button
                  type="button"
                  onClick={handleBackToLobby}
                  className="inline-flex h-11 w-full items-center justify-center rounded-xl px-4 text-xs font-medium text-muted transition-colors hover:text-ink sm:w-auto"
                >
                  {t('arena.backToLobby')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
