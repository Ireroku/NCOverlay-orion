// Orion 用の Prime Video フォールバック
//
// DOM から作品のタイトルを取得できない環境 (Orion 等のモバイル) で、
// 最後の GetVodPlaybackResources の後に要求された trickplay (.bif) と
// StartSession の token、再生中の <video> の切替を照合して作品を特定する
//
// index.ts から import.meta.env.BROWSER === 'orion' のときだけ使う
// (それ以外のビルドでは、このファイルごとバンドルから消える)
//
// Orion では fetch と XMLHttpRequest のフックを index.ts の代わりにここで差し替える
// (DOM 経路のキューへの登録も含む。index.ts のフックを変えたら、ここにも反映する)

import type { PrimeVideoPlaybackInfo } from '@/entrypoints/page-primeVideo.content'
import type {
  GetVodPlaybackResources,
  PlaybackUrls,
} from '@/types/vod/primeVideo/getVodPlaybackResources'
import type {
  Catalog,
  PlayerChromeResources,
} from '@/types/vod/primeVideo/playerChromeResources'

import { convertURL } from '@/utils/convertURL'
import { logger } from '@/utils/logger'
import { LRUQueue } from '@/utils/queue'

export interface PlaybackFallback {
  /**
   * window.fetch と XMLHttpRequest.prototype の open・send を差し替える
   * index.ts の fetch・send の差し替えの代わりに、同じ位置で 1 回だけ呼ぶ
   */
  installNetworkHooks(): void

  /** DOM からタイトルを取得できないときの照会 */
  getPlaybackInfo(): PrimeVideoPlaybackInfo | null
}

/** index.ts の DOM 経路のキュー (フックで登録し、照会で catalog を読む) */
export interface PlaybackQueues {
  playbackUrlsQueue: LRUQueue<PlaybackUrls>
  catalogQueue: LRUQueue<Catalog>
}

// 再生中の動画の長さと fullTitleDurationMs の差の許容値 (秒)
const DURATION_TOLERANCE_SEC = 3
// 広告で再生中の動画が長くなる割合の上限
const MAX_AD_DURATION_RATIO = 1.5
// fullTitleDurationMs が無いとき、再生中の動画に求める長さの下限 (秒)
// (予告編・CM 等の短い映像を本編とみなさないため)
const MIN_UNKNOWN_TITLE_DURATION_SEC = 60

interface PlaybackResource {
  titleId: string
  // fullTitleDurationMs (取れない場合は null)
  durationMs: number | null
}

// フォールバック専用のキューの値
interface PlaybackResourceEntry extends PlaybackResource {
  // 登録した応答の要求の連番
  seq: number
  // 同じキーが別の映像を指したことがある
  ambiguous: boolean
}

interface RequestMarker<T> {
  seq: number
  value: T
}

// 再生中の動画の要素と src の組
interface VideoSnapshot {
  element: WeakRef<HTMLVideoElement>
  src: string
}

// GetVodPlaybackResources の送信の記録
interface PlaybackRequest {
  titleId: string
  // 送信した時点で再生中だった動画
  video: VideoSnapshot | null
}

// 応答の JSON の読み取り (このファイルで使う JSON のパスはここにだけ書く)

// GetVodPlaybackResources の playbackUrls
// DASH で要求したとき (Chrome・Firefox) は vodPlaylistedPlaybackUrls、
// HLS で要求したとき (iOS の Orion) は vodPlaybackUrls の下に入る
// 検査するのは fullTitleDurationMs だけ
// (秒に換算しても正の数になるものだけを使う。極端に小さい値は 0 秒になるため)
function getPlaybackUrls(json: unknown): PlaybackUrls | null {
  const resources = json as
    | (GetVodPlaybackResources & {
        vodPlaybackUrls?: GetVodPlaybackResources['vodPlaylistedPlaybackUrls']
      })
    | null
  const playbackUrls =
    resources?.vodPlaylistedPlaybackUrls?.result?.playbackUrls ??
    resources?.vodPlaybackUrls?.result?.playbackUrls
  const durationMs: unknown = playbackUrls?.fullTitleDurationMs

  return typeof durationMs === 'number' &&
    Number.isFinite(durationMs) &&
    0 < durationMs / 1000
    ? (playbackUrls ?? null)
    : null
}

