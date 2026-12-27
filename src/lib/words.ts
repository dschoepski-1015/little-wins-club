import type { Celebration, Challenge, Color, Frequency, GoalType } from './types'

export const COLORS: Record<Color, { deep: string; soft: string; name: string }> = {
  lavender: { deep: '#8f70d6', soft: '#e6dcfa', name: 'Lavender' },
  peach: { deep: '#e9824e', soft: '#ffe0cd', name: 'Peach' },
  sage: { deep: '#6c9a60', soft: '#dcead4', name: 'Sage' },
  butter: { deep: '#cf9c16', soft: '#fbecbd', name: 'Butter' },
  pink: { deep: '#dc6690', soft: '#fcdbe5', name: 'Pink' },
}

export const GOALS: Record<GoalType, { label: string; unit: string; frequency: Frequency[]; target: number; counts: string; max?: number }> = {
  workout_minutes: { label: 'Workout minutes', unit: 'minutes', frequency: ['weekly', 'daily'], target: 120, counts: 'Minutes from every activity you log.' },
  gym_sessions: { label: 'Gym sessions', unit: 'sessions', frequency: ['weekly'], target: 3, counts: 'Any activity you mark “at the gym”.' },
  steps: { label: 'Steps', unit: 'steps', frequency: ['daily', 'weekly'], target: 7000, counts: 'Your step total for the day. Steps on a walk are part of that total, never added twice.' },
  strength_sessions: { label: 'Strength sessions', unit: 'sessions', frequency: ['weekly'], target: 2, counts: 'Strength training sessions.' },
  cardio_minutes: { label: 'Cardio minutes', unit: 'minutes', frequency: ['weekly', 'daily'], target: 60, counts: 'Minutes from cardio, running, cycling and hiking.' },
  walking_sessions: { label: 'Walks', unit: 'walks', frequency: ['weekly'], target: 4, counts: 'Each walk you log.' },
  walking_days: { label: 'Walking days', unit: 'days', frequency: ['weekly'], target: 5, max: 7, counts: 'Days with at least one walk.' },
  active_days: { label: 'Active days', unit: 'days', frequency: ['weekly'], target: 4, max: 7, counts: 'Days with any activity logged. Steps alone don’t count.' },
  custom: { label: 'Something else', unit: 'times', frequency: ['weekly', 'daily'], target: 3, counts: 'You add to this one yourself, with a tap.' },
}

export const ACTIVITIES: Record<string, { label: string; emoji: string }> = {
  walking: { label: 'Walking', emoji: '🚶' }, strength: { label: 'Strength', emoji: '💪' }, running: { label: 'Running', emoji: '👟' },
  cycling: { label: 'Cycling', emoji: '🚲' }, cardio: { label: 'Cardio', emoji: '💓' }, hiking: { label: 'Hiking', emoji: '🥾' },
  yoga: { label: 'Yoga', emoji: '🧘' }, pilates: { label: 'Pilates', emoji: '🩰' }, mobility: { label: 'Mobility', emoji: '🌿' },
  other: { label: 'Other', emoji: '✨' }, daily_total: { label: 'Steps for the day', emoji: '👣' },
}

export const MOODS: Record<string, { label: string; art: string }> = {
  sunny: { label: 'Sunny', art: 'sun' }, good: { label: 'Good', art: 'daisy' }, okay: { label: 'Okay', art: 'sprout' },
  tired: { label: 'Tired', art: 'moon' }, tender: { label: 'Tender', art: 'cloud' },
}

/** Categories for the message library. The Boost Jar draws from the last five. */
export const NOTE_TABS: { key: string; label: string; type: string }[] = [
  { key: 'boost', label: 'Boosts', type: 'boost' }, { key: 'kudos', label: 'Kudos', type: 'kudos' },
  { key: 'motivation', label: 'Motivation', type: 'motivation' }, { key: 'reminders', label: 'Gentle reminders', type: 'nudge' },
  { key: 'support', label: 'Support', type: 'support' }, { key: 'silly', label: 'Silly & funny', type: 'message' },
  { key: 'celebrations', label: 'Celebrations', type: 'celebration' }, { key: 'just_because', label: 'Just because', type: 'message' },
]
export const JAR = ['motivation', 'reminders', 'silly', 'celebrations', 'just_because']

