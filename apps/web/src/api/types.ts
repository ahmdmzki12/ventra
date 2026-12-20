/** Shapes the API returns (see apps/api/src/modules/*). Reports are loosely typed: they are rendered defensively. */
export interface User {
  id: string;
  email: string | null;
  is_guest: boolean;
  plan: string;
  onboarded: boolean;
  goal: string | null;
  name: string | null;
  email_verified: boolean;
  is_admin: boolean;
  /** Language saved on the account (null: never chosen). */
  lang?: "id" | "en" | null;
}

export type MissionStatus =
  | "draft"
  | "planning"
  | "running"
  | "waiting_for_input"
  | "waiting_for_approval"
  | "validating"
  | "completed"
  | "failed"
  | "cancelled";

export interface InputField {
  name: string;
  label: string;
  value?: string | null;
}

export interface Mission {
  id: string;
  type: "smart_purchase" | "business_starter" | string;
  status: MissionStatus;
  input: Record<string, any>;
  failure_reason: string | null;
  question: { message: string; fields: InputField[] } | null;
  created_at: string;
  started_at: string | null;
}

export interface MissionEvent {
  id: number;
  type: string;
  at: string;
  payload: Record<string, any>;
}

export interface Subscription {
  plan: string;
  limit: number;
  used: number;
  remaining: number;
  plans: Record<string, number>;
  guest?: boolean;
}

export interface Providers {
  google: boolean;
  apple: boolean;
  dev: boolean;
  mail_dev: boolean;
}

export type Report = Record<string, any>;

export interface Action {
  detail?: string;
  id: string;
  kind: string;
  title: string;
  why: string;
  preview?: string | null;
  url?: string | null;
  status: "proposed" | "approved" | "rejected" | string;
  result?: Record<string, any> | null;
}
