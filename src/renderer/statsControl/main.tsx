import React from 'react'
import { createRoot } from 'react-dom/client'
import { StatsControlApp } from './StatsControlApp'
import './stats-control.css'

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <React.StrictMode>
      <StatsControlApp />
    </React.StrictMode>
  )
}
