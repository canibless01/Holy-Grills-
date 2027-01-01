import { apiClient } from '@/lib/apiClient';
import type { Scoreboard, TeamData } from './types';
export const teamApi = {
 snapshot: (week?:string):Promise<TeamData> => apiClient.get('/team',week ? {week}:undefined),
 save: (action:string, data:Record<string,unknown>, requestId:string) => apiClient.post('/team/'+action,{...data,request_id:requestId}),
 /** Who has finished this week, who has not, and their on-time streak. */
 scoreboard: (week?:string):Promise<Scoreboard> => apiClient.get('/team/scoreboard',week ? {week}:undefined),
 /** One reminder per member per day; the server enforces the limit. */
 nudge: (memberId:string, requestId:string) => apiClient.post('/team/nudge',{member_id:memberId,request_id:requestId}),
 /** One reminder about one empty day; its own daily limit, separate from `nudge`. */
 nudgeDay: (memberId:string, day:string, requestId:string) => apiClient.post('/team/nudge_day',{member_id:memberId,day,request_id:requestId}),
  /** Tick or untick one day for a habit target, against the entry's own version. */
  checkin: (values:{target_id:string;day:string;done:boolean;version:number;note?:string;
    told_teammate?:boolean|null;told_lead?:boolean|null;evidence?:string}, requestId:string):Promise<unknown> =>
    apiClient.post('/team/checkin',{...values,request_id:requestId}),
  /** The member's own daily alarm — one a day, at a time they choose. */
  alarm: () => apiClient.get('/team/alarm'),
  saveAlarm: (values:{minute_of_day:number;days:number[];enabled:boolean;label?:string;version?:number}) =>
    apiClient.post('/team/alarm', values),
  /** How far back a missed day can still be recorded. A team setting, not a constant. */
  setCatchUp: (days:number, version:number, requestId:string):Promise<unknown> =>
    apiClient.post('/team/catch_up',{catch_up_days:days,version,request_id:requestId}),
};
export const watDate = (raw = new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).format(raw);
export function monday(raw = watDate()) { const d=new Date(raw+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10); }
export function shiftWeek(raw:string,days:number) {const d=new Date(raw+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export const prettyDate = (raw:string) => new Intl.DateTimeFormat('en-NG',{timeZone:'Africa/Lagos',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(raw));
export const clock = (n:number) => `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
export const minute = (s:string) => Number(s.split(':')[0])*60+Number(s.split(':')[1]);
export const localDateTime = (raw:string) => new Date(new Date(raw).getTime()+3600000).toISOString().slice(0,16);
export const utcDateTime = (raw:string) => raw ? new Date(raw+':00+01:00').toISOString() : null;
