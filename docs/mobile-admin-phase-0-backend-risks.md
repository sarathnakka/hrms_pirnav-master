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

## Phase 2 roles and permission findings

- **Missing controller authorization:** The reviewed `RolesController`, `RolePermissionController`, and `UserPermissionController` do not consistently enforce `[Authorize]` or action permission attributes. Mobile permission gates are usability controls, not endpoint authorization.
- **Global role resolution:** Role-permission reads and saves resolve a role by name without an organization predicate. Duplicate names or crafted requests could select a role outside the current tenant. The backend must resolve roles using trusted tenant scope and an immutable role ID.
- **Unsafe role mutation metadata:** `GET /api/Roles` omits `OrganizationId` and any system-role marker. Although the service blocks deleting global roles, update behavior can permit global-role mutation. Mobile therefore does not expose role edit or delete because it cannot prove that a returned role is tenant-owned.
- **Role list scope without organization:** The role service includes global and tenant roles when organization scope exists, but can query without a tenant predicate when the trusted organization value is absent. Mobile sends no organization identifier and relies on the backend to derive and enforce tenant scope.
- **User-permission ceiling:** The reviewed user-permission save service does not enforce the employee Role's action ceiling, and its Admin-ceiling validation is not consistently action-level. Mobile constructs `Admin AND Role AND Individual` payloads, but the backend must independently reject grants exceeding either ceiling.
- **No override reset contract:** `POST /api/UserPermission` replaces overrides and creates rows for submitted modules; no verified delete/clear-overrides endpoint exists. Mobile omits “Reset to Role defaults” rather than representing new override rows as a reset.
- **No verified action dependency:** The reviewed web and backend contracts store `CanView`, `CanAdd`, `CanEdit`, and `CanDelete` independently. Mobile does not invent a rule that clears other actions when `CanView` is disabled.
- **Cross-tenant identifiers:** Numeric role IDs, role names, and employee IDs are accepted by endpoints whose tenant checks are incomplete or inconsistent. Client-side route parameters do not secure these endpoints; server-side claim-derived organization checks remain required.

## Employee effective-permission findings

- **Distinct holiday modules:** Admin `Holidays` is module ID 52, while the Employee “My Holidays” route uses `User Holidays`, module ID 70. Disabling `Holidays` does not deny `User Holidays`; the effective `/api/Permission` response will deny the mobile route only when the employee's effective `User Holidays` record has `CanAccess` and `CanView` disabled.
- **Effective merge permits user-only grants:** `PermissionService.GetFinalPermissions` merges user overrides over Role permissions and also returns user-only modules that are absent from the Role. The mobile client consumes this endpoint as authoritative as required, but backend enforcement must ensure individual permissions cannot grant beyond the Role and organization Admin ceilings.
- **Endpoint versus action filters:** `GET /api/Permission` is authenticated and returns merged module actions. Each protected backend module endpoint must still apply its own permission filter; mobile navigation gates are not an authorization boundary.
# Phase 3 verified backend risks (2026-12-14)

- `GET /api/Employees` and `GET /api/Attendance/today` return unpaginated arrays. Mobile uses bounded client pagination, but the backend still transfers the full tenant result.
- Several Employee, Attendance, and EmployeeLeave controller actions do not carry explicit controller/action authorization or permission attributes. Mobile permission gates are defense in depth only; backend authorization remains authoritative and should be completed.
- `GET /api/EmployeeFullDetail/{employeeId}` returns sensitive aggregate sections (bank, personal, education, and experience) and its ownership restriction is commented out. Phase 3 mobile whitelists only non-sensitive identity/work fields, but this does not correct backend exposure.
- Admin Attendance list service tenant enforcement must be treated as backend-dependent because the controller does not pass the authenticated principal to `GetAttendanceByDate`.
- Leave/WFH list and approval tenant enforcement depends on `EmployeeLeaveService`; the controller routes themselves do not declare permission attributes. Mobile sends no organization or employee scope identifiers.
- `AdminNotificationService.GetUnreadCount` creates an organization-filtered query but counts `_context.AdminNotifications` directly. Mobile does not call `/api/admin-notifications/count`; it derives the visible count from the tenant-filtered list.
- Admin notification list currently filters to unread records only even though the web UI models read and unread states. Phase 3 accurately labels it as an unread list and does not claim read-history support.
- Secure Leave/WFH attachment preview/download could not be verified from a dedicated authenticated MIME contract, so Phase 3 shows availability only and omits preview.

