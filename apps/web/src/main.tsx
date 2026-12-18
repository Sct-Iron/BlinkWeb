import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { App } from './app/App'
import { queryClient } from './app/queryClient'
import './styles/base.css'
import './styles/app.css'
import './styles/workspace.css'
import './styles/landing.css'
import './styles/auth.css'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('BlinkWeb root element was not found.')
}

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
