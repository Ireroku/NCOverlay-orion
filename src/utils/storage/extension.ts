import type { StorageKey } from '@/types/storage'
import type { Browser } from '@/utils/webext'

import equal from 'fast-deep-equal'

import { webext } from '@/utils/webext'

import { WebExtStorage } from '.'

const extensionStorage = webext.storage.local

type AnyChangeCallback = (newValue: any, oldValue: any) => void
type ListenerEntry = { callback: AnyChangeCallback }

const listenersMap = new Map<StorageKey, Set<ListenerEntry>>()
let isNativeListenerRegistered = false

function handleStorageChanged(changes: {
  [key: string]: Browser.storage.StorageChange
}) {
  if (!listenersMap.size) return

  for (const key in changes) {
    const listeners = listenersMap.get(key as StorageKey)
    if (!listeners?.size) continue

    const change = changes[key]
    if (!change) continue

    const current: any = change.newValue ?? null
    const prev: any = change.oldValue ?? null

    if (!equal(current, prev)) {
      for (const entry of [...listeners]) {
        if (!listeners.has(entry)) continue

        try {
          entry.callback(current, prev)
        } catch {}
      }
    }
  }
}

export const storage = new WebExtStorage({
  get: async (...keys: StorageKey[]) => {
    if (!keys.length) {
      return extensionStorage.get()
    } else if (keys.length === 1) {
      const key = keys[0]!
      const value: any = (await extensionStorage.get(key))[key]

      return value ?? null
    } else {
      const items = await extensionStorage.get(keys as string[])

      return keys.map((key) => items[key] ?? null)
    }
  },

  set: async (key, value) => {
    if (value != null) {
      return extensionStorage.set({ [key]: value })
    } else {
      return extensionStorage.remove(key as string)
    }
  },

  remove: async (...keys: StorageKey[]) => {
    if (keys.length) {
      await extensionStorage.remove(keys as string[])
    } else {
      await extensionStorage.clear()
    }
  },

  getBytesInUse(...keys: StorageKey[]) {
    switch (keys.length) {
      case 0:
        return extensionStorage.getBytesInUse(null)

      case 1:
        return extensionStorage.getBytesInUse(keys[0] as string)

      default:
        return extensionStorage.getBytesInUse(keys as string[])
    }
  },

  onChange(key, callback) {
    if (!isNativeListenerRegistered) {
      extensionStorage.onChanged.addListener(handleStorageChanged)
      isNativeListenerRegistered = true
    }

    let listeners = listenersMap.get(key)
    if (!listeners) {
      listeners = new Set()
      listenersMap.set(key, listeners)
    }

    const entry: ListenerEntry = {
      callback: callback as AnyChangeCallback,
    }
    listeners.add(entry)

    return () => {
      const currentListeners = listenersMap.get(key)
      if (!currentListeners) return

      currentListeners.delete(entry)
      if (!currentListeners.size) {
        listenersMap.delete(key)
      }
    }
  },

  watch(key, callback) {
    let disposed = false
    let hasChanged = false

    const removeListener = this.onChange(key, (value) => {
      if (disposed) return

      hasChanged = true
      callback(value)
    })

    this.get(key)
      .then((value) => {
        if (!disposed && !hasChanged) {
          callback(value)
        }
      })
      .catch(() => {})

    return () => {
      disposed = true
      removeListener()
    }
  },
})
