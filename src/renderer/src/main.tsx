import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { APP_NAME } from '../../shared/app-config';
import { SecurityGate } from './security/SecurityGate';
import './styles/tokens.css';
import './styles/base.css';

document.title = APP_NAME;

const container = document.getElementById('root');
if (!container) throw new Error('Falta el elemento #root en index.html');

createRoot(container).render(
  <StrictMode>
    <SecurityGate />
  </StrictMode>,
);
