import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, Mail, MessageCircle, Phone } from 'lucide-react';
import SocialLinks from '@/components/SocialLinks';
import { useContactDetails } from '@/lib/useContactDetails';
import { PUBLIC_FOOTER_COLUMNS } from '@/config/publicNav';
import APP_CONFIG from '@/config/app.config';
import { PublicLogo } from '@/components/public/PublicUI';

type FooterLink = { to?: string; label: string; href?: string; icon?: 'whatsapp' | 'email' | 'phone' };

/**
 * PublicFooter, compact on desktop, accordions on mobile.
 *
 * Four groups (Order · Learn · Company · Support). On a phone each group is a
 * collapsed `<details>` so the footer is a short sign-off instead of a wall of
 * links; on desktop the same four groups are ordinary columns. Nothing was
 * dropped to make room, every destination that was here is still here.
 *
 * Contact is campus-aware: `useContactDetails` reads the public storefront
 * config, so a visitor with a campus chosen sees that campus's WhatsApp number,
 * and a visitor without one sees the global support email or the contact page.
 */
export default function PublicFooter() {
  const year = new Date().getFullYear();
  const contact = useContactDetails();
  const hasDirect = !contact.error && Boolean(contact.email || contact.whatsappUrl || contact.phone);

  const supportLinks: FooterLink[] = [
    ...(hasDirect && contact.whatsappUrl ? [{ label: 'WhatsApp', href: contact.whatsappUrl, icon: 'whatsapp' as const }] : []),
    ...(hasDirect && contact.email ? [{ label: 'Email', href: `mailto:${contact.email}`, icon: 'email' as const }] : []),
    ...(hasDirect && contact.phone ? [{ label: 'Call', href: `tel:${contact.phone.replace(/[^+\d]/g, '')}`, icon: 'phone' as const }] : []),
    { to: '/contact', label: hasDirect ? 'Contact page' : 'Contact the team' },
    { to: '/businesses', label: 'Partnerships' },
  ];

  const groups: { heading: string; links: FooterLink[] }[] = [
    ...PUBLIC_FOOTER_COLUMNS.map((column) => ({ heading: column.heading, links: column.links })),
    { heading: 'Support', links: supportLinks },
  ];

  const renderLink = (link: FooterLink) => {
    const Icon = link.icon === 'whatsapp' ? MessageCircle : link.icon === 'email' ? Mail : link.icon === 'phone' ? Phone : null;
    const className = 'inline-flex items-center gap-1.5 text-beige-soft transition-colors hover:text-[#F2B84B]';
    if (link.href) {
      return (
        <a href={link.href} target={link.icon === 'whatsapp' ? '_blank' : undefined} rel={link.icon === 'whatsapp' ? 'noopener noreferrer' : undefined} className={className}>
          {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" />} {link.label}
        </a>
      );
    }
    return <Link to={link.to as string} className={className}>{link.label}</Link>;
  };

  return (
    <footer className="mt-10 bg-gradient-dark text-beige-soft">
      <div className="mx-auto max-w-6xl px-5 pb-6 pt-9 sm:px-6 lg:px-8">
        <div className="grid gap-6 sm:grid-cols-12 sm:gap-7">
          <div className="sm:col-span-4">
            <PublicLogo onDark />
            <p className="mt-3 max-w-[17rem] text-sm font-semibold leading-snug text-white">
              Food is the entry point. Participation is the point.
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-beige/60">Started at FUTA in Akure.</p>
            {APP_CONFIG.seo.business.profileUrl && (
              <a
                href={APP_CONFIG.seo.business.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-beige-soft transition-colors hover:text-[#F2B84B]"
              >
                Find us on Google <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
            <div className="mt-3 text-beige-soft">
              <SocialLinks links={contact.socialLinks} />
            </div>
          </div>

          {/* Mobile: four accordions, collapsed by default. */}
          <div className="divide-y divide-white/10 border-y border-white/10 sm:hidden">
            {groups.map((group) => (
              <details key={group.heading} className="group py-2.5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-extrabold uppercase tracking-[0.14em] text-white/70">
                  {group.heading}
                  <ChevronDown className="h-4 w-4 shrink-0 text-white/50 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <ul className="mt-2 space-y-2 pb-1 text-sm">
                  {group.links.map((link) => (
                    <li key={`${group.heading}-${link.label}`}>{renderLink(link)}</li>
                  ))}
                </ul>
              </details>
            ))}
          </div>

          {/* Desktop: the same four groups as compact columns. */}
          {groups.map((group) => (
            <nav key={group.heading} aria-label={group.heading} className="hidden sm:col-span-2 sm:block">
              <h2 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-white/50">{group.heading}</h2>
              <ul className="mt-2.5 space-y-2 text-sm">
                {group.links.map((link) => (
                  <li key={`${group.heading}-${link.label}`}>{renderLink(link)}</li>
                ))}
              </ul>
            </nav>
          ))}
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
