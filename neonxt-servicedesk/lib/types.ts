// Core shared types. Module-specific types live in lib/modules/<module>.ts
export type Role = "requester" | "specialist" | "manager" | "approver" | "admin" | "auditor";
export const ROLES: Role[] = ["requester", "specialist", "manager", "approver", "admin", "auditor"];

/** Approval groups used by the approval matrix (BRD §18). */
export type ApproverGroup = "it_manager" | "cyber_security" | "finance" | "service_owner" | "system_owner" | "data_owner" | "project_owner" | "hr" | "executive";

export interface User {
  id: string;
  username: string;
  nameAr: string;
  nameEn: string;
  email: string;
  employeeNo: string;
  roles: Role[];
  departmentId: string;
  branchId: string;
  teamIds: string[];
  managerId?: string;
  jobTitle: string;
  costCenter: string;
  approverGroups: ApproverGroup[];
  status: "active" | "terminated";
  hireDate?: string;
  phone?: string;
}

export interface Department { id: string; nameAr: string; nameEn: string; costCenter: string; isIT?: boolean }
export interface Branch { id: string; nameAr: string; nameEn: string; city: string }
export interface Team { id: string; nameAr: string; nameEn: string; managerId: string; memberIds: string[] }

export type Priority = "Critical" | "High" | "Normal" | "Low";
export type Level = "High" | "Medium" | "Low";
export const PRIORITIES: Priority[] = ["Critical", "High", "Normal", "Low"];
export const LEVELS: Level[] = ["High", "Medium", "Low"];

export type TicketKind = "request" | "incident" | "change";
export type TicketStatus =
  | "New"
  | "Assigned"
  | "InProgress"
  | "Pending"
  | "Resolved"
  | "Closed"
  | "Rejected"
  | "Cancelled";
export const TERMINAL_STATUSES: TicketStatus[] = ["Closed", "Rejected", "Cancelled"];
/** States where assignment is forbidden (BR-02-04). */
export const NO_ASSIGN_STATUSES: TicketStatus[] = ["Resolved", "Closed", "Rejected", "Cancelled"];

export type ApprovalState = "not_required" | "pending" | "approved" | "rejected" | "no_rule";

export interface SlaState {
  policyId: string;
  responseTargetMin: number;
  resolutionTargetMin: number;
  responseElapsedMin: number;
  resolutionElapsedMin: number;
  respondedAt?: string;
  stoppedAt?: string; // resolution/restoration clock stopped
  pausedSince?: string;
  lastTickAt: string;
  warned75: boolean;
  breached: boolean;
  responseBreached: boolean;
}

export interface IncidentInfo {
  detectedAt: string;
  restoredAt?: string;
  affectedCiIds: string[];
  isMajor?: boolean;
  majorLeadId?: string;
  declaredAt?: string;
  declaredById?: string;
  parentMajorId?: string;
  stakeholderUpdates?: { at: string; byId: string; text: string }[];
  pir?: { completedAt?: string; byId?: string; summary?: string; rootCause?: string; actions?: string };
  monitoringEventIds?: string[];
}

export interface ChangeInfo {
  ruleId?: string;
  ruleVersion?: number;
  classification: "Standard" | "Normal" | "Emergency";
  risk: Level;
  environment?: string;
  windowStart?: string;
  windowEnd?: string;
  testPlan?: string;
  rollbackPlan?: string;
  stage: "Submitted" | "ManagerReview" | "Approval" | "Scheduled" | "Executing" | "Testing" | "RolledBack" | "Completed" | "Rejected";
  testResult?: "passed" | "failed";
  executionResult?: string;
  failureReason?: string;
  evidence?: string;
  pirNotes?: string;
  affectedCiIds?: string[];
}

