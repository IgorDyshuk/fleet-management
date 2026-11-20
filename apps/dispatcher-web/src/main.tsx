import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { readRuntimeConfig } from './config/runtime';

const runtimeConfig = readRuntimeConfig();
createRoot(document.getElementById('root')!).render(
  <StrictMode><App apiMode={runtimeConfig.apiMode} /></StrictMode>,
);