// 本編の長さ (ミリ秒)。正の有限な数値でなければ null
function getTitleDurationMs(json: unknown): number | null {
  return getPlaybackUrls(json)?.fullTitleDurationMs ?? null
}

// GetVodPlaybackResources の sessionization.sessionHandoffToken
function getSessionToken(json: unknown): string | null {
  const token: unknown = (json as GetVodPlaybackResources | null)
    ?.sessionization?.sessionHandoffToken

  return typeof token === 'string' && token !== '' ? token : null
}

// playerChromeResources の resources.catalogMetadataV2.catalog
// 検査するのは title と seriesTitle だけ
function getCatalog(json: unknown): Catalog | null {
  const catalog: Partial<Record<keyof Catalog, unknown>> | null | undefined = (
    json as PlayerChromeResources | null
  )?.resources?.catalogMetadataV2?.catalog

  return typeof catalog === 'object' &&
    catalog !== null &&
    typeof catalog.title === 'string' &&
    catalog.title !== '' &&
    (catalog.seriesTitle == null || typeof catalog.seriesTitle === 'string')
    ? (catalog as Catalog)
    : null
}

// GetVodPlaybackResources の trickplayUrls.result.trickplayUrls[].trickplayUrl
function getTrickplayKeys(json: unknown): string[] {
  const trickplayUrls: unknown = (json as GetVodPlaybackResources | null)
    ?.trickplayUrls?.result?.trickplayUrls

  if (!Array.isArray(trickplayUrls)) {
    return []
  }

  return trickplayUrls.flatMap((val) => {
    const url = getRequestURL(val?.trickplayUrl)
    if (!url) return []

    try {
      return [getTrickplayKey(convertURL(url))]
    } catch {
      return []
    }
  })
}

// 要求の読み取り

function getRequestURL(input: unknown): string | null {
  let url: unknown = input

  if (typeof input === 'object' && input !== null) {
    if ('href' in input) {
      url = input.href
    } else if ('url' in input) {
      url = input.url
    }
  }

  return typeof url === 'string' && url !== '' ? url : null
}

function getStringLeaves(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value]
  }

  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(getStringLeaves)
  }

  return []
}

// 要求の本体に含まれる文字列の値をすべて取り出す
// (JSON とクエリ文字列の形だけ。それ以外は null)
function getBodyStrings(body: unknown): string[] | null {
  if (body instanceof URLSearchParams) {
    return Array.from(body.values())
  }

  if (typeof body !== 'string') {
    return null
  }

  try {
    return getStringLeaves(JSON.parse(body))
  } catch {
    // { か [ で始まる本体は JSON とみなし、壊れていてもクエリ文字列として読まない
    const head = body.trimStart()[0]

    if (head === '{' || head === '[') {
      return null
    }
  }

  if (body !== '' && body.split('&').every((val) => val.includes('='))) {
    return Array.from(new URLSearchParams(body).values())
  }

  return null
}

// 照合の部品

function getPlayingVideo(): HTMLVideoElement | null {
  return (
    document.body?.querySelector<HTMLVideoElement>(
      '.dv-player-fullscreen video[src]'
    ) ?? null
  )
}

function getVideoSnapshot(): VideoSnapshot | null {
  const element = getPlayingVideo()

  return element && { element: new WeakRef(element), src: element.src }
}

function getTrickplayKey({ origin, pathname }: URL): string {
  return origin + pathname
}

function getOwn<V>(record: Record<string, V>, key: string): V | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined
}

// 同じ応答に含まれていた作品・trickplay の URL・token の組のキー
function getTrickplaySessionKey(
  titleId: string,
  trickplayKey: string,
  token: string
): string {
  return JSON.stringify([titleId, trickplayKey, token])
}

// 同一 titleId で長さが矛盾しないか確認する
function isSameVideo(a: PlaybackResource, b: PlaybackResource): boolean {
  return (
    a.titleId === b.titleId &&
    (a.durationMs === b.durationMs ||
      a.durationMs === null ||
      b.durationMs === null)
  )
}

