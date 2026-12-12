import type { ParsedResult } from '@midra/nco-utils/parse'
import type { VodKey } from '@/types/constants'
import type { VideoChapter } from '@/utils/api/jikkyo/findChapters'
import type { NCOSearcherAutoSearchArgs } from './searcher'
import type { StateFileDetail, StateInfo } from './state'

import { parse } from '@midra/nco-utils/parse'

import { logger } from '@/utils/logger'
import { settings } from '@/utils/settings/extension'
import { sendExtensionMessage } from '@/messaging/extension'

import { NCOverlay } from '.'

export interface PlayingInfo {
  input: string | ParsedResult
  duration: number
  chapters?: VideoChapter[]
  disableParse?: boolean
  disableAdjustJikkyoOffset?: boolean
  isNhkOndemand?: boolean
}

export interface NCOPatcherInit {
  getInfo: (nco: NCOverlay) => Promise<PlayingInfo | null>
  appendCanvas: (video: HTMLVideoElement, canvas: HTMLCanvasElement) => void
  autoSearch?: (
    nco: NCOverlay,
    args: NCOSearcherAutoSearchArgs & StateInfo
  ) => Promise<void>
}

export interface NCOPatcherFunctions {
  getCurrentTime?: () => number
}

export class NCOPatcher {
  readonly #vod
  readonly #init
  readonly #functions

  #tabId: number | null = null
  #video: HTMLVideoElement | null = null
  #nco: NCOverlay | null = null
  #setVideoSeq = 0

  get nco() {
    return this.#nco
  }

  constructor(
    vod: VodKey,
    init: NCOPatcherInit,
    functions?: NCOPatcherFunctions
  ) {
    logger.log('new NCOPatcher()')

    this.#vod = vod
    this.#init = init
    this.#functions = functions
  }

  async dispose() {
    logger.log('NCOPatcher.dispose()')

    this.#setVideoSeq++

    const prevNco = this.#nco
    this.#video = null
    this.#nco = null

    await prevNco?.dispose()
  }

