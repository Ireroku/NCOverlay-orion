import type { StateKey } from '@/types/storage'

import { defineBackground } from '#imports'
import { ncoApi } from '@midra/nco-utils/api'
import { ncoSearch } from '@midra/nco-utils/search'

import { GITHUB_URL } from '@/constants'
import { logger } from '@/utils/logger'
import { webext } from '@/utils/webext'
import { getFormsUrl } from '@/utils/extension/getFormsUrl'
import { setBadge } from '@/utils/extension/setBadge'
import { onProxyMessage } from '@/utils/proxy-service/messaging/extension'
import { registerProxy } from '@/utils/proxy-service/register'
import { settings } from '@/utils/settings/extension'
import { storage } from '@/utils/storage/extension'

import clearTemporaryData from './clearTemporaryData'
import migration from './migration'
import registerMessaging from './registerMessaging'
import requestPermissions from './requestPermissions'

const STATE_ITEM_KEYS = [
  'status',
  'vod',
  'info',
  'offset',
  'slots',
  'slotDetails',
  'fileDetail',
] as const

export default defineBackground({
  type: 'module',
  main: () => void main(),
})

async function main() {
  logger.log('background.js')

  registerProxy('ncoApi', ncoApi, onProxyMessage)
  registerProxy('ncoSearch', ncoSearch, onProxyMessage)
  registerMessaging()

  // 権限をリクエスト
  requestPermissions()

  // インストール・アップデート時
  webext.runtime.onInstalled.addListener(async ({ reason }) => {
    switch (reason) {
      case 'install':
        if (import.meta.env.PROD) {
          // README
          webext.tabs
            .create({
              url: `${GITHUB_URL}/blob/main/README.md`,
            })
            .catch(() => {})
        }

        break

      case 'update':
        await clearTemporaryData()
        await migration()

        if (import.meta.env.PROD && (await settings.get('showChangelog'))) {
          const { version } = webext.runtime.getManifest()

          // リリースノート
          webext.tabs
            .create({
              url: `${GITHUB_URL}/releases/tag/v${version}`,
            })
            .catch(() => {})
        }

        break
    }
  })

  webext.runtime.onConnect.addListener((port) => {
    const tabId = port.sender?.tab?.id

    switch (port.name) {
      // NCOverlayインスタンス作成時
      case 'instance': {
        let ncoId: number | undefined
        let disposed = false

        let intervalId: ReturnType<typeof setInterval> | undefined
        let timeoutId: ReturnType<typeof setTimeout> | undefined

        function dispose() {
          if (disposed) return
          disposed = true

          logger.log('dispose()')

          clearInterval(intervalId)
          clearTimeout(timeoutId)

          try {
            port.disconnect()
          } catch {}

          // バッジリセット
          if (tabId != null) {
            setBadge({ text: null, tabId })
          }

          // state削除
          if (ncoId != null) {
            const stateKeys = STATE_ITEM_KEYS.map(
              (key) => `state:${ncoId}:${key}` as StateKey
            )

            storage.remove(...stateKeys).catch(() => {})
          }
        }

        async function handleTimeout() {
          if (disposed) return

          // Orion (iPadOS WebKit) ではバックグラウンドタブがサスペンドされるため、
          // タブがまだ生存している間は state を破棄しない
          if (import.meta.env.BROWSER === 'orion' && tabId != null) {
            try {
              const tab = await webext.tabs.get(tabId)
              if (disposed) return
              if (tab) {
                clearTimeout(timeoutId)
                timeoutId = setTimeout(() => void handleTimeout(), 15000)
                return
              }
            } catch {
              // タブが存在しない場合は通常の dispose に進む
            }
          }

          if (!disposed) {
            dispose()
          }
        }

        function sendPing() {
          if (disposed) return

          try {
            port.postMessage('ping')
          } catch {
            dispose()
          }
        }

        port.onDisconnect.addListener(dispose)

        port.onMessage.addListener((message) => {
          if (disposed) return

          if (typeof message === 'string') {
            const [type, data] = message.split(':')

            switch (type) {
              case 'pong': {
                clearTimeout(timeoutId)

                const parsed = Number(data)
                if (!Number.isNaN(parsed)) {
                  ncoId = parsed
                }
                timeoutId = setTimeout(() => void handleTimeout(), 15000)

                break
              }
            }
          }
        })

        sendPing()

        timeoutId = setTimeout(() => void handleTimeout(), 15000)
        intervalId = setInterval(sendPing, 10000)

        break
      }

      // サイドパネル
      case 'sidepanel':
        port.onDisconnect.addListener(() => {
          webext.sidePanel.setOptions({
            enabled: false,
            tabId,
          })
        })

        break
    }
  })

  // タブ更新時 (Orion にはサイドパネルが存在しないためスキップ)
  if (import.meta.env.BROWSER !== 'orion') {
    webext.tabs.onUpdated.addListener(async (tabId) => {
      if (tabId === webext.tabs.TAB_ID_NONE) return

      if (!(await storage.get(`state:${tabId}:vod`))) {
        webext.sidePanel.setOptions({
          enabled: false,
          path: webext.sidePanel.path,
          tabId,
        })
      }
    })
  }

  // コンテキストメニュー
  if (webext.contextMenus) {
    webext.contextMenus.onClicked?.addListener(async ({ menuItemId }) => {
      switch (menuItemId) {
        case 'open-player':
          webext.tabs
            .create({
              url: webext.runtime.getURL('/player.html'),
            })
            .catch(() => {})

          break

        case 'report':
          try {
            const url = await getFormsUrl()
            await webext.tabs.create({ url })
          } catch {}

          break
      }
    })

    webext.contextMenus
      .removeAll()
      .then(() => {
        webext.contextMenus.create({
          id: 'open-player',
          title: '動画プレイヤー',
          contexts: ['action'],
        })
        webext.contextMenus.create({
          id: 'report',
          title: '不具合報告・機能提案・その他',
          contexts: ['action'],
        })
      })
      .catch((err) => {
        logger.warn('contextMenus setup skipped', err)
      })
  }

  // サイドパネル
  webext.sidePanel.setOptions({ enabled: false })

  logger.log('settings', await settings.get())
}
