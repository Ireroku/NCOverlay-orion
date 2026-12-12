import type {
  PartData,
  PartResponse,
} from '@midra/nco-utils/types/api/danime/part'
import type { VodKey } from '@/types/constants'

import { defineContentScript } from '#imports'
import { part } from '@midra/nco-utils/api/services/danime/part'

import { MATCHES } from '@/constants/matches'
import { convertURL } from '@/utils/convertURL'
import { logger } from '@/utils/logger'
import { checkVodEnable } from '@/utils/extension/page/checkVodEnable'
import { onPageMessage } from '@/messaging/page'

const vod: VodKey = 'dAnime'

export default defineContentScript({
  matches: MATCHES[vod],
  runAt: 'document_start',
  world: 'MAIN',
  main: () => void main(),
})

export interface DAnimePlaybackInfo {
  id: string
  data: PartData
}

function parseXHRJson<T>(xhr: XMLHttpRequest): T | null {
  if (xhr.responseType === 'json') {
    return (xhr.response ?? null) as T | null
  }
  if (xhr.responseType === '' || xhr.responseType === 'text') {
    return JSON.parse(xhr.responseText) as T
  }
  return null
}

async function main() {
  if (!(await checkVodEnable(vod))) return

  logger.log('page', vod)

  let playbackInfo: DAnimePlaybackInfo | null = null

  onPageMessage('page:dAnime:getPlaybackInfo', async () => {
    if (!playbackInfo) {
      const id = new URLSearchParams(location.search).get('partId')

      if (id) {
        const data = await part(id)

        if (data) {
          playbackInfo = { id, data }
        }
      }
    }

    return playbackInfo
  })

  // XMLHttpRequest
  const $send = XMLHttpRequest.prototype.send

  XMLHttpRequest.prototype.send = function (body) {
    const onLoadEnd = () => {
      try {
        if (this.status !== 200 || !this.responseURL) return

        const { pathname, searchParams } = convertURL(this.responseURL)

        if (pathname === '/animestore/rest/WS010105') {
          const id = searchParams.get('partId')

          if (id) {
            const json = parseXHRJson<PartResponse>(this)
            if (json?.data) {
              playbackInfo = { id, data: json.data }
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
