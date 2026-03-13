import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import store from './store/index'
import App from './App.jsx'
import './index.css'

// Init socket if already logged in
import { initSocket } from './services/socket'
const token = localStorage.getItem('token')
if (token) initSocket(token)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={store}>
      <App />
    </Provider>
  </StrictMode>,
)
