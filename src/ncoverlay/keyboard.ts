import type { KeyHandler } from 'hotkeys-js'
import type { SettingsKey } from '@/types/storage'
import type { NCOverlay } from '.'
import type { NCOState } from './state'

import hotkeys from 'hotkeys-js'

import { settings } from '@/utils/settings/extension'
import { storage } from '@/utils/storage/extension'

interface NCOKeyboardFunctions {
  readonly jumpMarker: NCOverlay['jumpMarker']
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false

  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  )
}

function register(
  key: Extract<SettingsKey, `kbd:${string}`> extends `kbd:${infer K}`
    ? K
    : never,
  method: (...args: Parameters<KeyHandler>) => void,
  isDisposed: () => boolean
) {
  let tmpShortcutKey: string | null = null
  let wrappedHandler: KeyHandler | null = null

  const unbindCurrent = () => {
    if (tmpShortcutKey && wrappedHandler) {
      hotkeys.unbind(tmpShortcutKey, wrappedHandler)
    }

    tmpShortcutKey = null
    wrappedHandler = null
  }

  const unwatch = settings.watch(`kbd:${key}`, (shortcutKey) => {
    unbindCurrent()

    if (isDisposed() || !shortcutKey) {
      return
    }

    const handler: KeyHandler = (event, hotkeysHandler) => {
      if (
        isDisposed() ||
        event.isComposing ||
        event.keyCode === 229 ||
        isEditableElement(event.composedPath?.()[0] ?? event.target)
      ) {
        return
      }

      event.preventDefault()

      method(event, hotkeysHandler)

      return false
    }

    tmpShortcutKey = shortcutKey
    wrappedHandler = handler

    hotkeys(shortcutKey, handler)
  })

  return () => {
    unwatch()
    unbindCurrent()
  }
}

export class NCOKeyboard {
  readonly #state: NCOState
  readonly #functions: NCOKeyboardFunctions
  #disposed = false

  readonly #storageOnChangeRemoveListeners: (() => void)[] = []

  constructor(state: NCOState, functions: NCOKeyboardFunctions) {
    this.#state = state
    this.#functions = functions

    this.#registerEventListener()
  }

  dispose() {
    if (this.#disposed) return

    this.#disposed = true

    this.#unregisterEventListener()
  }

  async _getOffset() {
    return (await this.#state.get('offset')) ?? 0
  }

  async _setOffset(offset: number | null) {
    return this.#state.set('offset', offset)
  }

  #registerEventListener() {
    const isDisposed = () => this.#disposed

    this.#storageOnChangeRemoveListeners.push(
      register(
        'toggleDisplayComment',
        async () => {
          const opacity = await settings.get('comment:opacity')

          if (this.#disposed) return

          // 非表示
          if (opacity) {
            await storage.set('tmp:comment:opacity', opacity)
            if (this.#disposed) return
            await settings.set('comment:opacity', 0)
          }
          // 表示
          else {
            const tmpOpacity = await storage.get('tmp:comment:opacity')
            if (this.#disposed) return
            await settings.set('comment:opacity', tmpOpacity || 100)
          }
        },
        isDisposed
      ),

      register(
        'increaseGlobalOffset',
        async () => {
          const offset = await this._getOffset()
          if (this.#disposed) return
          this._setOffset(offset + 1)
        },
        isDisposed
      ),

      register(
        'decreaseGlobalOffset',
        async () => {
          const offset = await this._getOffset()
          if (this.#disposed) return
          this._setOffset(offset - 1)
        },
        isDisposed
      ),

      register(
        'resetGlobalOffset',
        async () => {
          this._setOffset(null)
        },
        isDisposed
      ),

      register(
        'jumpMarkerToStart',
        () => {
          this.#functions.jumpMarker('start')
        },
        isDisposed
      ),

      register(
        'jumpMarkerToOP',
        () => {
          this.#functions.jumpMarker('op')
        },
        isDisposed
      ),

      register(
        'jumpMarkerToA',
        () => {
          this.#functions.jumpMarker('aPart')
        },
        isDisposed
      ),

      register(
        'jumpMarkerToB',
        () => {
          this.#functions.jumpMarker('bPart')
        },
        isDisposed
      ),

      register(
        'jumpMarkerToED',
        () => {
          this.#functions.jumpMarker('ed')
        },
        isDisposed
      ),

      register(
        'jumpMarkerToC',
        () => {
          this.#functions.jumpMarker('cPart')
        },
        isDisposed
      ),

      register(
        'resetMarker',
        () => {
          this.#functions.jumpMarker(null)
        },
        isDisposed
      )
    )
  }

  #unregisterEventListener() {
    while (this.#storageOnChangeRemoveListeners.length) {
      this.#storageOnChangeRemoveListeners.pop()?.()
    }
  }
}
