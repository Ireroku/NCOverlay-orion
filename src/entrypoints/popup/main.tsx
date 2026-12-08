import React from 'react'
import ReactDOM from 'react-dom/client'

import { initializeNcoState } from '@/hooks/useNco'

import App from './App'
import OrionApp from './App.orion'

initializeNcoState().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      {import.meta.env.BROWSER === 'orion' ? <OrionApp /> : <App />}
    </React.StrictMode>
  )
})
