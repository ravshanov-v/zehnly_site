import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LOCALES_DIR = resolve(ROOT, 'src/locales')
const META_FILE = resolve(ROOT, 'src/Pages/Zakovat/Categories/meta.js')
const LANGUAGES = ['uz', 'en', 'ru', 'de']
const EXPECTED_SUBJECT_COUNT = 20

function flatten(value, prefix = '') {
  return Object.entries(value).flatMap(([key, entry]) => {
    const path = prefix ? `${prefix}.${key}` : key

    return entry && typeof entry === 'object' ? flatten(entry, path) : [[path, entry]]
  })
}

function placeholders(value) {
  return [...String(value).matchAll(/\{(\w+)\}/g)]
    .map((match) => match[1])
    .sort()
}

async function loadLocale(language) {
  const file = resolve(LOCALES_DIR, `${language}.js`)
  const module = await import(pathToFileURL(file).href)

  return new Map(flatten(module.default))
}

function readSubjectIds() {
  const source = readFileSync(META_FILE, 'utf8')

  return [...source.matchAll(/\{\s*id:\s*'([^']+)',[ \t]*title:/g)].map((match) => match[1])
}

const locales = Object.fromEntries(
  await Promise.all(
    LANGUAGES.map(async (language) => [language, await loadLocale(language)])
  )
)

const base = locales.uz
const subjectIds = readSubjectIds()
let failures = 0

function fail(message) {
  failures += 1
  console.error(`FAIL ${message}`)
}

for (const language of LANGUAGES) {
  const dictionary = locales[language]
  const missing = [...base.keys()].filter((key) => !dictionary.has(key))
  const extra = [...dictionary.keys()].filter((key) => !base.has(key))
  const placeholderMismatch = [...base.keys()].filter((key) => {
    if (!dictionary.has(key)) return false

    return placeholders(base.get(key)).join(',') !== placeholders(dictionary.get(key)).join(',')
  })

  if (missing.length) {
    fail(`${language}: missing keys (${missing.length}): ${missing.join(', ')}`)
  }

  if (extra.length) {
    fail(`${language}: extra keys (${extra.length}): ${extra.join(', ')}`)
  }

  if (placeholderMismatch.length) {
    fail(`${language}: placeholder mismatch (${placeholderMismatch.length}): ${placeholderMismatch.join(', ')}`)
  }

  console.log(`${language}: ${dictionary.size} keys`)
}

if (subjectIds.length !== EXPECTED_SUBJECT_COUNT) {
  fail(`meta.js: expected ${EXPECTED_SUBJECT_COUNT} subjects, found ${subjectIds.length}`)
}

for (const subjectId of subjectIds) {
  for (const language of LANGUAGES) {
    if (!locales[language].has(`subjects.${subjectId}`)) {
      fail(`${language}: missing subject key subjects.${subjectId}`)
    }
  }
}

const expectedKeys = new Set(subjectIds.map((subjectId) => `subjects.${subjectId}`))
const extraSubjects = [...base.keys()].filter(
  (key) => key.startsWith('subjects.') && !expectedKeys.has(key)
)

if (extraSubjects.length) {
  fail(`uz: unknown subject keys: ${extraSubjects.join(', ')}`)
}

if (failures > 0) {
  console.error(`\nLocale check failed with ${failures} issue(s).`)
  process.exit(1)
}

console.log(
  `\nLocale check passed: ${LANGUAGES.length} languages, ${base.size} keys, ${subjectIds.length} subjects.`
)
