import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// buttons must never keep keyboard focus, otherwise Space/Enter would "click" them instead of firing show hotkeys
window.addEventListener('mouseup', (e) => {
  const b = (e.target as HTMLElement)?.closest?.('button');
  if (b) setTimeout(() => b.blur(), 0);
});

createRoot(document.getElementById('root')!).render(<App />);
