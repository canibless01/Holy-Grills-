import { Link } from 'react-router-dom';
import { Mail, Phone, MapPin, MessageCircle } from 'lucide-react';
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
 * Contact details come from the backend (`/storefront/config/public` through
 * useContactDetails) — nothing is hardcoded, and when the read is unavailable
 * the column links to /contact instead of printing a placeholder.
 */
export default function PublicFooter() {
  const year = new Date().getFullYear();
  const contact = useContactDetails();
  const hasDirectContact = !contact.error && Boolean(contact.email || contact.phone || contact.whatsappUrl);

  return (
    <footer className="bg-gradient-dark text-beige-soft mt-10">
      <div className="max-w-6xl mx-auto px-5 sm:px-6 lg:px-8 pt-12 pb-8">
        <div className="grid grid-cols-2 md:grid-cols-12 gap-y-9 gap-x-6">
          <div className="col-span-2 md:col-span-4">
            <BrandLogo size="footer" variant="lockup" />
            <p className="mt-4 text-sm leading-relaxed text-beige-soft max-w-xs">
              A student ecosystem built around campus participation.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-beige/70 max-w-xs">
              Started at FUTA in Akure. Food is where it begins — participation is the point.
            </p>
            <p className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-[11px] font-bold text-accent">
              {APP_CONFIG.tagline}
            </p>
          </div>

          {PUBLIC_FOOTER_COLUMNS.map((column) => (
            <nav key={column.heading} aria-label={column.heading} className="md:col-span-2">
              <h2 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-white">{column.heading}</h2>
              <ul className="mt-3 space-y-2.5 text-sm">
                {column.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to} className="text-beige-soft hover:text-accent transition-colors">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}

          <div className="col-span-2 md:col-span-2">
            <h2 className="text-[11px] font-extrabold uppercase tracking-[0.14em] text-white">Connect</h2>
            <ul className="mt-3 space-y-2.5 text-sm">
              {!contact.error && contact.email && (
                <li className="flex items-start gap-2">
                  <Mail className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={`mailto:${contact.email}`} className="hover:text-accent transition-colors break-words">{contact.email}</a>
                </li>
              )}
              {!contact.error && contact.phone && (
                <li className="flex items-start gap-2">
                  <Phone className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={`tel:${contact.phone.replace(/[^+\d]/g, '')}`} className="hover:text-accent transition-colors">{contact.phone}</a>
                </li>
              )}
              {!contact.error && contact.whatsappUrl && (
                <li className="flex items-start gap-2">
                  <MessageCircle className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="hover:text-accent transition-colors">WhatsApp support</a>
                </li>
              )}
              {!contact.error && contact.address && (
                <li className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{contact.address}</span>
                </li>
              )}
              {!hasDirectContact && (
                <li>
                  <Link to="/contact" className="hover:text-accent transition-colors">Contact the team →</Link>
                </li>
              )}
            </ul>
            <div className="mt-4 text-beige-soft">
              <SocialLinks links={contact.socialLinks} />
            </div>
          </div>
        </div>

        <div className="mt-10 pt-5 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-beige/70">
            © {year} Holy Grills LTD. Holy Grills is a student ecosystem built around campus participation.
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <Link to="/terms" className="text-beige hover:text-accent transition-colors">Terms</Link>
            <Link to="/terms" className="text-beige hover:text-accent transition-colors">Privacy</Link>
            <Link to="/track-orders" className="text-beige hover:text-accent transition-colors">Order tracking</Link>
            <Link to="/contact" className="text-beige hover:text-accent transition-colors">Contact</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
