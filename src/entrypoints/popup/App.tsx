import { cn } from '@heroui/react'

import { webext } from '@/utils/webext'
import { useNcoState } from '@/hooks/useNco'

import { Layout } from '@/components/Layout'

import { DisplayedComments } from './DisplayedComments'
import { MainTabs } from './MainTabs'
import { Settings } from './MainTabs/Settings'
import { PlayingVideo } from './PlayingVideo'

function App() {
  const vod = useNcoState('vod')

  const isActive = !!vod

  return (
    <Layout
      className={cn(
        'overflow-visible',
        webext.isOrion && 'flex h-screen w-screen'
      )}
    >
      <div
        className={cn(
          'flex flex-row *:h-full',
          webext.isOrion ? 'm-2 min-h-0 min-w-0 flex-1' : 'w-fit'
        )}
        style={
          webext.isOrion
            ? undefined
            : {
                height: isActive ? 585 : 508,
              }
        }
      >
        {isActive && (
          <div
            className={cn(
              'flex flex-col border-foreground-200 border-r-1',
              webext.isOrion ? 'min-w-0 flex-1' : 'w-107'
            )}
          >
            {vod === '_local' && <PlayingVideo />}

            <DisplayedComments />
          </div>
        )}

        <div
          className={cn(
            'flex flex-col',
            webext.isOrion ? 'min-w-0 flex-1' : 'w-93'
          )}
        >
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