  async setVideo(
    video: HTMLVideoElement,
    fileDetail: StateFileDetail | null = null
  ) {
    if (this.#video === video) return

    logger.log('NCOPatcher.setVideo()')

    const seq = ++this.#setVideoSeq
    this.#video = video

    try {
      if (this.#tabId === null) {
        const tab = await sendExtensionMessage('bg:getCurrentTab', null)

        if (seq !== this.#setVideoSeq) return

        if (tab?.id == null) {
          this.#video = null
          logger.error('NCOPatcher.setVideo(): failed to get current tab id')
          return
        }

        this.#tabId = tab.id
      }

      const prevNco = this.#nco
      this.#nco = null
      await prevNco?.dispose()

      if (seq !== this.#setVideoSeq) return
    } catch (err) {
      if (seq === this.#setVideoSeq) {
        this.#video = null
      }
      throw err
    }

    const nco = new NCOverlay(this.#tabId, this.#video, this.#functions)
    this.#nco = nco

    const initStatePromise = Promise.all([
      nco.state.set('vod', this.#vod),
      nco.state.set('fileDetail', fileDetail),
    ]).catch((err) => {
      logger.error('NCOPatcher.setVideo > initState', err)
    })

    let runSeq = 0

    const isStale = (currentRunSeq: number) =>
      seq !== this.#setVideoSeq ||
      this.#nco !== nco ||
      currentRunSeq !== runSeq

    const loadInfo = async (currentRunSeq: number) => {
      if (isStale(currentRunSeq)) return

      logger.log('NCOPatcher.setVideo > loadInfo()')

      try {
        const info = await this.#init.getInfo(nco)

        if (isStale(currentRunSeq)) return

        let parsed: ParsedResult | undefined

        if (info) {
          const { input } = info

          if (info.disableParse) {
            parsed =
              typeof input === 'string'
                ? {
                    ...parse(''),
                    input: input,
                    title: input,
                    titleStripped: input,
                  }
                : input
          } else {
            parsed = parse(input)
          }
        }

        const rawDuration = info?.duration
        const args: StateInfo = {
          input: parsed ?? '',
          duration:
            rawDuration != null && Number.isFinite(rawDuration)
              ? Math.floor(rawDuration)
              : 0,
          chapters: info?.chapters,
          disableAdjustJikkyoOffset: info?.disableAdjustJikkyoOffset,
          isNhkOndemand: info?.isNhkOndemand,
        }

        if (isStale(currentRunSeq)) return

        await nco.state.set('info', args)

        logger.log('state.info', args)
      } catch (err) {
        logger.error('NCOPatcher.setVideo > loadInfo()', err)
      }
    }

    const autoSearch = async (currentRunSeq: number) => {
      if (isStale(currentRunSeq)) return

      logger.log('NCOPatcher.setVideo > autoSearch()')

      const status = await nco.state.get('status')

      if (isStale(currentRunSeq)) return

      if (status === 'searching' || status === 'loading') {
        return
      }

      await nco.state.set('status', 'searching')

      if (isStale(currentRunSeq)) return

      try {
        const info = await nco.state.get('info')

        if (isStale(currentRunSeq)) return

        const [targets, jikkyoChannelIds, jikkyoIgnoreRerun] =
          await settings.get(
            'autoSearch:targets',
            'autoSearch:jikkyoChannelIds',
            'autoSearch:jikkyoIgnoreRerun'
          )

        if (isStale(currentRunSeq)) return

        const args: (NCOSearcherAutoSearchArgs & StateInfo) | null = {
          input: '',
          duration: 0,
          targets,
          jikkyoChannelIds,
          jikkyoIgnoreRerun,
          ...info,
        }

        // 自動検索
        if (targets.length && args.input && args.duration) {
          if (this.#init.autoSearch) {
            await this.#init.autoSearch(nco, args)
          } else {
            await nco.searcher.autoSearch(args)
          }
        }
      } catch (err) {
        logger.error('NCOPatcher.setVideo > autoSearch()', err)
      }

      if (!isStale(currentRunSeq)) {
        await nco.state.set('status', 'ready')
      }
    }

    let prev: number | null = null

    nco.addEventListener('loadedmetadata', async function () {
      const now = performance.now()
      const isSkip = prev !== null && now - prev < 1000

      prev = now

      if (isSkip) return

      const currentRunSeq = ++runSeq

      await initStatePromise

      if (isStale(currentRunSeq)) return

      await this.clear()

      if (isStale(currentRunSeq)) return

      await loadInfo(currentRunSeq)

      if (isStale(currentRunSeq)) return

      if (await settings.get('autoSearch:manual')) return

      if (isStale(currentRunSeq)) return

      await this.state.remove('status')

      if (isStale(currentRunSeq)) return

      await autoSearch(currentRunSeq)
    })

    nco.addEventListener('reload', async function () {
      const currentRunSeq = ++runSeq

      await initStatePromise

      if (isStale(currentRunSeq)) return

      await this.state.remove('status')
      await this.state.remove('slots', { isAutoLoaded: true })
      await this.state.remove('slotDetails', { isAutoLoaded: true })

      if (isStale(currentRunSeq)) return

      await loadInfo(currentRunSeq)

      if (isStale(currentRunSeq)) return

      await this.state.remove('status')

      if (isStale(currentRunSeq)) return

      await autoSearch(currentRunSeq)
    })

    if (import.meta.env.BROWSER !== 'orion') {
      const intervalMs = 250
      let lastTime = performance.now()

      nco.addEventListener('timeupdate', function () {
        const time = performance.now()
        const delta = time - lastTime

        if (intervalMs < delta) {
          lastTime = time - (delta % intervalMs)

          sendExtensionMessage('bg:timeupdate', {
            id: this.id,
            time: this.renderer.getCurrentTime() * 1000,
          })
        }
      })
    }

    this.#init.appendCanvas(nco.video, nco.canvas)

    await initStatePromise
  }
}
