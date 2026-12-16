# TimetableGen Workflow & Role Matrix

This document describes the end-to-end scheduling architecture, role-based navigation, wizard flows, lifecycle states, impact-change governance, and exam scheduling module.

## 1. End-to-End Scheduling Workflows

```mermaid
flowchart TD
  Login[Role-Based Login] --> MasterData[Master Data Hub: Once & Editable]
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
  W6 --> Approval

  Menu -->|Update Existing| U1[Context -> Load Published v1]
  U1 --> U2[Create Draft v+1 keeping Published Read-Only]
  U2 --> U3[Edit Grid / AI Edit]
  U3 --> U4[Validate: Node Rules + Solver Feasibility]
  U4 -->|Cross-Dept Clash| Impact[Impact Report: Min-Disruption Reschedule]
  U4 -->|Valid| Approval

  Menu -->|Exam Timetable| E1[Context: Multi-Year Dept + Sem]
  E1 --> E2[Exam Setup: Dates, Slots, Rooms, Invigilators, Subjects]
  E2 --> E3[AI Exam Rules Preview -> Confirm]
  E3 --> E4[Exam Pre-check]
  E4 --> E5[Exam CP-SAT Solver Job]
  E5 --> E6[Review Grid + Lock]
  E6 --> Approval

  Approval[Request Approval -> HOD Queue w/ Diff] -->|Reject w/ Reason| W6
  Approval -->|HOD Approve| Publish[ADMIN Publish -> Archive Previous + Notify + Export PDF/CSV]
  Impact -->|Each Affected HOD Approves| ApplyImpact[ADMIN Apply -> Draft v+1 Versions]
  Publish -->|One-Click Admin| Rollback[Rollback Draft from Archived Version]
```

## 2. Role & Permission Matrix

| Capability / Area | ADMIN | HOD | FACULTY |
| :--- | :--- | :--- | :--- |
| **Dashboard** | Full quick actions, all drafts, published, pending approvals | Pending dept approvals, drafts, published, quick actions | Own published schedule summary & notifications |
| **Master Data Hub & Config** | Full CRUD + `GET /api/setup/status` | Read-only Master Data view | Hidden |
| **Import Legacy (OCR / CSV / Manual)** | Import Draft or `EXTERNAL_FIXED` occupancy | Hidden (or view fixed tables in list) | Hidden |
| **Weekly / Update / Exam Wizards** | Full create, pre-check, solve, edit, lock, AI edit | Create/edit departmental schedules | Blocked (`403`) |
| **HOD Approvals Queue** | View all, request approval; cannot publish before approval | Approve or Reject (mandatory reason) **own department only** (`403` cross-dept) | Blocked (`403`) |
| **Impact Report** | Compute & Apply approved impact reports (`CASCADE_DEPTH > 1` blocked) | Approve / Reject impact items for **own department only** | Blocked (`403`) |
| **Publish & Rollback** | Publish approved timetables (archives prior); one-click Rollback | Cannot publish or rollback | Blocked (`403`) |
| **My Timetable & Notifications** | Full access + in-app Notification Bell | Full access + in-app Notification Bell | Read-only `/my-timetable` weekly grid + PDF export + Notification Bell |
| **User Management (`/users`)** | Manage users & link faculty profiles | Hidden (`403`) | Hidden (`403`) |

## 3. Lifecycle & Concurrency Model

1. **Timetable States**: `DRAFT` / `GENERATED` -> `VALIDATED` -> `APPROVAL_REQUESTED` -> `APPROVED` -> `PUBLISHED` -> `ARCHIVED` (plus `REJECTED` returning to editor with banner & audit entry, and `EXTERNAL_FIXED` read-only occupancy).
2. **Optimistic Locking**: Every mutation (`move`, `lock`, `request-approval`, `approve`, `reject`, `publish`) carries `expectedVersion`; stale updates return `409 TIMETABLE_CHANGED` prompting a reload.
3. **In-Memory vs Persistent State**:
   - `WizardSession`, `Timetable`, `ExamConfig`, `ExamSession`, `ExamTimetable`, `Notification`, `ImpactReport`, and `TimetableAuditLog` persist in MongoDB.
   - Active background solver job handles live in the bounded `solverQueue` process memory (`GET /api/scheduler/jobs/:id`).
   - In-app notifications are persisted unconditionally; optional email logging runs asynchronously when `ENABLE_EMAIL_NOTIFICATIONS=true`.
