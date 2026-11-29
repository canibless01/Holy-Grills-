import { HelpCircle } from 'lucide-react';
import { msg } from '@/lib/messages';

/**
 * "What am I looking at?" on every page, collapsed until asked for.
 *
 * The workspace grew enough screens that a new member can land on one and not
 * know what it wants from them. Each tab passes what it is FOR and what to do
 * FIRST, in that order, in plain words — the same two things a person standing
 * beside them would say. Collapsed by default so it never pushes the work down
 * the page, and a real <details> so it works without JavaScript.
 */
export type HelpCopy = { title: string; what: string; first: string };

const HELP: Record<string, HelpCopy> = {
  dash: {
    title: msg('FE_TEAM_HELP_DASH_T', 'Dashboard — where you are today'),
    what: msg('FE_TEAM_HELP_DASH_W', 'One glance at your own line for the week, and how the rest of the team is doing. Nothing here needs filling in.'),
    first: msg('FE_TEAM_HELP_DASH_F', 'Start with your own card: it tells you the one next thing to do. If the week is not open yet, an administrator opens it.'),
  },
  mine: {
    title: msg('FE_TEAM_HELP_MINE_T', 'My week — your work, and your reasons'),
    what: msg('FE_TEAM_HELP_MINE_W', 'Your targets for this week. Tick the days you did the daily work, put the number in for the weekly ones, and attach proof where it is asked for.'),
    first: msg('FE_TEAM_HELP_MINE_F', 'Tick today first — it is one tap. A day you missed can still be recorded, with a short reason, inside the catch-up window.'),
  },
  team: {
    title: msg('FE_TEAM_HELP_TEAM_T', 'Team — everyone, day by day'),
    what: msg('FE_TEAM_HELP_TEAM_W', 'Every member and every day of this week in one place. Lagging is visible on purpose: it is how the team keeps itself honest, not a scoreboard for punishment.'),
    first: msg('FE_TEAM_HELP_TEAM_F', 'Scan for amber squares — those are missed days. Reviewers can chase a single day; anyone can open a member to read their work.'),
  },
  content: {
    title: msg('FE_TEAM_HELP_CONTENT_T', 'Content readiness — next week, before it starts'),
    what: msg('FE_TEAM_HELP_CONTENT_W', 'Everything planned for next week: the designs, the captions, the channel and the day. This is what the Thursday call reviews together.'),
    first: msg('FE_TEAM_HELP_CONTENT_F', 'Add what you are preparing, and mark it ready when the image is attached. Do not wait for Thursday to add it.'),
  },
  log: {
    title: msg('FE_TEAM_HELP_LOG_T', 'Team log — decisions and things that broke'),
    what: msg('FE_TEAM_HELP_LOG_W', 'A shared record of decisions, meetings and incidents, so the same conversation does not happen three times.'),
    first: msg('FE_TEAM_HELP_LOG_F', 'Add an entry when something is decided or breaks. Keep customer details and personal matters out of it.'),
  },
  review: {
    title: msg('FE_TEAM_HELP_REVIEW_T', 'Review queue — what is waiting on you'),
    what: msg('FE_TEAM_HELP_REVIEW_W', 'Only the updates that have been submitted and not yet decided. This is the list a reviewer works down.'),
    first: msg('FE_TEAM_HELP_REVIEW_F', 'Open an update, read the numbers, the proof and the reasons for any late day, then approve it or ask for a change.'),
  },
  manage: {
    title: msg('FE_TEAM_HELP_MANAGE_T', 'Manage the team — the rules behind the screens'),
    what: msg('FE_TEAM_HELP_MANAGE_W', 'People and their responsibilities, the targets that come with each role, the reminder rhythm, and how far back a missed day can still be recorded.'),
    first: msg('FE_TEAM_HELP_MANAGE_F', 'Set a target to “Daily log” to turn it into a tap for the member. Change the review day and time under Workspace rhythm.'),
  },
};

export default function PageHelp({ tab }: { tab: string }) {
  const copy = HELP[tab];
  if (!copy) return null;
  return (
    <details className="group rounded-2xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11px] font-extrabold text-muted-foreground">
        <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {msg('FE_TEAM_HELP_WHAT_IS_THIS', 'What is this page?')}
        <span className="ml-auto text-[10px] font-bold text-primary group-open:hidden">{msg('FE_TEAM_HELP_SHOW', 'Show')}</span>
        <span className="ml-auto hidden text-[10px] font-bold text-primary group-open:inline">{msg('FE_TEAM_HELP_HIDE', 'Hide')}</span>
      </summary>
      <div className="space-y-2 border-t border-border px-3 py-2.5">
        <p className="text-[11px] font-extrabold">{copy.title}</p>
        <p className="text-[11px] leading-snug text-muted-foreground">{copy.what}</p>
        <p className="text-[11px] leading-snug">
          <span className="font-extrabold">{msg('FE_TEAM_HELP_FIRST', 'Start here:')} </span>
          <span className="text-muted-foreground">{copy.first}</span>
        </p>
      </div>
    </details>
  );
}
