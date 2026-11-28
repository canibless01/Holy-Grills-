export type Target = { id: string; title: string; target: number; direction: 'higher'|'lower'; unit: string; tolerance: number; cadence?:'daily'|'weekly'; tracking_only?:boolean; evidence_required: boolean };
/** Habit targets are one tap a day; these keys are the ones that are habits. */
export type HabitTargets = Record<string, 'habit'>;
export type ContentItem = { id: string; title: string; channel: string; publish_date: string; caption: string; asset_url: string; status: string };
export type Entry = { id: string; member_id: string; version: number; status: string; daily_results: Record<string,Record<string,{actual:number|string;evidence:string}>>; daily_scores?:Record<string,Record<string,{status:string;attainment:number|null;target_met:boolean|null}>>; targets: Target[]; results: Record<string,{actual: number|string; evidence: string}>; narrative: Record<string,string>; content: ContentItem[]; feedback: string; scores: Record<string,{status:string;attainment:number|null;target_met:boolean|null}> };
export type Responsibility = { id:string; name:string; description:string; targets:Target[]; daily_targets?:HabitTargets; reviewer_by_default?:boolean; version:number; active:boolean };
export type Member = { id:string; profile_id:string; name:string; responsibility_id:string; active:boolean; can_review:boolean; version:number };
export type Rule = { id?:string; title:string; body:string; responsibility_id:string|null; weekdays:number[]; minute_of_day:number; outstanding_only:boolean; enabled:boolean; version?:number };
export type TeamData = { actor_id:string; campus_id:string; member_id:string|null; admin:boolean; reviewer:boolean; week:null|{id:string;week_start:string;period_start:string;period_end:string;due_at:string;meeting_at:string;reopened_until:string|null;version:number;coverage_target:number}; settings:{due_weekday:number;due_minute:number;digest_enabled:boolean;digest_minute:number;coverage_target:number;version:number;escalation_minute?:number;escalation_enabled?:boolean}; responsibilities:Responsibility[]; members:Member[]; entries:Entry[]; rules:Rule[]; logs:any[]; audit:any[] };

/** A row of the week's scoreboard: what is done, and the streak behind it. */
export type ScoreRow = {
  member_id: string; name: string; responsibility: string; status: string;
  total: number; done_this_week: number; submitted: boolean;
  /** Habit targets this person is meant to tick each day. */
  habit_targets: string[];
  /** Days of this week that have at least one tick. */
  checked: string[];
  /** Consecutive closed weeks delivered on or before the deadline (max 12). */
  on_time_weeks: number; nudged_today: boolean;
};
export type Scoreboard = {
  campus_id: string; week_id: string; week_start: string; due_at: string | null;
  /** Monday up to today: the days a reviewer can actually read. */
  days: string[];
  reviewer: boolean; member_id: string | null; rows: ScoreRow[];
};
