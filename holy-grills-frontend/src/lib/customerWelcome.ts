import { msg } from '@/lib/messages';

export function customerWelcomeMessage(template: string, person: { full_name?: string; nickname?: string }) {
  const fullName = (person.full_name || '').trim();
  const nickname = (person.nickname || '').trim();
  const firstName = (fullName || nickname || msg('FE_CUSTOMER_OUTREACH_FRIEND', 'friend')).split(/\s+/)[0];
  const tokens = { first_name: firstName, nickname: nickname || firstName, name: fullName || nickname || firstName };
  return template.replace(/\{\{(first_name|nickname|name)\}\}/g, (_, token: keyof typeof tokens) => tokens[token]);
}
