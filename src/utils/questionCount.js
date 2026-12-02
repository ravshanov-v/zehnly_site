const QUESTION_CAP = 999

function toCount(value) {
  return Math.max(0, Math.round(Number(value) || 0))
}

export function formatQuestionCount(count) {
  const value = toCount(count)
  return value > QUESTION_CAP ? `${QUESTION_CAP}+` : value.toLocaleString('ru-RU')
}

export function formatQuestionTotal(count) {
  const value = toCount(count)
  if (value <= QUESTION_CAP) return value.toLocaleString('ru-RU')

  const thousands = Math.floor(value / 1000) * 1000
  return `${thousands.toLocaleString('ru-RU')}+`
}
