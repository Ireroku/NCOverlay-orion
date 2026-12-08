import { useNcoState } from '@/hooks/useNco'

import { Layout } from '@/components/Layout'

import { DisplayedComments } from './DisplayedComments'
import { MainTabs } from './MainTabs'
import { Settings } from './MainTabs/Settings'
import { PlayingVideo } from './PlayingVideo'

/**
 * Orion 用のポップアップ
 *
 * Orion ではポップアップの大きさをブラウザが決めるため、
 * 固定の幅と高さをやめて画面いっぱいに伸び縮みさせる。
 * それ以外は `App.tsx` と同じ構成に保つ。
 */
function App() {
  const vod = useNcoState('vod')

  const isActive = !!vod

  return (
    <Layout className="flex h-screen w-screen overflow-visible">
      <div className="m-2 flex min-h-0 min-w-0 flex-1 flex-row *:h-full">
        {isActive && (
          <div className="flex min-w-0 flex-1 flex-col border-foreground-200 border-r-1">
            {vod === '_local' && <PlayingVideo />}

            <DisplayedComments />
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {isActive ? (
            <MainTabs />
          ) : (
            <div className="h-full overflow-y-auto">
              <Settings />
            </div>
          )}
        </div>
      </div>
    </Layout>
  )
}

export default App
