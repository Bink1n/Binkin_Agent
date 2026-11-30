import type { PurrficeApi } from '../../shared/types'

declare global {
  interface Window {
    api: PurrficeApi
  }
}
export {}
