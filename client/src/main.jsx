import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './design-v11.css'
import './cinematic-upgrade.css'
import './show-v16.css'
import './cinema-v17.css'
import './cinematic-image-upgrade.css'
import './cinematic-broadcast-v3.css'
import App from './App.jsx'
import PreviewLab from './PreviewLab.jsx'

const isPreview = window.location.pathname.replace(/\/+$/, '').startsWith('/preview-lab')

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isPreview ? <PreviewLab /> : <App />}
  </StrictMode>,
)
