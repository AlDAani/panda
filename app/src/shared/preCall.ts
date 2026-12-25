export type MeetingReminders = 'off' | 'on-call' | 'before-calendar'
export type PreCallState = {
  meetingId: string
  start: number
  earlyStart: boolean
  phase: 'countdown' | 'waiting' | 'cancelled' | 'changed' | 'failed'
}
