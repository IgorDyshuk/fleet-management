import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { AuthProvider } from './auth/AuthProvider.tsx'
import { readRuntimeConfig } from './config/runtime.ts'
import { AppServicesProvider } from './services/AppServicesProvider.tsx'
import { createAppServices } from './services/createAppServices.ts'

const runtimeConfig = readRuntimeConfig()
const appServices = createAppServices(runtimeConfig)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppServicesProvider services={appServices}>
      <AuthProvider>
        <App apiMode={runtimeConfig.apiMode} />
      </AuthProvider>
    </AppServicesProvider>
  </StrictMode>,
)