function mergeResourceEntry(
  prev: PlaybackResourceEntry | undefined,
  next: PlaybackResourceEntry
): PlaybackResourceEntry {
  if (!prev) {
    return next
  }

  // 一度でも別の映像を指したキーは使わない
  if (prev.ambiguous || !isSameVideo(prev, next)) {
    return { ...prev, seq: Math.max(prev.seq, next.seq), ambiguous: true }
  }

  // 同一 titleId で片方が null の場合は非 null の durationMs を引き継ぐ
  const durationMs =
    next.seq < prev.seq
      ? (prev.durationMs ?? next.durationMs)
      : (next.durationMs ?? prev.durationMs)

  return {
    titleId: prev.titleId,
    durationMs,
    seq: Math.max(prev.seq, next.seq),
    ambiguous: false,
  }
}

function isDurationMatched(
  videoDuration: number,
  titleDuration: number | null
): boolean {
  if (!Number.isFinite(videoDuration) || videoDuration <= 0) {
    return false
  }

  if (titleDuration === null) {
    return MIN_UNKNOWN_TITLE_DURATION_SEC <= videoDuration
  }

  return (
    titleDuration - DURATION_TOLERANCE_SEC <= videoDuration &&
    videoDuration <=
      titleDuration * MAX_AD_DURATION_RATIO + DURATION_TOLERANCE_SEC
  )
}

function updateMarker<T>(
  marker: RequestMarker<T> | null,
  seq: number,
  value: T
): RequestMarker<T> {
  return marker && seq < marker.seq ? marker : { seq, value }
}

function readJSONInBackground(
  promise: Promise<Response | void>,
  callback: (json: unknown) => void
): void {
  promise
    .then(async (response) => {
      if (response?.ok) {
        callback(await response.clone().json())
      }
    })
    .catch(() => {})
}

/**
 * フォールバックを作る (副作用は無い。差し替えは installNetworkHooks で行う)
 * @param queues index.ts の DOM 経路のキュー
 */
