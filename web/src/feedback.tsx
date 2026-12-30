import { createRoot } from 'react-dom/client'
import './style.css'
import './quick/landing.css'
import './quick/feedback.css'
import { Feedback } from './quick/Feedback'

createRoot(document.getElementById('root')!).render(<Feedback />)