/** What a challenge can count. `each` and `together` are starting targets; `days` means it can't pass the days available. */
export const CHALLENGE_TYPES: Record<string, { label: string; unit: string; one: string; each: number; together: number; days?: boolean }> = {
  active_days: { label: 'Active days', unit: 'active days', one: 'active day', each: 5, together: 8, days: true },
  workouts: { label: 'Workouts of any kind', unit: 'workouts', one: 'workout', each: 4, together: 10 },
  minutes: { label: 'Workout minutes', unit: 'workout minutes', one: 'workout minute', each: 120, together: 300 },
  gym_sessions: { label: 'Gym sessions', unit: 'gym sessions', one: 'gym session', each: 2, together: 5 },
  steps: { label: 'Steps', unit: 'steps', one: 'step', each: 40000, together: 80000 },
  cardio_minutes: { label: 'Cardio minutes', unit: 'cardio minutes', one: 'cardio minute', each: 60, together: 150 },
  strength_sessions: { label: 'Strength sessions', unit: 'strength sessions', one: 'strength session', each: 2, together: 4 },
  walks: { label: 'Walks', unit: 'walks', one: 'walk', each: 3, together: 6 },
  walking_days: { label: 'Walking days', unit: 'walking days', one: 'walking day', each: 4, together: 8, days: true },
  new_movement: { label: 'New kinds of movement', unit: 'new kinds of movement', one: 'new kind of movement', each: 1, together: 2 },
}
export type ChallengeDraft = Pick<Challenge, 'challenge_type' | 'mode' | 'target'>
export const CHALLENGES: ChallengeDraft[] = [
  { challenge_type: 'active_days', mode: 'each', target: 5 }, { challenge_type: 'workouts', mode: 'together', target: 10 },
  { challenge_type: 'minutes', mode: 'together', target: 300 }, { challenge_type: 'walks', mode: 'each', target: 3 },
  { challenge_type: 'new_movement', mode: 'each', target: 1 },
]
export function challengeName(c: ChallengeDraft) {
  if (c.challenge_type === 'all_goals') return 'Reach all our own goals'
  if (c.mode === 'goals') return `Reach our own ${GOALS[c.challenge_type as GoalType].label.toLowerCase()} goals`
  const t = CHALLENGE_TYPES[c.challenge_type]
  return `${num(c.target)} ${plural(c.target, t.one, t.unit)} ${c.mode}`
}
export function challengeHow(c: ChallengeDraft) {
  if (c.challenge_type === 'all_goals') return 'Each of you works toward your own weekly goals, whatever they are.'
  if (c.mode === 'goals') return `Each of you aims for your own ${GOALS[c.challenge_type as GoalType].label.toLowerCase()} goal, even if the targets differ.`
  if (c.challenge_type === 'new_movement') return 'Log a kind of activity you’ve never logged here before.'
  return c.mode === 'each' ? 'The same target for each of you.' : 'Everything either of you logs goes in the same pot.'
}

export function celebrationText(c: Pick<Celebration, 'kind' | 'milestone' | 'label'>, name: string | null): { title: string; art: string } {
  const who = name ?? 'You'
  switch (c.kind) {
    case 'ring_progress': return { title: `${name ? `${who}’s` : 'Your'} ring is ${c.milestone}% full`, art: 'sprout' }
    case 'ring_closed': return { title: `${who} closed a ring today!`, art: 'star' }
    case 'goal_completed': return { title: `${who} completed a weekly goal!`, art: 'tulip' }
    case 'all_goals': return { title: `${who} finished every goal this week!`, art: 'rainbow' }
    case 'record': return { title: `${who} set a personal record!`, art: 'star' }
    case 'milestone': return { title: name ? `${who} reached a milestone: ${c.label}` : `You reached a milestone: ${(c.label ?? '').replace('their', 'your')}`, art: 'mushroom' }
    case 'challenge': return { title: c.milestone === 100 ? `You two finished “${c.label}”!` : `Halfway through “${c.label}”`, art: 'bee' }
    case 'together': return { title: 'Both of you showed up this week. That’s what we’re talking about!', art: 'heart' }
    default: return { title: name ? `${who} just earned a little win!` : 'You earned a little win!', art: 'daisy' }
  }
}

export const RECORDS: Record<string, { label: string; format: (n: number) => string }> = {
  longest_activity: { label: 'Longest activity', format: n => minutes(n) },
  steps_day: { label: 'Most steps in a day', format: n => `${num(n)} steps` },
  minutes_week: { label: 'Most movement in a week', format: n => minutes(n) },
  active_days_week: { label: 'Most active days in a week', format: n => `${n} ${n === 1 ? 'day' : 'days'}` },
}

export const num = (n: number) => Number(n).toLocaleString('en-US', { maximumFractionDigits: 1 })
export const together = (n: number) => n >= 100 ? `${num(n)}+` : 'Under 100'
export const plural = (n: number, one: string, many = one + 's') => n === 1 ? one : many
export const minutes = (n: number) => {
  const m = Math.round(n)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}
/** 'YYYY-MM-DD' is a calendar day, so it is read and shown in UTC to stay that day. */
export const day = (d: string, o: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { ...o, timeZone: 'UTC' })
export const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10)
export function ago(iso: string) {
  const s = (Date.now() - Date.parse(iso)) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  if (s < 172800) return 'yesterday'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