export interface Ticket {
  id: string;
  kind: TicketKind;
  templateId?: string;
  templateVersion?: number;
  serviceNameAr: string;
  serviceNameEn: string;
  categoryId?: string;
  subject: string;
  description: string;
  requesterId: string;
  beneficiaryId: string;
  requesterSnapshot: { nameAr: string; nameEn: string; employeeNo: string; departmentId: string; branchId: string };
  teamId?: string;
  assigneeId?: string;
  status: TicketStatus;
  pendingReason?: string;
  impact: Level;
  urgency: Level;
  priority: Priority;
  priorityOverride?: { byId: string; reason: string; at: string; computed: Priority };
  formData: Record<string, any>;
  approvalState: ApprovalState;
  approvalRunId?: string;
  sla?: SlaState;
  channel: "portal" | "email" | "monitoring" | "hr" | "api" | "agent";
  createdAt: string;
  updatedAt: string;
  version: number;
  resolvedAt?: string;
  resolution?: string;
  closedAt?: string;
  closeReason?: string;
  reopenCount: number;
  resolutionHistory: { resolvedAt: string; resolution: string; reopenedAt?: string; reopenReason?: string }[];
  links: { type: string; id: string }[];
  tags: string[];
  escalated?: { byId: string; reason: string; at: string };
  incident?: IncidentInfo;
  change?: ChangeInfo;
  emailThreadId?: string;
}

export interface TicketComment {
  id: string;
  ticketId: string;
  authorId: string;
  visibility: "public" | "internal";
  body: string;
  createdAt: string;
  source?: "portal" | "email" | "system";
}

export interface TicketEvent {
  id: string;
  ticketId: string;
  actorId: string;
  type: string;
  from?: string;
  to?: string;
  note?: string;
  at: string;
}

export type TaskStatus = "Blocked" | "Open" | "InProgress" | "Done" | "Cancelled";
export interface Task {
  id: string;
  ticketId?: string;
  parentTaskId?: string;
  key?: string;
  title: string;
  description?: string;
  kind: "fulfillment" | "internal" | "project" | "recurring" | "corrective" | "onboarding" | "offboarding" | "change" | "renewal" | "maintenance";
  teamId?: string;
  assigneeId?: string;
  status: TaskStatus;
  dependsOn: string[]; // task ids
  dueAt?: string;
  checklist: { text: string; done: boolean }[];
  evidenceRequired: boolean;
  evidence?: string;
  createdAt: string;
  createdById: string;
  completedAt?: string;
  recurringTemplateId?: string;
  cycleKey?: string;
  problemId?: string;
  meta?: Record<string, any>;
}

export interface Worklog {
  id: string;
  userId: string;
  taskId?: string;
  ticketId?: string;
  minutes: number;
  startedAt: string;
  note: string;
  evidence?: string;
  recordType: "ticket" | "task" | "project" | "meeting" | "other";
  createdAt: string;
}

export interface Attachment {
  id: string;
  entityType: string;
  entityId: string;
  fileName: string;
  mime: string;
  size: number;
  storedPath: string;
  uploadedById: string;
  uploadedAt: string;
  scanStatus: "clean" | "infected";
  visibility: "public" | "internal";
  recordStatusAtUpload?: string;
}

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  result: "ok" | "denied" | "error";
  before?: any;
  after?: any;
  detail?: string;
}

export interface Notification {
  id: string;
  channel: "inapp" | "email" | "teams";
  toUserId: string;
  event: string;
  subject: string;
  body: string;
  link?: string;
  ticketId?: string;
  status: "queued" | "sent" | "failed";
  attempts: number;
  lastError?: string;
  createdAt: string;
  sentAt?: string;
  readAt?: string;
}

export interface Settings {
  id: "settings";
  priorityMatrix: Record<Level, Record<Level, Priority>>;
  reopenWindowDays: number;
  maxReopens: number;
  autoCloseResolvedDays: number;
  attachmentMaxMb: number;
  attachmentAllowedExt: string[];
  calendar: "gregory" | "islamic-umalqura";
  retentionYears: number;
  businessHours: { workDays: number[]; start: string; end: string; tzOffsetMin: number; holidays: string[] };
  allowedEmailDomains: string[];
  supportMailbox: string;
  otp: { ttlMinutes: number; maxAttempts: number; maxResends: number; resendCooldownSec: number };
  custodyReminderHours: number;
  integrationMaxRetries: number;
  releaseGate: { securityTestPassed: boolean; recoveryTestPassed: boolean; approvedById?: string; approvedAt?: string; notes?: string };
}
