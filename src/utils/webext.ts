import type browser from 'webextension-polyfill'
import type { Browser } from 'wxt/browser'

import { browser as webext } from 'wxt/browser'
import { isBackground } from '@wxt-dev/is-background'

declare module 'wxt/browser' {
  namespace Browser {
    export namespace runtime {
      export interface ManifestSidebarAction {
        default_panel?: string
      }

      export interface ManifestV3 {
        sidebar_action?: ManifestSidebarAction
      }

      export function getManifest(): ManifestV3
    }

    export namespace action {
      export var path: string | undefined

      /**
       * ポップアップを新しいウィンドウで開く
       * @param tabId リンクするタブのID
       */
      export function openPopout(
        createData: OpenPopoutCreateData
      ): Promise<windows.Window | undefined>
    }

    export namespace sidePanel {
      export var path: string | undefined

      export function open(options?: OpenOptions): Promise<void>

      export function close(options?: CloseOptions): Promise<void>

      /**
       * サイドパネルを新しいウィンドウで開く
       * @param tabId リンクするタブのID
       */
      export function openPopout(
        createData: OpenPopoutCreateData
      ): Promise<windows.Window | undefined>
    }

    export type OpenPopoutThisArg = typeof action | typeof sidePanel
    export type OpenPopout = OpenPopoutThisArg['openPopout']
    export type OpenPopoutCreateData = Omit<windows.CreateData, 'type' | 'url'>

    export var SEARCH_PARAM_TAB_ID: `_${string}_tabId`

    export var isChrome: boolean
    export var isFirefox: boolean
    export var isSafari: boolean

    export var inBackground: boolean
    export var inContentScript: boolean
    export var inPopup: boolean
    export var inSidePanel: boolean
    export var inPopout: boolean

    export function getCurrentActiveTab(): Promise<tabs.Tab | undefined>

    export function getCurrentActiveTabId(): Promise<number | undefined>
  }
}

const manifest = webext.runtime.getManifest()

webext.SEARCH_PARAM_TAB_ID = `_${EXT_BUILD_ID}_tabId`

webext.isChrome =
  import.meta.env.CHROME || import.meta.env.EDGE || import.meta.env.OPERA
webext.isFirefox = import.meta.env.FIREFOX
webext.isSafari = import.meta.env.SAFARI

const { protocol, pathname, search } = location

const searchParamTabId = new URLSearchParams(search).get(
  webext.SEARCH_PARAM_TAB_ID
)

webext.inBackground = isBackground()
webext.inContentScript = !webext.inBackground && /^https?:$/.test(protocol)
webext.inPopup = !webext.inContentScript && pathname === '/popup.html'
webext.inSidePanel = !webext.inContentScript && pathname === '/sidepanel.html'
webext.inPopout = !!searchParamTabId

webext.getCurrentActiveTab = async function () {
  const tabId = searchParamTabId
    ? Number(searchParamTabId)
    : webext.tabs.TAB_ID_NONE

  try {
    const [tab] =
      tabId !== webext.tabs.TAB_ID_NONE
        ? [await this.tabs.get(tabId)]
        : await this.tabs.query({
            active: true,
            currentWindow: true,
          })

    if (tab?.id != null && tab.id !== this.tabs.TAB_ID_NONE) {
      return tab
    }
  } catch {}
}

webext.getCurrentActiveTabId = async function () {
  const tab = await this.getCurrentActiveTab()

  return tab?.id
}

async function openPopout(
  this: Browser.OpenPopoutThisArg,
  { tabId, ...createData }: Browser.OpenPopoutCreateData
): ReturnType<Browser.OpenPopout> {
  if (
    import.meta.env.BROWSER === 'orion' ||
    typeof webext.windows?.create !== 'function'
  ) {
    return undefined
  }

  if (tabId == null || tabId === webext.tabs.TAB_ID_NONE) {
    const tab = await webext.getCurrentActiveTab()

    tabId = tab?.id
  }

  const url =
    tabId != null && tabId !== webext.tabs.TAB_ID_NONE
      ? `${this.path}?${webext.SEARCH_PARAM_TAB_ID}=${tabId}`
      : this.path

  return webext.windows.create({
    ...createData,
    type: 'popup',
    url,
  })
}

