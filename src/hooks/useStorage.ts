import type { StorageItems, StorageKey } from '@/types/storage'
import type { StorageOnChangeCallback } from '@/utils/storage'

import { useEffect, useRef, useState } from 'react'

import { storage } from '@/utils/storage/extension'

export function useStorage<K extends StorageKey>(
  key: K,
  initialValue: StorageItems[K]
): [
  StorageItems[K],
  React.Dispatch<React.SetStateAction<StorageItems[K] | null>>,
  { loading: boolean },
]

export function useStorage<K extends StorageKey>(
  key: K
): [
  StorageItems[K] | null,
  React.Dispatch<React.SetStateAction<StorageItems[K] | null>>,
  { loading: boolean },
]

export function useStorage<K extends StorageKey>(
  key: K,
  initialValue?: StorageItems[K]
) {
  const [state, setState] = useState<StorageItems[K] | null>(
    initialValue ?? null
  )
  const [loading, setLoading] = useState<boolean>(true)
  const stateRef = useRef(state)
  stateRef.current = state
  const prevKeyRef = useRef(key)

  const setValue: React.Dispatch<
    React.SetStateAction<StorageItems[K] | null>
  > = (value) => {
    const nextValue =
      typeof value === 'function' ? value(stateRef.current) : value

    void storage.set(key, nextValue).catch(() => {})
  }

  useEffect(() => {
    let cancelled = false
    let updatedByListener = false

    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key
      setState(initialValue ?? null)
    }
    setLoading(true)

    const callback: StorageOnChangeCallback<K> = (value) => {
      if (cancelled) return

      updatedByListener = true
      setState(value ?? initialValue ?? null)
      setLoading(false)
    }

    const removeListener = storage.onChange(key, callback)

    storage
      .get(key)
      .then((value) => {
        if (cancelled) return

        if (!updatedByListener) {
          setState(value ?? initialValue ?? null)
        }
        setLoading(false)
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
      removeListener()
    }
  }, [key])

  return [state, setValue, { loading }]
}
