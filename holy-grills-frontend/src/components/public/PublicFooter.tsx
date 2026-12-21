import { Link } from 'react-router-dom';
import { Mail, Phone, MapPin, MessageCircle, ArrowUpRight } from 'lucide-react';
import APP_CONFIG from '@/config/app.config';
import BrandLogo from '@/components/BrandLogo';
import SocialLinks from '@/components/SocialLinks';
import { useContactDetails } from '@/lib/useContactDetails';
import { PUBLIC_FOOTER_COLUMNS } from '@/config/publicNav';

/**
 * PublicFooter — the visitor footer.
 *
 * The authenticated shell keeps the existing marketing Footer (desktop only,
 * because the floating tab bar owns the bottom of a phone screen). The public
 * state has no tab bar, so this footer renders at every breakpoint and carries
 * the company navigation the brief asks for: Company · Explore · Support ·
 * Connect, then the legal line.
 *
 * Design: the deep brand bed from the app (`bg-gradient-dark`) with a warm glow
 * in the corner, the wordmark, the brand statement as the largest type in the
 * footer, and the contact details as the last column. Getting this right matters
 * more than the note suggests — on a phone this is the only place a visitor can
 * reach "who we are" and "talk to us" without opening the sheet.
 *
 * Contact details come from the backend (`/storefront/config/public` through
 * useContactDetails) — nothing is hardcoded, and when the read is unavailable
 * the column links to /contact instead of printing a placeholder.
 */
export default function PublicFooter() {
  const year = new Date().getFullYear();
  const contact = useContactDetails();
  const hasDirectContact = !contact.error && Boolean(contact.email || contact.phone || contact.whatsappUrl);

  return (
    <footer className="relative mt-12 overflow-hidden bg-gradient-dark text-beige-soft">
      <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/25 blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute -left-20 bottom-0 h-56 w-56 rounded-full bg-accent/10 blur-3xl" aria-hidden="true" />
      <div className="h-1 w-full bg-gradient-to-r from-primary via-accent to-primary/10" aria-hidden="true" />

      <div className="relative max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 pt-12 pb-8">
        <div className="grid grid-cols-2 md:grid-cols-12 gap-y-9 gap-x-6">
          <div className="col-span-2 md:col-span-4">
            <BrandLogo size="footer" variant="lockup" />
            <p className="mt-4 font-heading text-lg font-extrabold leading-snug text-white">
              Food is where it begins.<br />
              <span className="hero-title-gradient">Participation is the point.</span>
            </p>
            <p className="mt-2 max-w-xs text-xs leading-relaxed text-beige/70">
              A student ecosystem built around campus participation. Started at FUTA in Akure.
            </p>
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#F2B84B]">
              {APP_CONFIG.tagline}
            </p>
            <div className="mt-4 text-beige-soft">
              <SocialLinks links={contact.socialLinks} />
            </div>
          </div>

          {PUBLIC_FOOTER_COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading} className="md:col-span-2">
              <h2 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/60">{column.heading}</h2>
              <ul className="mt-3 space-y-2.5 text-sm">
                {column.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className="group inline-flex items-center gap-1 text-beige-soft transition-colors hover:text-[#F2B84B]">
                      {link.label}
                      <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div className="col-span-2 md:col-span-2">
            <h2 className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/60">Connect</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              {!contact.error && contact.email && (
                <li className="flex items-start gap-2">
                  <Mail className="w-4 h-4 text-[#F2B84B] shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={`mailto:${contact.email}`} className="hover:text-[#F2B84B] transition-colors break-words">{contact.email}</a>
                </li>
              )}
              {!contact.error && contact.phone && (
                <li className="flex items-start gap-2">
                  <Phone className="w-4 h-4 text-[#F2B84B] shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`} className="hover:text-[#F2B84B] transition-colors">{contact.phone}</a>
                </li>
              )}
              {!contact.error && contact.whatsappUrl && (
                <li className="flex items-start gap-2">
                  <MessageCircle className="w-4 h-4 text-[#F2B84B] shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="hover:text-[#F2B84B] transition-colors">WhatsApp support</a>
                </li>
              )}
              {!contact.error && contact.address && (
                <li className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-[#F2B84B] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{contact.address}</span>
                </li>
              )}
              {!hasDirectContact && (
                <li>
                  <Link to="/contact" className="inline-flex items-center gap-1 rounded-full border border-white/20 px-3 py-1.5 text-xs font-bold text-white">
                    Contact the team <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-3 border-t border-white/10 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-beige/60">
            © {year} Holy Grills LTD. Holy Grills is a student ecosystem built around campus participation.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <Link to="/terms" className="text-beige hover:text-[#F2B84B] transition-colors">Terms</Link>
            <Link to="/terms" className="text-beige hover:text-[#F2B84B] transition-colors">Privacy</Link>
            <Link to="/track-orders" className="text-beige hover:text-[#F2B84B] transition-colors">Order tracking</Link>
            <Link to="/contact" className="text-beige hover:text-[#F2B84B] transition-colors">Contact</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
