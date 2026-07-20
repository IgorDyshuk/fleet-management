import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { AppServicesProvider } from './services/AppServicesProvider.tsx'
import { createAppServices } from './services/createAppServices.ts'

const appServices = createAppServices()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppServicesProvider services={appServices}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </AppServicesProvider>
  </StrictMode>,
)