if (webext.action) {
  webext.action.path = manifest.action?.default_popup

  webext.action.openPopout = openPopout
}

async function polyfillGetBytesInUse(
  this: Browser.storage.LocalStorageArea,
  keys?: string | string[] | null
) {
  const values = await this.get(keys ?? null)

  return Object.entries(values).reduce((prev, [key, value]) => {
    if (value === undefined) return prev

    const { size } = new Blob([
      key,
      typeof value === 'string' ? value : JSON.stringify(value),
    ])

    return prev + size
  }, 0)
}

// Chrome
if (webext.isChrome) {
  if (webext.sidePanel) {
    webext.sidePanel.path = manifest.side_panel?.default_path

    webext.sidePanel.open = new Proxy(webext.sidePanel.open, {
      async apply(
        target,
        thisArg: typeof Browser.sidePanel,
        [options]: Parameters<typeof Browser.sidePanel.open>
      ) {
        if (options?.tabId == null) {
          const tabId = await webext.getCurrentActiveTabId()

          if (tabId != null) {
            if (options) {
              options.tabId = tabId
            } else {
              options = { tabId }
            }
          }
        }

        await thisArg.setOptions({
          enabled: true,
          path: webext.sidePanel.path,
          tabId: options?.tabId,
        })

        return Reflect.apply(target, thisArg, [options])
      },
    })

    webext.sidePanel.close = async function (options) {
      if (options?.tabId == null) {
        const tabId = await webext.getCurrentActiveTabId()

        if (tabId != null) {
          if (options) {
            options.tabId = tabId
          } else {
            options = { tabId }
          }
        }
      }

      return this.setOptions({
        enabled: false,
        tabId: options?.tabId,
      })
    }

    webext.sidePanel.openPopout = openPopout
  }
}

// Firefox
if (webext.isFirefox) {
  // @ts-ignore
  webext.storage.local.getBytesInUse = polyfillGetBytesInUse

  if ('sidebarAction' in webext) {
    const { sidebarAction } = webext as unknown as browser.Browser

    enum Side {
      LEFT = 'left',
      RIGHT = 'right',
    }

    webext.sidePanel = {
      Side,

      path: manifest.sidebar_action?.default_panel,

      open() {
        return sidebarAction.open()
      },

      close() {
        return sidebarAction.close()
      },

      openPopout,

      async getOptions(options) {
        const { tabId } = options ?? {}

        let isOpen = false

        if (tabId != null) {
          const { windowId } = await webext.tabs.get(tabId)

          isOpen = await sidebarAction.isOpen({ windowId })
        }

        const path = this.path
        const enabled = !!path && isOpen

        return { enabled, path, tabId }
      },

      async setOptions({ enabled, path, tabId }) {
        const panel = enabled ? path || this.path || null : null

        await sidebarAction.setPanel({ panel, tabId })
      },

      async getPanelBehavior() {
        return {}
      },

      async setPanelBehavior() {},

      async getLayout() {
        return {
          side: this.Side.RIGHT,
        }
      },

      onOpened: {
        addListener() {},
        getRules() {},
        hasListener() {
          return false
        },
        removeRules() {},
        addRules() {},
        removeListener() {},
        hasListeners() {
          return false
        },
      },

      onClosed: {
        addListener() {},
        getRules() {},
        hasListener() {
          return false
        },
        removeRules() {},
        addRules() {},
        removeListener() {},
        hasListeners() {
          return false
        },
      },
    }
  }
}

// Orion (Chrome / Firefox のビルドから消えるよう、ビルド定数で判定する)
if (import.meta.env.BROWSER === 'orion') {
  if (
    webext.storage?.local &&
    typeof webext.storage.local.getBytesInUse !== 'function'
  ) {
    // @ts-ignore
    webext.storage.local.getBytesInUse = polyfillGetBytesInUse
  }

  enum Side {
    LEFT = 'left',
    RIGHT = 'right',
  }

  const noopEvent = {
    addListener() {},
    getRules() {},
    hasListener() {
      return false
    },
    removeRules() {},
    addRules() {},
    removeListener() {},
    hasListeners() {
      return false
    },
  }

  // サイドパネルが無いため、呼び出し側が分岐しなくて済むよう何もしない代替を置く
  webext.sidePanel ??= {
    Side,

    path: undefined,

    async open() {},

    async close() {},

    async openPopout() {
      return undefined
    },

    async getOptions(options) {
      return { enabled: false, tabId: options?.tabId }
    },

    async setOptions() {},

    async getPanelBehavior() {
      return {}
    },

    async setPanelBehavior() {},

    async getLayout() {
      return {
        side: Side.RIGHT,
      }
    },

    onOpened: noopEvent,

    onClosed: noopEvent,
  } as Partial<typeof Browser.sidePanel> as typeof Browser.sidePanel
}

