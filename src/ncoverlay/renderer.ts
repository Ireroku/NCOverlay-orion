import type * as ThreadsV1 from '@midra/nco-utils/types/api/niconico/threads/v1'
import type { BaseOptions } from '@xpadev-net/niconicomments'
import type { SettingItems } from '@/types/storage'
import type { NCOPatcherFunctions } from './patcher'

import NiconiComments from '@xpadev-net/niconicomments'

import { logger } from '@/utils/logger'
import { getObjectFitRect } from '@/utils/dom/getObjectFitRect'
import { sendExtensionMessage } from '@/messaging/extension'

interface NiconiCommentsOptions
  extends Partial<Omit<BaseOptions, 'mode' | 'format'>> {}

/**
 * NCOverlayの描画担当
 */
export class NCORenderer {
  #video: HTMLVideoElement
  #canvas: HTMLCanvasElement
  #disposed = false
  #waiting = false

  #niconicomments: NiconiComments | null = null
  #threads: ThreadsV1.Thread[] | null = null
  #options: NiconiCommentsOptions | null = null

  #offset: number = 0
  #startTimestamp: number = 0
  #startTime: number = 0
  #startTimeVpos: number = 0
  #playbackRate: number = 1

  #intervalMs: number = 1000 / 60
  #frameId: number = 0
  #lastFrameTime: number = 0
  #captureTimerId: ReturnType<typeof setTimeout> | null = null
  #captureResolve:
    | ((result: { format: 'jpeg' | 'png'; data?: number[] }) => void)
    | null = null
  #captureFormat: SettingItems['capture:format'] = 'png'

  getCurrentTime: () => number

  get video() {
    return this.#video
  }
  get canvas() {
    return this.#canvas
  }

  constructor(
    video: HTMLVideoElement,
    { getCurrentTime }: NCOPatcherFunctions = {}
  ) {
    this.#video = video
    this.#video.classList.add('NCOverlay-Video')

    this.#canvas = this.#createCanvas()

    this.getCurrentTime = getCurrentTime ?? (() => this.#video.currentTime)
  }

  #createCanvas() {
    const canvas = document.createElement('canvas')
    canvas.classList.add('NCOverlay-Canvas')
    canvas.width = 1920
    canvas.height = 1080

    return canvas
  }

  #replaceCanvas(canvas: HTMLCanvasElement) {
    const prevCanvas = this.#canvas

    canvas.className = prevCanvas.className
    canvas.style.cssText = prevCanvas.style.cssText

    if (prevCanvas.parentNode) {
      prevCanvas.replaceWith(canvas)
    }

    // WebKit (特にiPadOS) でCanvasバッキングストアを即時解放する
    prevCanvas.width = 0
    prevCanvas.height = 0

