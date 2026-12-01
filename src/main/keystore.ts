import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs'
import { join } from 'path'

/** The Anthropic API key, stored encrypted with the operating system's keychain (DPAPI on Windows). */
const file = () => join(app.getPath('userData'), 'anthropic.key')

export const keystore = {
  has: () => existsSync(file()),

  get(): string | null {
    try {
      if (!existsSync(file())) return null
      return safeStorage.decryptString(readFileSync(file()))
    } catch {
      return null
    }
  },

  /** Returns false when the key looks wrong or this machine cannot encrypt it. */
  set(key: string): boolean {
    const k = key.trim()
    if (!k.startsWith('sk-ant-') || k.length < 30) return false
    if (!safeStorage.isEncryptionAvailable()) return false
    writeFileSync(file(), safeStorage.encryptString(k))
    return true
  },

  clear() {
    if (existsSync(file())) unlinkSync(file())
  }
}
