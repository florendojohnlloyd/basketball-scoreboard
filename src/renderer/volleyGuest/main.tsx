/**
 * Volleyball · Player 2 — the page a phone / tablet opens from the host's QR code
 * (served by main/volleyLinkServer.ts). It joins the host's game right away as Player 2:
 * same first-person court, seen from the other side of the net.
 */
import React from 'react'
import { createRoot } from 'react-dom/client'
import { LoginVolley } from '../controlPanel/components/LoginVolley'
import '../controlPanel/components/LoginScreen.css'
import './volley-guest.css'

const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`

function GuestApp(): React.ReactElement {
  return (
    <div className="vg-page">
      <section className="login-hero sport-volleyball vg-court">
        <LoginVolley guestUrl={wsUrl} />
      </section>
    </div>
  )
}

const root = document.getElementById('root')
// no StrictMode: the game keeps one live WebSocket for the whole page
if (root) createRoot(root).render(<GuestApp />)
