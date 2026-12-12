import type { StorageItems } from '@/types/storage'
import type {
  StorageGetBytesInUseFunction,
  StorageGetFunction,
  StorageRemoveFunction,
  StorageSetFunction,
} from '.'

import { WebExtStorage } from '.'
import { onStorageMessage, sendStorageMessage } from './messaging'

const onChangeListeners = new Map<
  string,
  (newValue: any, oldValue: any) => void
>()

let isOnChangeMessageRegistered = false

function ensureOnChangeMessage() {
  if (isOnChangeMessageRegistered) return
  isOnChangeMessageRegistered = true

  onStorageMessage(
    'onChange:changed',
    ({ data: [changedId, newValue, oldValue] }) => {
      onChangeListeners.get(changedId)?.(newValue, oldValue)
    }
  )
}

export const storage = new WebExtStorage({
  get: (...args: Parameters<StorageGetFunction>) => {
    return sendStorageMessage('get', args) as any
  },

  set: (...args: Parameters<StorageSetFunction>) => {
    return sendStorageMessage('set', args) as any
  },

  remove: (...args: Parameters<StorageRemoveFunction>) => {
    return sendStorageMessage('remove', args) as any
  },

  getBytesInUse: (...args: Parameters<StorageGetBytesInUseFunction>) => {
    return sendStorageMessage('getBytesInUse', args) as any
  },

  onChange: (key, callback) => {
    ensureOnChangeMessage()

    let disposed = false
    let registeredId: string | null = null

    sendStorageMessage('onChange:register', key)
      .then((id) => {
        if (disposed) {
          sendStorageMessage('onChange:unregister', id).catch(() => {})
          return
        }

        registeredId = id
        onChangeListeners.set(id, (newValue, oldValue) => {
          callback(
            newValue as StorageItems[typeof key],
            oldValue as StorageItems[typeof key]
          )
        })
      })
      .catch(() => {})

    return () => {
      disposed = true

      if (registeredId !== null) {
        const id = registeredId
        registeredId = null
        onChangeListeners.delete(id)
        sendStorageMessage('onChange:unregister', id).catch(() => {})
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
