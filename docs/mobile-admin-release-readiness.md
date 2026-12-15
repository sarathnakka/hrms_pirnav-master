# PeopleHRSync Mobile Admin Release Readiness

## 1. Scope audited

Phase 7 audited the existing mobile implementation from Phase 0 through Phase 6 without adding modules or changing verified API contracts. The review covered authentication and session isolation, Employee and Admin permissions, route and notification guards, request lifecycles, sensitive data, FCM, attendance biometrics, private files, the tracked Media3 patch, list performance, failure states, and intentionally blocked modules.

The EMS frontend and backend at `C:\Users\ADMIN\Documents\EMS` were treated as read-only references. No EMS file was modified.

## 2. Current branch and commit

- Branch: `Sarath-branch`
- Baseline commit: `c102a22` (`Added secure payroll, face identity, and audit log modules`)
- Phase 6 changes remain intentionally uncommitted and are preserved as the approved baseline.
- Phase 7 changes are intentionally left uncommitted with Phase 6 for manual review.

## 3. Tests and static checks

- Full local Node test suite: **155 passed, 0 failed, 0 skipped**.
- Application parsing: **133 JS/JSX files parsed successfully** with the Expo Babel preset.
- Expo configuration resolution: passed; Android package and iOS bundle identifier remain `com.pirnav.hrms`, Expo SDK remains 54, and app version remains `1.0.3`.
- Expo Doctor: **18/18 checks passed** with no issues detected.
- `git diff --check`: passed; Git emitted only line-ending conversion notices and no whitespace errors.
- No Metro server, native build, APK/AAB generation, device installation, login, attendance submission, or live API mutation was performed.

## 4. Confirmed defects fixed

### P1: stale optional profile enrichment could cross session boundaries

`AuthContext` previously allowed an asynchronous Employee profile enrichment started by session restore, login, or refresh to persist and publish its result after logout or after a different session operation had started. The component mount check prevented updates after unmount, but it did not identify which authenticated session owned the result.

Phase 7 adds a small operation-generation gate. Restore, login, logout, and unmount invalidate earlier operations. Optional profile persistence and React state updates now occur only when their operation is still current. This prevents an old Employee response from restoring stale identity data into a signed-out or replacement session.

Focused regression coverage verifies that newer session operations invalidate older results, logout rejects late enrichment, and persistence/state writes are operation-gated.

## 5. Unfixed mobile blockers

No confirmed P0 or P1 mobile defect remains from the code and local test audit.

The following release checks remain unverified and therefore block an unconditional GO recommendation:

- Physical Android and iOS navigation, lifecycle, small-screen, keyboard, accessibility, and offline behavior.
- Signed release behavior, production API environment selection, push delivery, notification taps, and private document preview on release binaries.
- Device-level background/foreground and account-switch timing under slow networks.
- Native attendance camera, biometric verification, GPS, and checkout-reason continuation in the final release artifact.

## 6. Backend-only blockers

The detailed server findings remain in `docs/mobile-admin-phase-0-backend-risks.md`. Key blockers include:

- Inconsistent or absent backend authentication/action authorization on several Admin controllers.
- Incomplete fail-closed organization scoping and tenant enforcement on multiple list/detail/mutation services.
- Permission-ceiling and role ownership limitations in role and individual permission APIs.
- No verified Admin FCM registration contract.
- Unsafe or incomplete contracts for Reports, letters, salary structures, payroll generation actions, sensitive Face Identity actions, and all Phase 6 modules.
- Phase 6 Performance, Resignation, Clearance, Exit Interview, Full & Final Settlement, and Settings remain omitted and fail-closed.

Mobile permission checks are defense in depth and are not represented as replacements for server authorization.

## 7. Security findings

- Automatic account resolution preserves strict Employee-first behavior and permits Admin fallback only for the approved exact invalid-credential classification.
- Employee `AdminId` metadata cannot establish an Admin session; the Admin response identity and JWT role/claim must agree.
- Corrupt, expired, or identity-mismatched stored sessions fail closed.
- Employee and Admin navigation and permission providers remain separate.
- Missing or malformed permission responses expose no optional module.
- Direct routes are guarded before restricted screen content mounts; screen-level guards prevent restricted API calls.
- Centralized `apiClient` continues to own authenticated requests and 401 expiry handling. A 403 remains distinguishable from a network failure.
- No arbitrary organization/tenant identifier is accepted from mobile UI state for Admin API scope.
- Blocked Phase 6 permission records are filtered before dashboard launcher rendering, and no corresponding route or API client exists.

## 8. Sensitive-data review