# Phase 4 verified backend risks (2026-12-14)

- Departments, Holidays, Clients, Projects, Assets, and Ticket controllers do not have active controller authorization or module permission attributes on their management endpoints. Their list/detail endpoints are exposed by the current web contract, but mobile keeps every Phase 4 action read-only; UI permission gates are not a backend security boundary.
- Department, Holiday, Client, Project, and Asset list queries do not visibly apply organization filtering. The backend appears to rely on ambient database/tenant behavior that is not authoritative in these controllers. Cross-tenant isolation must be enforced server-side before mobile mutations are enabled.
- `GET /api/Team` calls `TeamService.GetTeams()` without the authenticated principal, even though the service accepts one and applies tenant filtering when present. `GET /api/Team/{teamId}` passes the principal and validates tenant ownership. Admin Teams is read-only and this list-scope defect remains a backend blocker.
- Team create/update/member endpoints are authenticated but controller-level module permission attributes are absent. Membership changes remain omitted.
- `GET /api/Ticket/GetAll` and `GET /api/Ticket/{id}` do not pass the authenticated principal to the service and the controller has no active authorization attribute. All Tickets is read-only; assignment, status, remarks, attachments, and delete remain omitted.
- `GET /api/Onboarding/candidates` is authenticated and filters by the current organization. Mobile uses only its safe candidate summary fields. The broader Employee onboarding-details endpoint is not used because it lacks an equivalent explicit route guard and can expose sensitive aggregate data.
- Holiday Admin permission is `Holidays` (module 52); Employee `User Holidays` (module 70) remains separate. All Tickets is module 72. `Teams` and `Onboarding List` are canonical web permission names but are absent from the current `ModuleIds` constants, so their availability depends on the Admin permission response containing those exact names.

# Phase 5 verified backend risks (2026-12-14)

- `EmployeeSalaryStructureController` has no active authentication, permission, or tenant enforcement. Salary-structure list, detail, create, edit, and delete are omitted from mobile even though the controller exposes them.
- `ManualPaySlipController` has authentication and Payroll permission attributes commented out. Manual payslip generation is omitted. Payroll generation, regeneration, email, salary-register export, and deletion are also omitted from this mobile phase to keep the sensitive financial surface read-only.
- `GET /api/PaySlip/recent`, preview, download, and employee payslip routes use active authorization and Payroll permissions. The recent service applies the resolved tenant organization. Mobile exposes the tenant-filtered recent list and authenticated private-cache PDF preview only; Employee `GET /api/PaySlip/my` remains separate.
- `ReportsController` has both authorization and Reports permission attributes commented out, and `GET /api/reports/all` returns organization-wide aggregate data without an authoritative tenant boundary. Reports is not registered in mobile navigation.
- Offer Letter, Relieving Letter, and most Agreement controller authorization/permission attributes are commented out. Their list, preview, download, generate, send, revoke, and delete operations are omitted; no private document URL is exposed by mobile.
- Face Identity summary, registration list, and detail services enforce organization context. However, `HasFaceIdentityAccessAsync` grants HR/Admin identities access before evaluating module IDs 81-85. Mobile therefore exposes only read-only summary/list/detail under the top-level `Face Identity` permission and omits registered images, verification history, register, re-register, revoke, and alternative-attendance actions until granular backend enforcement is authoritative.
- Audit Logs endpoints are authenticated, explicitly limited to Organization Admin identities, checked against the dedicated Admin Audit Logs permission, tenant-filtered by resolved organization code, and server-paginated. Mobile remains read-only, uses a safe-field whitelist, and recursively redacts credential, token, financial-ID, and biometric keys from old/new JSON values.
- Audit actor attribution prioritizes `AdminId`, then `EmployeeId`, then `SuperAdminId`, and stores the token role independently. Mobile displays the server actor and role as returned and does not reinterpret an Employee action as Admin activity.
