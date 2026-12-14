# Mobile Admin Phase 0: Backend Risks

This document records backend constraints observed while adding the mobile Admin foundation. It does not claim that client-side navigation or permission filtering provides backend authorization.

## Confirmed risks and blockers

- **Admin endpoints without authorization:** `AdminController` exposes Admin listing and status operations without an `[Authorize]` attribute. `AdminPermissionController` also exposes permission save/read operations without consistent authorization. Every sensitive endpoint must enforce authorization server-side.
- **Tenant isolation:** Admin identity includes `OrganizationId`, but the mobile client cannot prove that every Admin query and mutation is scoped to that organization. Backend services must derive and enforce tenant scope from trusted claims rather than client parameters.
- **Permission ceiling:** The mobile app consumes `/api/AdminPermission/allowed-modules`, but backend endpoints must independently enforce `CanView`, `CanAdd`, `CanEdit`, and `CanDelete`. A filtered launcher is not an authorization boundary.
- **AdminId as account identity:** The Admin permission endpoint derives identity from the `AdminId` JWT claim. The backend must validate that claim, the account status, and tenant membership for every request. An Employee payload may also contain an `AdminId` tenant reference and must not be treated as an Admin identity.
- **Admin push registration:** No dedicated Admin FCM device-registration contract is available. Phase 0 intentionally skips Employee device registration for Admin sessions.
- **Admin password recovery in mobile:** The current mobile recovery screens call only the Employee `/api/User/forgot-password`, verify-OTP, and reset-password flow. Admin recovery remains available through the existing web workflow; the mobile recovery screen identifies this limitation rather than silently presenting the Employee endpoint as an Admin recovery flow.
- **Permission-name consistency:** Existing web code contains normalization and aliases for module names. The backend should publish stable canonical names/IDs; the mobile foundation currently displays exact returned names and does not infer permissions from aliases.

## Phase 1 dashboard findings

- **Dashboard routes lack explicit authorization:** `DashboardController` (`GET /api/dashboard`), `AttendanceController` (`GET /api/Attendance/admin-dashboard-overview`), and `EmployeesController` (`GET /api/Employees/upcoming-birthdays`) do not declare `[Authorize]` on the controller or action in the reviewed EMS source. The services read identity claims, but claim-dependent service logic is not a replacement for an authenticated endpoint policy.
- **Non-organization dashboard scope:** `DashboardService.GetDashboardData()` scopes employees and attendance to the current Admin, but when the Admin has no positive `OrganizationId`, the department, active-project, recent-activity, and upcoming-holiday queries use conditions that can include records outside that Admin. Mobile does not request or display `/api/dashboard` for a verified Admin session without organization scope. Attendance and birthdays continue through their separately tenant-scoped services.
- **Server day boundary mismatch:** `DashboardService` and `AttendanceService.GetAdminDashboardOverview()` use `DateTime.UtcNow.Date` for today's dashboard and attendance calculations, while `EmployeeService.GetUpcomingBirthdays()` uses `DateTime.Today`. The mobile app preserves server-returned values and date-only fields without adding offsets, but it cannot make these backend day boundaries consistent with an organization's timezone.
- **No authoritative pending or WFH metrics:** The reviewed Admin dashboard contracts do not return pending approval/request counts, inactive employee counts, WFH counts, or half-day counts. Phase 1 omits these metrics rather than deriving or fabricating them.
- **Dashboard permissions are not endpoint authorization:** The existing web Admin dashboard requests its dashboard, attendance, and birthday data without consulting the module-permission response. Mobile follows that verified Admin-session rule for dashboard data and uses `/api/AdminPermission/allowed-modules` only for the module launcher. Backend authorization remains mandatory.

## Mobile handling

- Admin login is accepted only when the response Admin identity matches the JWT `AdminId` and `Admin` role.
- Missing, malformed, failed, or mismatched permission responses expose no Admin modules.
- Employee and Admin sessions use separate navigation trees.
- These controls reduce accidental client access only; backend authorization and tenant enforcement remain required.
