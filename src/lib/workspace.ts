import type { FollowUpResult } from '../content/followups';
import type { Exercise } from '../content/types';
import type { InterviewDifficulty, Length, Report } from './interview';

export interface Quiz { question: string; options: string[]; correctIndex: number; explanation: string; concept: string }
export type Workspace =
  | { kind: 'none' }
  | { kind: 'demo'; demoId: string; variantId?: string; key: number }
  | { kind: 'exercise'; exercise: Exercise; reason?: string; key: number }
  | { kind: 'quiz'; quiz: Quiz; key: number }
  | { kind: 'steps'; title: string; steps: { text: string; sql?: string }[]; key: number }
  | { kind: 'interview-confirm'; length: Length; difficulty: InterviewDifficulty; note?: string; key: number }
  | { kind: 'interview'; questions: Exercise[]; length: Length; difficulty: InterviewDifficulty; startedAt: number; key: number }
  | { kind: 'report'; report: Report; length: Length; difficulty: InterviewDifficulty; followups: FollowUpResult[]; notes: { title: string; notes: string }[]; key: number };

export interface Suggestion { label: string; prompt: string }
