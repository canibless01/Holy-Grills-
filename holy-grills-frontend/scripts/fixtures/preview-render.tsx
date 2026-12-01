// The real AdminLayout reads localStorage during render (remembered sidebar
// collapse). Server rendering has no such storage, so provide the two methods
// it touches before anything imports React.
const mem: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => (k in mem ? mem[k] : null),
  setItem: (k: string, v: string) => { mem[k] = String(v); },
  removeItem: (k: string) => { delete mem[k]; },
  clear: () => { for (const k of Object.keys(mem)) delete mem[k]; },
};

import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import PreviewApp from '../../preview/PreviewApp';
import { PreviewHolyGrillProvider, PreviewCampusProvider } from '../../preview/contextMocks';
import { monthlyShareText, AMBASSADORS, WEEK_REPORT } from '../../preview/fixtures';

// The real app wraps these screens in a Router + two providers; so do we, with
// fixture-backed contexts, so the markup here is the markup the panel produces.
const render = (tab: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PreviewHolyGrillProvider>
        <PreviewCampusProvider>
          <PreviewApp initialTab={tab as never} />
        </PreviewCampusProvider>
      </PreviewHolyGrillProvider>
    </MemoryRouter>,
  );

export const html = ['ambassadorreviews', 'ambassadorpromo', 'performance', 'settings']
  .map(render)
  .join('\n');

// The textarea's value is escaped by React SSR, so assert the source text too.
export const monthly = monthlyShareText(AMBASSADORS[0]);
// Nkem scored 0 — the case where a reward block must NOT appear.
export const monthlyNone = monthlyShareText(AMBASSADORS[AMBASSADORS.length - 1]);
export const weekly = WEEK_REPORT.share_text;