- Authentication secrets remain in the established SecureStore session implementation; no AsyncStorage use was found for sensitive payloads.
- No password persistence or logging was found.
- No JWT is placed in a download URL or filename; authenticated requests use headers through the centralized client.
- Admin payroll preview and Employee payslip preview remain separate and use app-private files with MIME/size validation and cleanup paths.
- Attendance selfies remain in private cache and retain scoped cleanup, size limits, and sanitized diagnostics.
- Face Identity lists do not preload biometric images or expose image/history/action endpoints.
- Audit details retain their safe-field whitelist and recursive sensitive-key redaction.
- FCM diagnostics contain status/code metadata only; no token value is logged.

## 9. Permission and route matrix summary

| Surface | Account | Canonical permission | Enforcement summary |
| --- | --- | --- | --- |
| Admin dashboard | Admin | Verified Admin identity | Separate Admin navigator; launchers derive from fail-closed permission data |
| Roles and Screen Permissions | Admin | `Roles`, `Screen Permissions` | Screen checks and action ceilings; unsafe role edit/delete omitted |
| Employees, Attendance, Leave/WFH, Notifications | Admin | Exact Phase 3 module names/actions | Navigator guard, screen guard, and API-call guard |
| Departments, Teams, Holidays, Clients, Projects, Assets | Admin | Exact Phase 4 module names | Read-only guarded routes; unsafe mutations omitted |
| All Tickets, Onboarding List | Admin | `All Tickets`, `Onboarding List` | Guarded read-only routes; separate from Employee My Tickets |
| Payroll | Admin | `Payroll` | Guarded authenticated preview/list only; separate from Employee Payslip |
| Face Identity | Admin | `Face Identity` parent | Guarded read-only summary/list/detail; sub-permissions 82-85 stay distinct and sensitive actions are omitted |
| Audit Logs | Admin | `Audit Logs` | Guarded, read-only, server-paginated, redacted detail display |
| Holidays | Employee | `User Holidays` | Effective-permission route, launcher, screen, and notification denial; distinct from Admin `Holidays` |
| Attendance, Leave, Payslip, Tickets, Teams, Notifications | Employee | `User Attendance`, `User Leave Management`, `User Payslip`, `My Tickets`, `My Teams`, `User Notifications` | Canonical effective-permission route guards and fail-closed provider |
| Phase 6 | Admin | `Performance`, `EmployeeExit`, `Employee Clearance`, `Exit Interview`, `Full & Final Settlement`, `Settings` | Launcher records filtered; no route, screen, API client, or alias |

Notification navigation checks the current account and Employee module permission. Unknown or unauthorized targets clear safely. Admin in-app notifications remain separate; no Admin FCM registration is claimed.

## 10. Performance and lifecycle findings

- Potentially large Admin data collections use existing `FlatList`/server-pagination or bounded client-pagination patterns.
- Server-backed search paths retain debounce and stale-request rejection.
- Request gates prevent duplicate mutation/refresh claims and invalidate stale account results.
- FCM listeners, AppState listeners, camera timers, attendance watchdogs, and temporary resources retain cleanup paths covered by focused tests.
- The new session operation gate closes the confirmed late-auth-response lifecycle gap without a broad refactor.
- No confirmed P2 performance defect was changed during Phase 7.

## 11. Manual device tests still required

- Employee login, approved Admin fallback, explicit Admin login, logout, rapid repeated login, and account switching on slow/offline networks.
- Back navigation after logout and after switching account types.
- Permission denial through launcher, direct navigation, and Employee notification tap.
- Every Admin screen on a small Android display with long names, empty data, partial failure, retry, pull-to-refresh, and keyboard interaction.
- Admin and Employee payslip preview, cancellation, sharing, and cleanup behavior.
- Employee FCM registration/rotation/logout and unauthorized or unknown notification targets.
- Attendance registration, check-in, checkout, checkout reason, cancellation, background/resume, denied permissions, inaccurate GPS, and delayed responses.

## 12. Android and iOS checks still required

- Install and smoke-test final signed Android and iOS release candidates.
- Verify splash video and the tracked Media3 compatibility behavior in the Android release artifact.
- Verify VisionCamera permissions and camera lifecycle on supported Android devices and iOS.
- Verify safe-area, status-bar, keyboard, text scaling, touch targets, contrast, and no clipping/horizontal scrolling.
- Verify push permission, delivery, foreground/background handling, and tap routing on both platforms.
- Verify production network security, timeout, offline, 401, 403, 404, and 409 behavior against an authorized environment.

## 13. Version and store work

App version, Android versionCode, signing, AAB generation, Play Console upload, and production rollout were intentionally not modified or performed. These remain the user's manual release responsibilities.

## 14. Final recommendation

**CONDITIONAL GO**

The mobile code and local regression suite have no known remaining P0/P1 defect after the session-isolation correction. Proceed to release only after the manual Android/iOS, signed-artifact, production-environment, notification, private-file, and biometric attendance checks above pass. Backend-blocked modules must remain omitted until their authorization and tenant contracts are corrected.