export function createPlaybackFallback({
  playbackUrlsQueue,
  catalogQueue,
}: PlaybackQueues): PlaybackFallback {
  // trickplay の URL (origin + pathname) → その URL を含んでいた応答
  const trickplayResourceQueue = new LRUQueue<PlaybackResourceEntry>(50)
  // sessionHandoffToken → その token を含んでいた応答
  const sessionResourceQueue = new LRUQueue<PlaybackResourceEntry>(25)
  // fullTitleDurationMs が無い応答の作品・trickplay の URL・token の組
  // (長さで映像を区別できないため、同じ応答にあった組だけを照合に使う)
  const unknownDurationPairQueue = new LRUQueue<true>(50)
  // 文字列以外の入力で取得した catalog
  const fallbackCatalogQueue = new LRUQueue<Catalog>(25)

  // fetch / XHR の送信順の連番
  let requestSeq = 0
  // 最後に送信された GetVodPlaybackResources
  let lastPlaybackRequest: RequestMarker<PlaybackRequest> | null = null
  // 最後に送信された trickplay (.bif) の URL (origin + pathname)
  let lastTrickplayRequest: RequestMarker<string> | null = null
  // 最後に送信された StartSession の本体の文字列の値 (読めない場合は null)
  let lastSessionRequest: RequestMarker<string[] | null> | null = null

  // 送信の直前に呼び、送信時の値を取る (応答を待たない)
  // 返す関数を送信が成功した後に呼ぶと記録が確定する
  const prepareRequestRecord = (
    url: URL,
    seq: number,
    body: unknown
  ): (() => void) => {
    const { pathname, searchParams } = url

    // trickplay
    if (pathname.endsWith('.bif')) {
      const key = getTrickplayKey(url)

      return () => {
        lastTrickplayRequest = updateMarker(lastTrickplayRequest, seq, key)
      }
    }

    // GetVodPlaybackResources
    if (pathname.endsWith('/GetVodPlaybackResources')) {
      const titleId = searchParams.get('titleId')
      const videoMaterialType = searchParams.get('videoMaterialType')

      // 予告編や titleId 欠落リクエストでは lastPlaybackRequest を上書きしない
      if (
        !titleId ||
        (videoMaterialType !== null && videoMaterialType !== 'Feature')
      ) {
        return () => {}
      }

      const request: PlaybackRequest = {
        titleId,
        // 同期 XHR では send の中で load が発火するため、送信の前に取る
        video: getVideoSnapshot(),
      }

      return () => {
        lastPlaybackRequest = updateMarker(lastPlaybackRequest, seq, request)
      }
    }

    // 再生開始
    if (pathname.endsWith('/pes/StartSession')) {
      const values = getBodyStrings(body)

      return () => {
        lastSessionRequest = updateMarker(lastSessionRequest, seq, values)
      }
    }

    return () => {}
  }

  // 成功した GetVodPlaybackResources の応答で呼ぶ
  const addPlaybackResources = (
    searchParams: URLSearchParams,
    seq: number,
    json: unknown
  ) => {
    const titleId = searchParams.get('titleId')
    const videoMaterialType = searchParams.get('videoMaterialType')
    const durationMs = getTitleDurationMs(json)
    const sessionToken = getSessionToken(json)
    const trickplayKeys = getTrickplayKeys(json)

    // 本編以外 (予告編等) は登録しない
    // 長さが取れない応答は、trickplay と token の両方があるときだけ登録する
    if (
      !titleId ||
      (videoMaterialType !== null && videoMaterialType !== 'Feature') ||
      (durationMs === null && (!sessionToken || !trickplayKeys.length))
    ) {
      return
    }

    const entry: PlaybackResourceEntry = {
      titleId,
      durationMs,
      seq,
      ambiguous: false,
    }

    if (sessionToken) {
      sessionResourceQueue.add(
        sessionToken,
        mergeResourceEntry(sessionResourceQueue.get(sessionToken), entry)
      )
    }

    for (const key of trickplayKeys) {
      trickplayResourceQueue.add(
        key,
        mergeResourceEntry(trickplayResourceQueue.get(key), entry)
      )

      if (durationMs === null && sessionToken) {
        unknownDurationPairQueue.add(
          getTrickplaySessionKey(titleId, key, sessionToken),
          true
        )
      }
    }
  }

  // XMLHttpRequest.open で渡された URL (send の時点で要求を記録するため)
  const xhrRequestURLs = new WeakMap<XMLHttpRequest, string>()

  const setXHRRequestURL = (xhr: XMLHttpRequest, url: string | undefined) => {
    try {
      if (url) {
        xhrRequestURLs.set(xhr, url)
      } else {
        xhrRequestURLs.delete(xhr)
      }
    } catch {}
  }

  // 最後に送信した send の連番 (同一 XHR インスタンスの再利用時に今回の応答だけを登録するため)
  const xhrSendSeqs = new WeakMap<XMLHttpRequest, number>()

  const getXHRJson = (xhr: XMLHttpRequest): unknown => {
    if (xhr.responseType === 'json') {
      return xhr.response
    }
    if (xhr.responseType === '' || xhr.responseType === 'text') {
      return JSON.parse(xhr.responseText)
    }
    return undefined
  }

  let installed = false

  return {
    installNetworkHooks() {
      if (installed) return
      installed = true
      // fetch
      window.fetch = new Proxy(window.fetch, {
        apply: (
          target,
          thisArg,
          argArray: Parameters<typeof window.fetch>
        ) => {
          // 元の fetch の中で再入した要求より前の連番にする
          const seq = ++requestSeq
          const promise = Reflect.apply(target, thisArg, argArray)

          try {
            const [input, init] = argArray
            const url = getRequestURL(input)

            if (!url) {
              return promise
            }

            const requestURL = convertURL(url)

            prepareRequestRecord(requestURL, seq, init?.body)()

            // 既存のキューに入れて応答を待つのは文字列の入力だけ
            const isStringInput = typeof input === 'string'

            const { pathname, search, searchParams } = requestURL

            // GetVodPlaybackResources
            if (pathname.endsWith('/GetVodPlaybackResources')) {
              const titleId = searchParams.get('titleId')

              if (titleId) {
                if (isStringInput && !playbackUrlsQueue.hit(titleId)) {
                  return promise.then(async (response) => {
                    try {
                      if (!response.ok) return response

                      // 同じ JSON で両方のキューに登録してから応答を返す
                      const json: unknown = await response.clone().json()
                      const playbackUrls = getPlaybackUrls(json)

                      if (playbackUrls) {
                        playbackUrlsQueue.add(titleId, playbackUrls)
                      }

                      addPlaybackResources(searchParams, seq, json)
                    } catch {}

                    return response
                  })
                } else {
                  readJSONInBackground(promise, (json) => {
                    addPlaybackResources(searchParams, seq, json)
                  })
                }
              }
            }
            // playerChromeResources
            else if (pathname.endsWith('/playerChromeResources/v1')) {
              // catalogMetadataV2
              if (search.includes('catalogMetadataV2')) {
                const entityId = searchParams.get('entityId')

                if (entityId && isStringInput && !catalogQueue.hit(entityId)) {
                  return promise.then(async (response) => {
                    try {
                      if (!response.ok) return response

                      const catalog = getCatalog(await response.clone().json())

                      if (catalog) {
                        catalogQueue.add(entityId, catalog)
                      }
                    } catch {}

                    return response
                  })
                } else if (
                  entityId &&
                  !isStringInput &&
                  !fallbackCatalogQueue.hit(entityId)
                ) {
                  readJSONInBackground(promise, (json) => {
                    const catalog = getCatalog(json)

                    if (catalog) {
                      fallbackCatalogQueue.add(entityId, catalog)
                    }
                  })
                }
              }
            }
          } catch {}

          return promise
        },
      })

      // XMLHttpRequest
      XMLHttpRequest.prototype.open = new Proxy(XMLHttpRequest.prototype.open, {
        apply: (target, thisArg: XMLHttpRequest, argArray: unknown[]) => {
          const prevURL = xhrRequestURLs.get(thisArg)
          let url: string | undefined

          try {
            url = getRequestURL(argArray[1]) ?? undefined
          } catch {}

          // open の中で発火する readystatechange から send されても
          // 記録できるように、元の open を呼ぶ前に保持する
          setXHRRequestURL(thisArg, url)

          try {
            // 引数の数を変えずに渡す (async の省略と undefined は意味が違う)
            return Reflect.apply(target, thisArg, argArray)
          } catch (e) {
            setXHRRequestURL(thisArg, prevURL)

            throw e
          }
        },
      })

      const $send = XMLHttpRequest.prototype.send

      XMLHttpRequest.prototype.send = function (body) {
        const seq = ++requestSeq
        let requestURL: URL | null = null
        let commitRecord: (() => void) | null = null

        try {
          const url = xhrRequestURLs.get(this)

          if (url) {
            requestURL = convertURL(url)
            commitRecord = prepareRequestRecord(requestURL, seq, body)
          }
        } catch {}

        const onLoadEnd = () => {
          let parsedJson: unknown = undefined
          let hasParsedJson = false

          const readJson = () => {
            if (!hasParsedJson) {
              hasParsedJson = true
              parsedJson = getXHRJson(this)
            }
            return parsedJson
          }

          try {
            if (this.status === 200 && this.responseURL) {
              const { pathname, search, searchParams } = convertURL(
                this.responseURL
              )

              // GetVodPlaybackResources
              if (pathname.endsWith('/GetVodPlaybackResources')) {
                const titleId = searchParams.get('titleId')

                if (titleId && !playbackUrlsQueue.hit(titleId)) {
                  const playbackUrls = getPlaybackUrls(readJson())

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
                    const catalog = getCatalog(readJson())

                    if (catalog) {
                      catalogQueue.add(entityId, catalog)
                    }
                  }
                }
              }
            }
          } catch {}

          // フォールバック用の登録は送信時の URL で判定する
          // (リダイレクトで videoMaterialType が消えても予告編を除くため)
          try {
            if (
              xhrSendSeqs.get(this) === seq &&
              this.status === 200 &&
              requestURL?.pathname.endsWith('/GetVodPlaybackResources')
            ) {
              const { searchParams } = requestURL

              if (hasParsedJson) {
                const cachedJson = parsedJson
                queueMicrotask(() => {
                  try {
                    addPlaybackResources(searchParams, seq, cachedJson)
                  } catch {}
                })
              } else {
                const isJsonType = this.responseType === 'json'
                const jsonSnapshot = isJsonType
                  ? this.response
                  : this.responseType === '' || this.responseType === 'text'
                    ? this.responseText
                    : undefined

                if (jsonSnapshot !== undefined) {
                  queueMicrotask(() => {
                    try {
                      const json = isJsonType
                        ? jsonSnapshot
                        : JSON.parse(jsonSnapshot as string)
                      addPlaybackResources(searchParams, seq, json)
                    } catch {}
                  })
                }
              }
            }
          } catch {}
        }

        this.addEventListener('loadend', onLoadEnd, { once: true })

        const prevSeq = xhrSendSeqs.get(this)

        try {
          // 同期 XHR では send の中で loadend が呼ばれるため、先に設定する
          xhrSendSeqs.set(this, seq)
        } catch {}

        let result: void

        try {
          result = $send.apply(this, [body])
        } catch (e) {
          this.removeEventListener('loadend', onLoadEnd)

          // 送信されなかったので、前の送信の応答を登録できるように戻す
          try {
            if (prevSeq === undefined) {
              xhrSendSeqs.delete(this)
            } else {
              xhrSendSeqs.set(this, prevSeq)
            }
          } catch {}

          throw e
        }

        // 応答 (onload) を待たずに、送信前に取った値で記録を確定する
        try {
          commitRecord?.()
        } catch {}

        return result
      }
    },

    // 最後の GetVodPlaybackResources の後に要求された trickplay と
    // StartSession が同じ映像を指し、再生中の動画が切り替わったときだけ返す
    getPlaybackInfo() {
      const playbackRequest = lastPlaybackRequest
      const trickplayRequest = lastTrickplayRequest
      const sessionRequest = lastSessionRequest

      if (!playbackRequest) {
        logger.log('fallback', 'no playback request')

        return null
      }

      if (!trickplayRequest || trickplayRequest.seq < playbackRequest.seq) {
        logger.log('fallback', 'no trickplay request after playback request')

        return null
      }

      if (!sessionRequest || sessionRequest.seq < playbackRequest.seq) {
        logger.log('fallback', 'no session request after playback request')

        return null
      }

      const resource = getOwn(
        trickplayResourceQueue.toObject(),
        trickplayRequest.value
      )

      if (!resource || resource.ambiguous) {
        logger.log('fallback', 'unknown trickplay')

        return null
      }

      if (resource.titleId !== playbackRequest.value.titleId) {
        logger.log('fallback', 'trickplay title mismatch')

        return null
      }

      const sessionValues = sessionRequest.value

      if (!sessionValues) {
        logger.log('fallback', 'unreadable session')

        return null
      }

      // 本体の文字列の値と完全に一致する token だけを使う
      const sessionEntries = Object.entries(
        sessionResourceQueue.toObject()
      ).filter(([token]) => sessionValues.includes(token))

      // 長さが無い応答は、trickplay と同じ応答にあった token だけを使う
      if (
        !sessionEntries.length ||
        !sessionEntries.every(
          ([token, entry]) =>
            !entry.ambiguous &&
            isSameVideo(entry, resource) &&
            ((resource.durationMs !== null && entry.durationMs !== null) ||
              unknownDurationPairQueue.has(
                getTrickplaySessionKey(
                  resource.titleId,
                  trickplayRequest.value,
                  token
                )
              ))
        )
      ) {
        logger.log('fallback', 'session mismatch')

        return null
      }

      const { titleId: id, durationMs } = resource
      const catalog =
        getOwn(catalogQueue.toObject(), id) ??
        getOwn(fallbackCatalogQueue.toObject(), id)

      if (!catalog) {
        logger.log('fallback', 'no catalog')

        return null
      }

      const video = getPlayingVideo()
      const videoDuration = video?.duration ?? Number.NaN
      const titleDuration = durationMs === null ? null : durationMs / 1000

      logger.log('fallback', { id, videoDuration, titleDuration })

      // 最後の GetVodPlaybackResources を送信した時点の動画のままなら、
      // まだ前の映像を再生している
      const prevVideo = playbackRequest.value.video

      if (
        video &&
        prevVideo &&
        prevVideo.element.deref() === video &&
        prevVideo.src === video.src
      ) {
        logger.log('fallback', 'video not switched after playback request')

        return null
      }

      // 広告で長くなるのは許容するが、短い・長すぎる・不明は別の映像とみなす
      // (本編の長さが無いときは、短すぎる・不明だけを別の映像とみなす)
      if (!isDurationMatched(videoDuration, titleDuration)) {
        logger.log('fallback', 'duration mismatch')

        return null
      }

      return {
        id,
        // vod-primeVideo.content は fullTitleDurationMs / 1000 を長さに使う
        // 本編の長さが無いときは、照合した動画の長さ (広告を含むことがある) を入れる
        // (content script 側で動画を読み直すと、要素が入れ替わったときに食い違うため)
        // 秒 → ミリ秒 → 秒の往復で浮動小数点の丸め誤差が出るが、vod 側で切り捨てるので影響しない
        playbackUrls: {
          fullTitleDurationMs: durationMs ?? videoDuration * 1000,
        },
        catalog,
      }
    },
  }
}
