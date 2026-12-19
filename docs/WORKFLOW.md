# TimetableGen Workflow & Role Matrix

This document describes the end-to-end scheduling architecture, simplified role-based navigation (`ADMIN` and `FACULTY`), wizard flows, lifecycle states, and impact-change governance.

## 1. End-to-End Scheduling Workflows

```mermaid
flowchart TD
  Login[Role-Based Login: Admin / Faculty] --> MasterData[Master Data Hub: Setup Once & Edit]
  Login --> ImportFixed[Import Existing: OCR / CSV / Manual -> EXTERNAL_FIXED]
  MasterData --> Menu{Timetable Menu}
  ImportFixed --> Menu

  Menu -->|Weekly Generate| W1[Context: Year + Sem -> Dept -> Year -> Divisions]
  W1 --> W2[Read-Only Data Summary]
  W2 --> W3[AI Constraints: Preview -> Confirm]
  W3 --> W4[Pre-check: Blocking Errors Loop Back]
  W4 -->|Errors| W2
  W4 -->|Pass| W5[Async CP-SAT Job + Progress / Cancel]
  W5 -->|Infeasible| W4
  W5 -->|Solved| W6[Review Grid: DnD + Lock + Re-solve Unlocked + AI Edit Diff]
  W6 --> FinalValidate

  Menu -->|Update Existing| U1[Context -> Load Published v1]
  U1 --> U2[Create Draft v+1 keeping Published Read-Only]
  U2 --> U3[Edit Grid / AI Edit]
  U3 --> FinalValidate[Final Validation: Node Rules + Solver Feasibility]
  FinalValidate -->|Cross-Dept Clash| Impact[Impact Report: Min-Disruption Reschedule]
  FinalValidate -->|Valid| Publish[ADMIN Publish -> Archive Overlapping + Notify + Export PDF/CSV]
  Impact -->|ADMIN Confirms & Applies| ApplyImpact[Draft v+1 Versions for Affected Timetables]
  Publish -->|One-Click Admin| Rollback[Rollback Draft from Archived Version]
```

## 2. Role & Permission Matrix

| Capability / Area | ADMIN | FACULTY |
| :--- | :--- | :--- |
| **Dashboard** | Full quick actions, my drafts, active wizard resumes, latest published | Own published schedule summary & notifications |
| **Master Data Hub & Config** | Full CRUD + `GET /api/setup/status` | Hidden |
| **Import Legacy (OCR / CSV / Manual)** | Import Draft or `EXTERNAL_FIXED` occupancy | Hidden |
| **Weekly & Update Wizards** | Full create, pre-check, solve, edit, lock, AI edit, final validation | Blocked (`403`) |
| **Impact Report** | Compute, Confirm/Apply (`CASCADE_DEPTH > 1` blocked), Reject | Blocked (`403`) |
| **Publish & Rollback** | Final validation, publish (archives overlapping prior versions), one-click Rollback | Blocked (`403`) |
| **My Timetable & Notifications** | Full access + in-app Notification Bell | Read-only `/my-timetable` weekly grid + PDF export + Notification Bell + own availability/leave |
| **User Management (`/users`)** | Create/manage `ADMIN` and `FACULTY` accounts & link faculty profiles | Hidden (`403`) |

## 3. Lifecycle & Concurrency Model

1. **Timetable States**: `DRAFT` / `GENERATED` -> `VALIDATED` (Final Validation) -> `PUBLISHED` -> `ARCHIVED` (plus `EXTERNAL_FIXED` read-only occupancy).
2. **Optimistic Locking**: Every mutation (`move`, `lock`, `validate`, `publish`, `resolve-unlocked`, `ai-edit-apply`) carries `expectedVersion`; stale updates return `409 TIMETABLE_CHANGED` prompting a reload.
3. **Database Upgrade Script (`migrate:simplify`)**: Run `npm run migrate:simplify -- --dry-run` in `server/` first to inspect every `HOD` user (`email`, `name`, `department`) who would be promoted to `ADMIN` and every status change without modifying the database. **Review the list carefully and demote any user who should only have `FACULTY` permissions.** Running `npm run migrate:simplify` then idempotently converts `HOD` -> `ADMIN`, `APPROVAL_REQUESTED`/`APPROVED`/`REJECTED` timetables -> `DRAFT` (preserving rejection reasons in `TimetableAuditLog`), and `PENDING_HOD_APPROVALS` impact reports -> `READY_TO_APPLY`.
4. **In-Memory vs Persistent State**:
   - `WizardSession`, `Timetable`, `Notification`, `ImpactReport`, and `TimetableAuditLog` persist in MongoDB.
   - Active background solver job handles live in the bounded `solverQueue` process memory (`GET /api/scheduler/jobs/:id`).
   - In-app notifications are persisted unconditionally; optional email logging runs asynchronously when `ENABLE_EMAIL_NOTIFICATIONS=true`.
