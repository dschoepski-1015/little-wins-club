export type Color = 'lavender' | 'peach' | 'sage' | 'butter' | 'pink'
export type GoalType = 'workout_minutes' | 'gym_sessions' | 'steps' | 'strength_sessions' | 'cardio_minutes'
  | 'walking_sessions' | 'walking_days' | 'active_days' | 'custom'
export type Frequency = 'daily' | 'weekly'

export interface GoalDraft {
  id?: string
  goal_name: string
  goal_type: GoalType
  target_value: number
  unit: string
  frequency: Frequency
  days_target: number
  ring_position: number | null
  ring_color: Color
  description: string
  active: boolean
}
export interface Goal extends GoalDraft {
  id: string
  category: string
  current_value: number
  completion_percentage: number
  today_value: number | null
  today_percentage: number | null
  adjusted_on: string | null
  original: { goal_name: string; target_value: number; unit: string; days_target: number }
}
export interface FriendGoal { goal_name: string; ring_position: number | null; ring_color: Color; frequency: Frequency; percentage: number; week_percentage: number }
export interface Preferences {
  push: boolean; celebrations: boolean; boosts: boolean; nudges: boolean; challenges: boolean
  quiet_start: string; quiet_end: string; sound: boolean; haptics: boolean; confetti: boolean
}
interface Person { id: string; display_name: string; avatar_url: string; today: string; week_start: string; overall: number }
export interface Me extends Person {
  timezone: string; preferences: Preferences; goals: Goal[]; checked_in: boolean
  streaks: { days: number; best_days: number; last_days: number; weeks: number; goal_weeks: number; best_goal_weeks: number }
}
export interface Friend extends Person { goals: FriendGoal[] }
export interface Challenge {
  id: string; title: string; description: string; challenge_type: string; mode: 'together' | 'each' | 'goals'; target: number
  start_date: string; end_date: string; completed_at: string | null; created_by: string; percentage: number
  mine: { response: 'invited' | 'joined' | 'skipped'; progress: number } | null
  friend_response: 'invited' | 'joined' | 'skipped' | null
}
export interface SharedActivity {
  id: string; user_id: string; activity_type: string; local_date: string; activity_date: string
  duration_minutes: number | null; steps: number | null; notes: string | null; photo_url: string | null
}
export interface Home {
  me: Me; friend?: Friend; unread_notifications: number
  moods: { user_id: string; mood: string; note: string }[]
  challenges: Challenge[]; shared: SharedActivity[]
}
export interface Activity extends SharedActivity {
  session_count: number; at_gym: boolean; source: 'manual' | 'apple_health'; counts: boolean
  duplicate_of: string | null; shared_with_friend: boolean; share_notes: boolean; share_photo: boolean
}
export interface Celebration { id: string; user_id: string; kind: string; milestone: number | null; label: string | null; ring_color: Color | null; created_at: string }
export interface Message {
  id: string; sender_id: string; recipient_id: string; message_type: string; content: string; sticker_url: string | null
  celebration_id: string | null; reply_to: string | null; created_at: string; read_at: string | null
}
export interface LibraryNote { id: string; category: string; content: string; is_custom: boolean }
