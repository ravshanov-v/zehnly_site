import { createClient } from '@supabase/supabase-js'

const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

function warnInDev(message, error) {
  if (import.meta.env.DEV) console.warn(message, error ?? '')
}

function isValidSupabaseUrl(value) {
  if (!value) return false
  if (/your[-_]?project|example\.(com|org)|replace[-_]?me/i.test(value)) return false

  try {
    const url = new URL(value)
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1'

    return url.protocol === 'https:' || (isLocal && url.protocol === 'http:')
  } catch {
    return false
  }
}

function isValidSupabaseKey(value) {
  if (!value || value.length < 20) return false

  return !/your[-_]?(anon|key)|replace[-_]?me|placeholder|changeme|example/i.test(value)
}

function createSupabaseClient() {
  if (!supabaseUrl || !supabaseAnonKey) {
    warnInDev('Supabase env variables are missing, using guest mode')
    return null
  }

  if (!isValidSupabaseUrl(supabaseUrl) || !isValidSupabaseKey(supabaseAnonKey)) {
    warnInDev('Supabase env variables look invalid, using guest mode')
    return null
  }

  try {
    return createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  } catch (error) {
    warnInDev('Supabase client could not be initialized, using guest mode:', error)
    return null
  }
}

export const supabase = createSupabaseClient()

export const isSupabaseEnabled = supabase !== null
