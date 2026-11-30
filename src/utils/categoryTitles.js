export function getCategoryTitle(categoryId, fallbackTitle, t) {
  if (categoryId && categoryId !== 'mixed') {
    const key = `subjects.${categoryId}`
    const localized = t(key)

    if (localized !== key) return localized
  }

  if (categoryId === 'mixed') return t('arena.mixed')

  return fallbackTitle || t('arena.mixed')
}
