import type { ExtensionMessenger } from '@webext-core/messaging'
import type { WindowMessenger } from '@webext-core/messaging/page'
import type { ProtocolMap, Service } from '.'

import { get } from '@/utils/get'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

export function registerProxy<S extends Service>(
  name: string,
  service: S,
  onMessage: (
    | ExtensionMessenger<ProtocolMap>
    | WindowMessenger<ProtocolMap>
  )['onMessage']
) {
  const messageKey = `proxy-service:${name}`

  return onMessage(messageKey, ({ data }) => {
    const paths = data.paths

    if (paths.some((p) => FORBIDDEN_KEYS.has(p))) {
      return
    }

    const parent =
      paths.length > 1 ? get<any>(service, paths.slice(0, -1)) : service
    const target = paths.length > 0 ? get<any>(service, paths) : service

    if (typeof target === 'function') {
      // @ts-expect-error
      const method = service.__proxy ? target : target.bind(parent)

      return Promise.resolve(method(...data.args))
    }
  })
}
