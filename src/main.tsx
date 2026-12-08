import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { initObservability } from '@/app/observability';
import { wireQueryConnectivity } from '@/app/queryClient';
import { startConnectivity } from '@/networks/network/connectivity';

import App from './App';
import './index.css';

initObservability();
// Watch the connection (the top strip, the offline states), and let queries
// follow it: offline they fail at once, and refetch when it comes back.
startConnectivity();
wireQueryConnectivity();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
