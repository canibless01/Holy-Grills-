import { renderToStaticMarkup } from 'react-dom/server';
import PreviewApp from '../../preview/PreviewApp';
import { monthlyShareText, AMBASSADORS, WEEK_REPORT } from '../../preview/fixtures';

const tabs = ['reviews', 'report', 'costs'];
export const html = tabs.map(t => renderToStaticMarkup(<PreviewApp initialTab={t as any} />)).join('\n');
// The textarea's value is escaped by React SSR, so assert the source text too.
export const monthly = monthlyShareText(AMBASSADORS[0]);
export const weekly = WEEK_REPORT.share_text;