    this.#canvas = canvas
  }

  dispose() {
    if (this.#disposed) return

    this.#disposed = true

    if (this.#captureTimerId !== null) {
      clearTimeout(this.#captureTimerId)
      this.#captureTimerId = null
      document.body.classList.remove('NCOverlay-Capture')
      this.#captureResolve?.({ format: this.#captureFormat, data: undefined })
      this.#captureResolve = null
    }

    this.clear()

    this.#options = null

    this.#canvas.width = 0
    this.#canvas.height = 0
    this.#canvas.remove()

    this.#video.classList.remove('NCOverlay-Video')
  }

  clear() {
    this.stop()

    this.#niconicomments?.clear()
    this.#niconicomments?.destroy()
    this.#niconicomments = null
    this.#threads = null

    this.#waiting = false
    this.#offset = 0
    this.#startTimestamp = 0
    this.#startTime = 0
    this.#startTimeVpos = 0
    this.#playbackRate = 1

    document.body.classList.remove('NCOverlay-Capture')
  }

  /**
   * @description `reload()` 必須
   */
  setThreads(threads: ThreadsV1.Thread[] | null) {
    if (this.#disposed) return

    this.#threads = threads
  }

  /**
   * @description `reload()` 必須
   */
  setOptions(options: NiconiCommentsOptions | null) {
    if (this.#disposed) return

    this.#options = options
  }

  setOffset(offset: number) {
    if (this.#disposed) return

    if (this.#offset !== offset) {
      this.#offset = offset
      this.#startTimeVpos = Math.max((this.#startTime - this.#offset) * 100, 0)

      if (!this.#frameId) {
        this.render()
      }
    }
  }

  /**
   * @param fps 1以上 or 0 (無制限)
   */
  setFps(fps: number) {
    this.#intervalMs = 0 < fps ? 1000 / fps : 0
  }

  /**
   * @param opacity 0 ~ 1
   */
  setOpacity(opacity: number) {
    if (this.#disposed) return

    this.#canvas.style.opacity = opacity.toString()
  }

  setWaiting(waiting: boolean) {
    if (this.#disposed) return

    this.#waiting = waiting

    if (waiting) {
      this.stop()
    }
  }

  updateTime() {
    this.#startTimestamp = performance.now()
    this.#startTime = this.getCurrentTime()
    this.#startTimeVpos = Math.max((this.#startTime - this.#offset) * 100, 0)
    this.#playbackRate = this.#video.playbackRate
  }

  reload() {
    if (this.#disposed) return

    this.#stopRequestAnimationFrame()

    this.#niconicomments?.clear()
    this.#niconicomments?.destroy()
    this.#niconicomments = null

    if (this.#threads) {
      this.#replaceCanvas(this.#createCanvas())

      this.#niconicomments = new NiconiComments(this.#canvas, this.#threads, {
        mode: 'html5',
        format: 'v1',
        ...this.#options,
      })

      this.rerender()

      if (
        !this.#waiting &&
        !this.#video.paused &&
        !this.#video.ended &&
        !document.hidden
      ) {
        this.start()
      }
    }
  }

  render() {
    if (this.#disposed || !this.#niconicomments) return

    const vpos =
      this.#startTimeVpos +
      ((performance.now() - this.#startTimestamp) * this.#playbackRate) / 10

    this.#niconicomments.drawCanvas(vpos)
  }

  rerender() {
    if (this.#disposed || !this.#niconicomments) return

    this.updateTime()
    this.render()
  }

  start() {
    this.#stopRequestAnimationFrame()

    if (
      this.#disposed ||
      this.#waiting ||
      !this.#niconicomments ||
      this.#video.paused ||
      this.#video.ended ||
      document.hidden
    ) {
      return
    }

    this.updateTime()

    this.#startRequestAnimationFrame()
  }

  stop() {
    this.#stopRequestAnimationFrame()
  }

  #startRequestAnimationFrame() {
    this.#frameId = requestAnimationFrame(this.#animationFrameCallback)
  }

  #stopRequestAnimationFrame() {
    if (this.#frameId) {
      cancelAnimationFrame(this.#frameId)

      this.#frameId = 0
    }
  }

  #animationFrameCallback = (time: number) => {
    if (
      this.#disposed ||
      this.#waiting ||
      !this.#niconicomments ||
      this.#video.paused ||
      this.#video.ended ||
      document.hidden
    ) {
      this.#frameId = 0
      return
    }

    if (this.#intervalMs) {
      const delta = time - this.#lastFrameTime

      if (this.#intervalMs < delta) {
        this.#lastFrameTime = time - (delta % this.#intervalMs)

        this.render()
      }
    } else {
      this.render()
    }

    this.#startRequestAnimationFrame()
  }

  /**
   * スクリーンショット
   */
  async capture(format: SettingItems['capture:format']) {
    if (this.#disposed) {
      return { format, data: undefined }
    }

    if (this.#captureTimerId !== null) {
      clearTimeout(this.#captureTimerId)
      this.#captureTimerId = null
      this.#captureResolve?.({ format: this.#captureFormat, data: undefined })
      this.#captureResolve = null
    }

    document.body.classList.add('NCOverlay-Capture')

    return new Promise<{
      format: 'jpeg' | 'png'
      data?: number[]
    }>((resolve) => {
      this.#captureFormat = format
      this.#captureResolve = resolve

      this.#captureTimerId = setTimeout(async () => {
        this.#captureTimerId = null
        this.#captureResolve = null

        let data: number[] | undefined

        if (!this.#disposed) {
          try {
            data = await sendExtensionMessage('bg:captureTab', {
              rect: getObjectFitRect(true, this.#canvas, 1920, 1080),
              scale: window.devicePixelRatio,
              format,
            })
          } catch (err) {
            logger.error('capture', err)
          }
        }

        document.body.classList.remove('NCOverlay-Capture')

        resolve({ format, data })
      }, 100)
    })
  }
}
