import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
// Modern design layer — loads after the layout CSS (imported by App) so it wins
import './modern.css'

/**
 * Scoreboard Display renderer entry point.
 * Placeholder — full implementation in task 21.
 */
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
