import type { NCOStateItem, NCOStateItemKey } from '@/ncoverlay/state'

import { useEffect, useRef, useState } from 'react'

import { SLOTS_REFRESH_SETTINGS_KEYS } from '@/constants/settings'
import { webext } from '@/utils/webext'
import { settings } from '@/utils/settings/extension'
import { NCOState } from '@/ncoverlay/state'

export let ncoId: number | undefined
export let ncoState: NCOState | undefined

export async function initializeNcoState() {
  const tabId = await webext.getCurrentActiveTabId()

  if (tabId != null) {
    ncoId = tabId
    ncoState = new NCOState(ncoId)
  }
}

export function useNcoState<K extends NCOStateItemKey>(
  key: K
): NCOStateItem<K> | null {
  const [state, setState] = useState<NCOStateItem<K> | null>(null)
  const prevKeyRef = useRef(key)

  useEffect(() => {
    if (prevKeyRef.current !== key) {
      prevKeyRef.current = key
      setState(null)
    }

    const currentNcoState = ncoState
    if (!currentNcoState) return

    let cancelled = false
    let seq = 0

    const removeListenerCallbacks: (() => void)[] = []

    const onChangeRemoveListener = currentNcoState.onChange(key, (value) => {
      if (cancelled) return

      seq++
      setState(value)
    })

    if (key === 'slots') {
      async function ngChangedCallback() {
        const mySeq = ++seq

        try {
          const value = await currentNcoState!.get(key)
          if (!cancelled && mySeq === seq) {
            setState(value)
          }
        } catch {}
      }

      for (const settingKey of SLOTS_REFRESH_SETTINGS_KEYS) {
        removeListenerCallbacks.push(
          settings.onChange(settingKey, ngChangedCallback)
        )
      }
    }

    const initSeq = ++seq
    currentNcoState
      .get(key)
      .then((value) => {
        if (!cancelled && initSeq === seq) {
          setState(value)
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
      onChangeRemoveListener()

      while (removeListenerCallbacks.length) {
        removeListenerCallbacks.pop()?.()
      }
    }
  }, [key])

  return state
}
