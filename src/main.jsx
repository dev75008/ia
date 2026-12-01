import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import { initCloudflareWebAnalytics } from './lib/analytics.js'
import './styles.css'

initCloudflareWebAnalytics()

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
