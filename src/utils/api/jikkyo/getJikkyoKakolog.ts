import type { JikkyoChannelId } from '@midra/nco-utils/types/api/constants'
import type * as ThreadsV1 from '@midra/nco-utils/types/api/niconico/threads/v1'
import type { NCOState, StateSlotDetailJikkyo } from '@/ncoverlay/state'
import type { JikkyoChapter } from '@/utils/api/jikkyo/findChapters'
import type { JikkyoMarker } from '@/utils/api/jikkyo/findMarkers'

import { KAWAII_REGEXP } from '@/constants'
import { findMarkers } from '@/utils/api/jikkyo/findMarkers'
import { ncoApiProxy } from '@/proxy/nco-utils/api/extension'

import { findChapters } from './findChapters'

export interface GetJikkyoKakologParams {
  jkChId: JikkyoChannelId
  starttime: number | Date
  endtime: number | Date
}

export interface GetJikkyoKakologResult {
  thread: ThreadsV1.Thread
  markers: JikkyoMarker[]
  chapters: JikkyoChapter[]
  kawaiiCount: number
}

function toUnixSeconds(value: number | Date): number {
  return value instanceof Date ? Math.floor(value.getTime() / 1000) : value
}

/**
 * ニコニコ実況 過去ログを取得
 * @param params `"${jkChId}:${starttime}-${endtime}"` | `GetJikkyoKakologParams`
 */
export async function getJikkyoKakolog(
  state: NCOState,
  params: StateSlotDetailJikkyo['id'] | GetJikkyoKakologParams
): Promise<GetJikkyoKakologResult | null> {
  if (typeof params === 'string') {
    const match = /^([^:]+):(\d+)-(\d+)$/.exec(params)

    if (!match) {
      return null
    }

    params = {
      jkChId: match[1] as JikkyoChannelId,
      starttime: Number(match[2]),
      endtime: Number(match[3]),
    }
  }

  const starttime = toUnixSeconds(params.starttime)
  const endtime = toUnixSeconds(params.endtime)

  if (
    !params.jkChId ||
    !Number.isFinite(starttime) ||
    !Number.isFinite(endtime) ||
    endtime <= starttime
  ) {
    return null
  }

  let thread: ThreadsV1.Thread | null = null

  try {
    // 過去ログ取得
    thread = await ncoApiProxy.jikkyo.kakolog(
      params.jkChId,
      {
        starttime,
        endtime,
        format: 'json',
      },
      {
        compatV1Thread: true,
        userAgent: EXT_USER_AGENT,
      }
    )
  } catch {
    return null
  }

  if (!thread) {
    return null
  }

  const info = await state.get('info')

  const markers = findMarkers([thread], info)
  const chapters = findChapters(markers, info)

  const kawaiiCount = thread.comments.filter((cmt) => {
    return KAWAII_REGEXP.test(cmt.body)
  }).length

  return { thread, markers, chapters, kawaiiCount }
}
