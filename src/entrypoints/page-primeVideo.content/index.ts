import type { VodKey } from '@/types/constants'
import type {
  GetVodPlaybackResources,
  PlaybackUrls,
} from '@/types/vod/primeVideo/getVodPlaybackResources'
import type {
  Catalog,
  PlayerChromeResources,
} from '@/types/vod/primeVideo/playerChromeResources'

import { defineContentScript } from '#imports'

import { MATCHES } from '@/constants/matches'
import { convertURL } from '@/utils/convertURL'
import { logger } from '@/utils/logger'
import { LRUQueue } from '@/utils/queue'
import { querySelectorAsync } from '@/utils/dom/querySelectorAsync'
import { checkVodEnable } from '@/utils/extension/page/checkVodEnable'
import { onPageMessage } from '@/messaging/page'

import { createPlaybackFallback } from './fallback'

const vod: VodKey = 'primeVideo'

export default defineContentScript({
  matches: MATCHES[vod],
  runAt: 'document_start',
  world: 'MAIN',
  main: () => void main(),
})

// "シーズン1、エピソード1 サブタイトル"
const SUBTITLE_REGEXP =
  /^シーズン(?<season>\d+)、エピソード(?<episode>\d+)\s(?<subtitle>.+)$/
// "S1 E1 サブタイトル"
const SUBTITLE_SHORT_REGEXP =
  /^S(?<season>\d+)\sE(?<episode>\d+)\s(?<subtitle>.+)$/

export interface PrimeVideoPlaybackInfo {
  id: string
  playbackUrls: Pick<PlaybackUrls, 'fullTitleDurationMs'>
  catalog: Catalog
}