if (import.meta.env.BROWSER === 'orion' && webext.inBackground) {
  const nativeFetch = globalThis.fetch

  const normalizeHeaders = (
    headers?: HeadersInit
  ): Record<string, string> | undefined => {
    if (!headers) return undefined

    if (headers instanceof Headers || Array.isArray(headers)) {
      return Object.fromEntries(new Headers(headers))
    }

    const result: Record<string, string> = {}
    for (const [key, value] of Object.entries(headers)) {
      if (value !== undefined) {
        result[key.toLowerCase()] = String(value)
      }
    }
    return result
  }

  globalThis.fetch = async function (
    input: RequestInfo | URL,
    init?: RequestInit
  ) {
    let url: string
    let mergedInit: RequestInit | undefined = init

    if (typeof input === 'string') {
      url = input
    } else if (
      input instanceof URL ||
      (typeof input === 'object' &&
        input !== null &&
        'href' in input &&
        typeof (input as { href: unknown }).href === 'string')
    ) {
      url = (input as { href: string }).href
    } else if (input instanceof Request) {
      url = input.url
      const reqHeaders = Object.fromEntries(input.headers)
      const hasInitHeaders = init?.headers !== undefined
      const initHeaders = hasInitHeaders
        ? normalizeHeaders(init.headers)
        : undefined
      let body = init?.body
      if (
        body === undefined &&
        input.body != null &&
        input.method !== 'GET' &&
        input.method !== 'HEAD'
      ) {
        body = await input.clone().text()
      }
      mergedInit = {
        method: input.method,
        credentials: input.credentials,
        mode: input.mode,
        cache: input.cache,
        redirect: input.redirect,
        referrer: input.referrer,
        referrerPolicy: input.referrerPolicy,
        integrity: input.integrity,
        signal: input.signal,
        ...init,
        ...(body !== undefined ? { body } : {}),
        headers: hasInitHeaders ? initHeaders : reqHeaders,
      }
    } else {
      url = String(input)
    }

    const signal = mergedInit?.signal
    if (signal?.aborted) {
      throw (
        signal.reason ??
        new DOMException('The operation was aborted.', 'AbortError')
      )
    }

    let normalizedInit = mergedInit
    if (mergedInit) {
      const normalizedHeaders = normalizeHeaders(mergedInit.headers)
      let normalizedBody = mergedInit.body

      if (normalizedBody instanceof URLSearchParams) {
        normalizedBody = normalizedBody.toString()
        const hasContentType =
          normalizedHeaders && 'content-type' in normalizedHeaders
        if (!hasContentType) {
          normalizedInit = {
            ...mergedInit,
            body: normalizedBody,
            headers: {
              ...normalizedHeaders,
              'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
            },
          }
        } else {
          normalizedInit = {
            ...mergedInit,
            body: normalizedBody,
            ...(normalizedHeaders ? { headers: normalizedHeaders } : {}),
          }
        }
      } else if (normalizedHeaders) {
        normalizedInit = {
          ...mergedInit,
          headers: normalizedHeaders,
        }
      }
    }

    const fetchPromise = nativeFetch.call(globalThis, url, normalizedInit)

    if (!signal) {
      return fetchPromise
    }

    let onAbort: (() => void) | undefined
    const abortPromise = new Promise<never>((_, reject) => {
      onAbort = () => {
        reject(
          signal.reason ??
            new DOMException('The operation was aborted.', 'AbortError')
        )
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })

    try {
      return await Promise.race([fetchPromise, abortPromise])
    } finally {
      if (onAbort) {
        signal.removeEventListener('abort', onAbort)
      }
    }
  } as typeof fetch
}

export type { Browser }

export { webext }
