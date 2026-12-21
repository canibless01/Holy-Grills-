import { Link } from 'react-router-dom';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import APP_CONFIG from '@/config/app.config';
import SocialLinks from '@/components/SocialLinks';
import { useContactDetails } from '@/lib/useContactDetails';
import { PUBLIC_FOOTER_COLUMNS } from '@/config/publicNav';
import { PublicLogo } from '@/components/public/PublicUI';

/**
 * PublicFooter — compact by design.
 *
 * The first version published every public page in the footer and became a sitemap
 * rather than a sign-off. This one carries three short groups (Order · Learn ·
 * Company), the campus support details the backend already exposes, and the legal
 * line. Everything else is reachable from Explore.
 *
 * Contact is campus-aware: `useContactDetails` reads the public storefront config,
 * so a visitor with a campus chosen sees that campus's WhatsApp number, and a
 * visitor without one sees the global support email or the contact page.
 */
export default function PublicFooter() {
  const year = new Date().getFullYear();
  const contact = useContactDetails();
  const hasDirect = !contact.error && Boolean(contact.email || contact.whatsappUrl || contact.phone);

  return (
    <footer className="mt-10 bg-gradient-dark text-beige-soft">
      <div className="mx-auto max-w-6xl px-5 pb-6 pt-9 sm:px-6 lg:px-8">
        <div className="grid gap-7 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <PublicLogo onDark />
            <p className="mt-3 max-w-[16rem] text-sm font-semibold leading-snug text-white">
              Food is where it begins. Participation is the point.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-beige/60">Started at FUTA in Akure.</p>
            <p className="mt-3 inline-flex rounded-full border border-white/15 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#F2B84B]">
              {APP_CONFIG.tagline}
            </p>
            <div className="mt-3 text-beige-soft">
              <SocialLinks links={contact.socialLinks} />
            </div>
          </div>

          {PUBLIC_FOOTER_COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading} className="sm:col-span-2">
              <h2 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/50">{column.heading}</h2>
              <ul className="mt-2.5 space-y-2 text-sm">
                {column.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className="text-beige-soft transition-colors hover:text-[#F2B84B]">{link.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div className="sm:col-span-2">
            <h2 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/50">Support</h2>
            <ul className="mt-2.5 space-y-2 text-sm">
              {hasDirect && contact.whatsappUrl && (
                <li>
                  <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-beige-soft hover:text-[#F2B84B]">
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> WhatsApp
                  </a>
                </li>
              )}
              {hasDirect && contact.email && (
                <li>
                  <a href={`mailto:${contact.email}`} className="inline-flex items-center gap-1.5 break-all text-beige-soft hover:text-[#F2B84B]">
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Email
                  </a>
                </li>
              )}
              {hasDirect && contact.phone && (
                <li>
                  <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`} className="inline-flex items-center gap-1.5 text-beige-soft hover:text-[#F2B84B]">
                    <Phone className="h-3.5 w-3.5" aria-hidden="true" /> Call
                  </a>
                </li>
              )}
              <li>
                <Link to="/contact" className="text-beige-soft hover:text-[#F2B84B]">
                  {hasDirect ? 'Contact page' : 'Contact the team'}
                </Link>
              </li>
              <li>
                <Link to="/businesses" className="text-beige-soft hover:text-[#F2B84B]">Partnerships</Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-7 flex flex-col gap-2 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[11px] text-beige/50">
            © {year} Holy Grills LTD · Support answers are campus-specific; general enquiries reach the same team.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
            <Link to="/terms" className="text-beige/70 hover:text-[#F2B84B]">Terms</Link>
            <Link to="/terms" className="text-beige/70 hover:text-[#F2B84B]">Privacy</Link>
            <Link to="/track-orders" className="text-beige/70 hover:text-[#F2B84B]">Order tracking</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