async function main() {
  if (!(await checkVodEnable(vod))) return

  logger.log('page', vod)

  const playbackUrlsQueue = new LRUQueue<PlaybackUrls>(25)
  const catalogQueue = new LRUQueue<Catalog>(25)

  // Orion: DOM からタイトルを取得できない場合のフォールバック
  const fallback =
    import.meta.env.BROWSER === 'orion'
      ? createPlaybackFallback({ playbackUrlsQueue, catalogQueue })
      : null

  onPageMessage('page:primeVideo:getPlaybackInfo', async () => {
    const titleTextElem = await querySelectorAsync(
      document.body,
      '.dv-player-fullscreen .atvwebplayersdk-title-text:not(:empty)'
    )
    const subtitleTextElem = document.body.querySelector(
      '.dv-player-fullscreen :is(.atvwebplayersdk-subtitle-text, .atvwebplayersdk-episode-info)'
    )

    // タイトル
    const titleText = titleTextElem?.textContent ?? null
    // "シーズン1、エピソード1 サブタイトル" or "S1 E1 サブタイトル"
    const subtitleText = subtitleTextElem?.textContent ?? null

    logger.log('titleText', titleText)
    logger.log('subtitleText', subtitleText)

    if (!titleText) {
      return fallback?.getPlaybackInfo() ?? null
    }

    const {
      season,
      episode,
      subtitle,
    }: {
      season?: string
      episode?: string
      subtitle?: string
    } =
      (
        subtitleText?.match(SUBTITLE_REGEXP) ??
        subtitleText?.match(SUBTITLE_SHORT_REGEXP)
      )?.groups ?? {}

    const seasonNum = season ? Number(season) : -1
    const episodeNum = episode ? Number(episode) : -1

    const catalogQueueItem = catalogQueue.find((val) => {
      if (val.type === 'MOVIE') {
        return val.title === titleText && !subtitleText
      } else {
        return (
          val.seriesTitle === titleText &&
          val.seasonNumber === seasonNum &&
          val.episodeNumber === episodeNum &&
          val.title === subtitle
        )
      }
    })

    if (!catalogQueueItem) {
      return null
    }

    const id = catalogQueueItem[0]
    const catalog = catalogQueueItem[1]
    const playbackUrls = playbackUrlsQueue.get(id)

    if (!playbackUrls) {
      return null
    }

    return { id, playbackUrls, catalog }
  })

  // Orion: fetch と XMLHttpRequest は fallback.ts で差し替える
  if (fallback) {
    fallback.installNetworkHooks()
    return
  }

  // fetch
  window.fetch = new Proxy(window.fetch, {
    apply: (
      target,
      thisArg,
      argArray: Parameters<typeof window.fetch>
    ) => {
      const promise = Reflect.apply(target, thisArg, argArray)

      try {
        const [input] = argArray

        if (typeof input !== 'string') {
          return promise
        }

        const { pathname, search, searchParams } = convertURL(input)

        // GetVodPlaybackResources
        if (pathname.endsWith('/GetVodPlaybackResources')) {
          const titleId = searchParams.get('titleId')

          if (titleId && !playbackUrlsQueue.hit(titleId)) {
            return promise.then(async (response) => {
              try {
                if (!response.ok) return response

                const json = (await response.clone().json()) as
                  | (GetVodPlaybackResources & {
                      vodPlaybackUrls?: GetVodPlaybackResources['vodPlaylistedPlaybackUrls']
                    })
                  | null
                const playbackUrls =
                  json?.vodPlaylistedPlaybackUrls?.result?.playbackUrls ??
                  json?.vodPlaybackUrls?.result?.playbackUrls

                if (playbackUrls) {
                  playbackUrlsQueue.add(titleId, playbackUrls)
                }
              } catch {}

              return response
            })
          }
        }
        // playerChromeResources
        else if (pathname.endsWith('/playerChromeResources/v1')) {
          // catalogMetadataV2
          if (search.includes('catalogMetadataV2')) {
            const entityId = searchParams.get('entityId')

            if (entityId && !catalogQueue.hit(entityId)) {
              return promise.then(async (response) => {
                try {
                  if (!response.ok) return response

                  const json: PlayerChromeResources = await response
                    .clone()
                    .json()
                  const catalog = json?.resources?.catalogMetadataV2?.catalog

                  if (catalog != null) {
                    catalogQueue.add(entityId, catalog)
                  }
                } catch {}

                return response
              })
            }
          }
        }
      } catch {}

      return promise
    },
  })

  // XMLHttpRequest
  const $send = XMLHttpRequest.prototype.send

  XMLHttpRequest.prototype.send = function (body) {
    const onLoadEnd = () => {
      try {
        if (this.status !== 200 || !this.responseURL) return

        const readJson = () => {
          if (this.responseType === 'json') return this.response
          if (this.responseType === '' || this.responseType === 'text') {
            return JSON.parse(this.responseText)
          }
          return undefined
        }

        const { pathname, search, searchParams } = convertURL(this.responseURL)

        // GetVodPlaybackResources
        if (pathname.endsWith('/GetVodPlaybackResources')) {
          const titleId = searchParams.get('titleId')

          if (titleId && !playbackUrlsQueue.hit(titleId)) {
            const json = readJson() as
              | (GetVodPlaybackResources & {
                  vodPlaybackUrls?: GetVodPlaybackResources['vodPlaylistedPlaybackUrls']
                })
              | undefined
            const playbackUrls =
              json?.vodPlaylistedPlaybackUrls?.result?.playbackUrls ??
              json?.vodPlaybackUrls?.result?.playbackUrls

            if (playbackUrls) {
              playbackUrlsQueue.add(titleId, playbackUrls)
            }
          }
        }
        // playerChromeResources
        else if (pathname.endsWith('/playerChromeResources/v1')) {
          // catalogMetadataV2
          if (search.includes('catalogMetadataV2')) {
            const entityId = searchParams.get('entityId')

            if (entityId && !catalogQueue.hit(entityId)) {
              const json: PlayerChromeResources = readJson()
              const catalog = json?.resources?.catalogMetadataV2?.catalog

              if (catalog != null) {
                catalogQueue.add(entityId, catalog)
              }
            }
          }
        }
      } catch {}
    }

    this.addEventListener('loadend', onLoadEnd, { once: true })

    try {
      return $send.apply(this, [body])
    } catch (e) {
      this.removeEventListener('loadend', onLoadEnd)
      throw e
    }
  }
}
