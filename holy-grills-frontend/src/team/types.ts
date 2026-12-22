export type Target = { id: string; title: string; target: number; direction: 'higher'|'lower'; unit: string; tolerance: number; cadence?:'daily'|'weekly'; tracking_only?:boolean; evidence_required: boolean };
/** Tick targets: {"<target id>": {days, per_day, makeup_days, proof_days}}. */
export type TickSpec = { days: number[]; per_day?: number; makeup_days?: number; proof_days?: number };
export type TickTargets = Record<string, TickSpec>;

/** One tick target, as the scoreboard reports it for a person and a week. */
export type TickTarget = {
  target_id: string; title: string;
  /** Ticks a day needs before it counts. */
  need: number;
  /** How many days after a miss it can still be recorded. */
  makeup_days: number;
  /** How many ticks this week need a screenshot. */
  proof_days: number;
  /** {YYYY-MM-DD: count} for every day of the week up to today. */
  counts: Record<string, number>;
  /** Days this week expected a tick and did not get one. */
  missed: string[];
  /** Whether today is an expected day for this target. */
  today: boolean;
  today_count: number;
  evidence_days: string[];
  late_days?: string[];
  /** ISO day → the member's own one-line reason, for late days. */
  late_notes?: Record<string, string>;
  /** ISO day → whether they told a teammate / their team lead. */
  told_days?: Record<string, { teammate: boolean | null; lead: boolean | null }>;
  /** Ticks expected so far this week (weekdays that have passed). */
  expected?: number;
};
export type ContentItem = { id: string; title: string; channel: string; publish_date: string; caption: string; asset_url: string; status: string };
export type Entry = { id: string; member_id: string; version: number; status: string; daily_results: Record<string,Record<string,{actual:number|string;evidence:string}>>; daily_scores?:Record<string,Record<string,{status:string;attainment:number|null;target_met:boolean|null}>>; targets: Target[]; results: Record<string,{actual: number|string; evidence: string}>; narrative: Record<string,string>; content: ContentItem[]; feedback: string; scores: Record<string,{status:string;attainment:number|null;target_met:boolean|null}> };
export type Responsibility = { id:string; name:string; description:string; targets:Target[]; daily_targets?:TickTargets; reviewer_by_default?:boolean; version:number; active:boolean };
export type Member = { id:string; profile_id:string; name:string; responsibility_id:string; active:boolean; can_review:boolean; version:number };
export type Rule = { id?:string; title:string; body:string; responsibility_id:string|null; weekdays:number[]; minute_of_day:number; outstanding_only:boolean; enabled:boolean; version?:number };
export type TeamData = { actor_id:string; campus_id:string; member_id:string|null; admin:boolean; reviewer:boolean; week:null|{id:string;week_start:string;period_start:string;period_end:string;due_at:string;meeting_at:string;reopened_until:string|null;version:number;coverage_target:number}; settings:{due_weekday:number;due_minute:number;digest_enabled:boolean;digest_minute:number;coverage_target:number;version:number;escalation_minute?:number;escalation_enabled?:boolean}; responsibilities:Responsibility[]; members:Member[]; entries:Entry[]; rules:Rule[]; logs:any[]; audit:any[] };

/** A row of the week's scoreboard: what is done, and the streak behind it. */
export type ScoreRow = {
  member_id: string; name: string; responsibility: string; status: string;
  total: number; done_this_week: number; submitted: boolean;
  /** The tick targets this person answers by tapping, with their days. */
  ticks: TickTarget[];
  /** Consecutive closed weeks delivered on or before the deadline (max 12). */
  on_time_weeks: number;
  /** Days this week actually settled — the month-level reading. */
  checkins?: number; nudged_today: boolean;
};
export type Scoreboard = {
  campus_id: string; week_id: string; week_start: string; due_at: string | null;
  /** Monday up to today: the days a reviewer can actually read. */
  days: string[];
  /** Today in Lagos — the day the server counts against. */
  today: string;
  reviewer: boolean; member_id: string | null; rows: ScoreRow[];
};
