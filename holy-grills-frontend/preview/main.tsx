import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '../src/index.css';
import PreviewApp from './PreviewApp';
import { PreviewHolyGrillProvider, PreviewCampusProvider } from './contextMocks';

// Same provider order as src/App.tsx, with fixture-backed contexts. Router is
// real: the admin chrome uses Link/useLocation, so it has to be.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <PreviewHolyGrillProvider>
        <PreviewCampusProvider>
          <PreviewApp />
        </PreviewCampusProvider>
      </PreviewHolyGrillProvider>
    </BrowserRouter>
  </StrictMode>,
);
