# 1. Title and Document Information

**PeopleHRSync Mobile Complete Architecture and Implementation Report**

| Field | Verified Value |
| --- | --- |
| **Application / Repository** | PeopleHRSync (`peoplehrsync`, `C:\Users\ADMIN\Desktop\hrms_pirnav-master`) |
| **Authoritative Mobile Branch** | `Sarath-branch` |
| **Authoritative Mobile Commit** | `b779425` — *Finalized secure admin modules and release stabilization* |
| **Working-Tree Status at Audit Start** | Clean (`git status --short` returned empty prior to creating this report; Phases 0–7 are committed at `b779425`) |
| **Reference Web / Backend Repository** | EMS (`C:\Users\ADMIN\Documents\EMS`, read-only reference only) |
| **Reference EMS Branch & Commit** | `varsha-branch` at `c422269` (uncommitted `M Backend/Models/Ticket.cs` and untracked `.docx` files present; EMS untouched) |
| **Application Version (`app.json`)** | `1.0.3` (`package.json` `"version": "1.0.0"`, `android/app/build.gradle` `versionCode 1`, `versionName "1.0.0"`) |
| **Expo SDK** | `~54.0.37` (resolved config `sdkVersion: "54.0.0"`) |
| **React Native / React Version** | React Native `0.81.5` / React `19.1.0` |
| **Android Package / iOS Bundle ID** | `com.pirnav.hrms` |
| **URL Scheme** | `peoplehrsync` (configured in [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml)) |
| **Report Generation Date** | 2026-12-15 |
| **Report Scope** | Complete as-built static code & configuration audit of Employee and Admin mobile implementations, verified against `Sarath-branch` (`b779425`) and cross-checked read-only against EMS |
| **Author** | Generated from verified project source |

> **Verification Status Legend Used Throughout This Report**
> - **Confirmed current implementation:** Verified directly in current `Sarath-branch` (`b779425`) source files and/or local tests.
> - **Intentionally omitted / fail-closed:** Deliberately excluded or stripped at client boundary due to missing server authorization, missing tenant enforcement, or unsafe payload exposure.
> - **Backend-blocked:** Cannot be safely enabled in mobile until EMS server contracts/authorization/tenant isolation are fixed.
> - **Manual verification still required:** Code and local unit tests pass, but physical device/release-binary/live-network testing has not been run in this audit.
> - **Future optional scope:** Modules not implemented in mobile and outside the current release baseline (e.g., Super Admin mobile).

---

# 2. Executive Summary

PeopleHRSync is a React Native (Expo SDK 54) Human Resource Management System mobile application serving two distinct authenticated account types on a single unified sign-in screen:

1. **Employee Experience (`AccountType = 'Employee'`)**: Supports Dashboard metrics & birthdays, Attendance with on-device VisionCamera face alignment + double-blink liveness + backend face registration/verification + prefetched GPS geofence telemetry, Leave & WFH requests/cancellations, Company Holidays, My Teams (weekly WFO/WFH reporting schedules, Shift Swap, and Shift Change Requests), My Tickets (detail, comments/remarks, start/stop work timer, status update, attachments), Payslips (secure PDF preview/download/share), In-App Notifications + Android native FCM push registration/routing, Profile summary, and multi-step Employee Onboarding/Profile Editing (Personal, Bank, Education, Experience, Documents with local WebView OCR/BlazeFace validation, Review, plus Agreement & Salary API integrations).
2. **Admin Experience (`AccountType = 'Admin'`)**: Built incrementally across Phases 0–7 with strict fail-closed permission gating and session isolation. Includes Admin Dashboard & Permission-Driven Module Launcher (Phase 1), Roles & Screen Permissions + Individual Employee Restrictions (Phase 2), Operational Modules — Employees, Employee Details, Attendance, Leave/WFH Approvals, Unread Admin Notifications (Phase 3), Read-Only Organizational/Catalog Modules — Departments, Teams, Holidays, Clients, Projects, Assets, All Tickets, Onboarding Candidates (Phase 4), and Sensitive Read-Only Modules — Payroll PDF preview, Face Identity registration overview, Redacted Audit Logs (Phase 5).
3. **Intentionally Fail-Closed Scope (Phase 6 & Unsafe Phase 5)**: Six Phase 6 modules (`Performance`, `EmployeeExit`, `Employee Clearance`, `Exit Interview`, `Full & Final Settlement`, `Settings`) plus Phase 5 `Reports`, `Offer Letters`, `Relieving Letters`, Salary Structures, Payroll generation/mutation endpoints, and Face Identity sensitive images/actions are intentionally blocked and have no routes, API clients, or interactive launchers.

**Major Architectural Decisions:**
- **Strict Identity & Navigation Separation:** Employee and Admin sessions share one `AuthContext` backed by `expo-secure-store`, guarded by `sessionIdentity.js` JWT-claim verification and `sessionOperationGate.js`. `RootNavigator` mounts completely separate navigators (`AppDrawerNavigator`/`AppTabNavigator` for Employee vs `AdminNavigator` for Admin).
- **Defense-in-Depth Permission Enforcement:** `EmployeePermissionContext` (`/api/Permission`) and `AdminPermissionContext` (`/api/AdminPermission/allowed-modules`) remain isolated, fail closed on malformed/missing responses, and enforce guards at launcher, navigator, screen, and action levels. Client guards do **not** claim to replace server authorization.
- **Release Readiness:** Phase 7 stabilization verified **155/155** local Node tests passing and **135/135** JS/JSX files parsing cleanly. Final release recommendation remains **CONDITIONAL GO** pending physical device, signed binary, FCM, private PDF, and biometric attendance checks on live builds.

*Reference Integrity Statement:* `C:\Users\ADMIN\Documents\EMS` was used strictly as a read-only backend and web contract reference. No EMS file was modified.

---

# 3. Technology Stack

All versions below are verified directly from [package.json](package.json), [app.json](app.json), and Android Gradle/Manifest files.

| Layer | Technology / Package | Verified Version | Purpose in PeopleHRSync |
| --- | --- | --- | --- |
| **Runtime & Framework** | `expo` / `react-native` / `react` | `~54.0.37` / `0.81.5` / `19.1.0` | Managed-prebuild React Native runtime (`newArchEnabled: true`, Hermes enabled) |
| **Navigation** | `@react-navigation/native`, `stack`, `bottom-tabs`, `drawer` | `^7.3.14` / `^7.10.17` / `^7.18.14` / `^7.13.5` | Stack, Floating Bottom Tab, and Drawer navigation (Expo Router is **not** used) |
| **Gesture & Animation** | `react-native-gesture-handler`, `react-native-reanimated`, `react-native-screens`, `react-native-safe-area-context` | `~2.28.0` / `~4.1.1` / `~4.16.0` / `~5.6.0` | Drawer gestures, Reanimated/worklets runtime, native screens, safe-area insets |
| **Secure Storage** | `expo-secure-store` | `~15.0.8` | Encrypted token/user/timestamp/account-type/installation-ID persistence |
| **Notifications / FCM** | `expo-notifications`, Google Services (`google-services.json`) | `~0.32.17` | Native Android FCM token acquisition, channel `hrms_updates`, notification listeners |
| **Camera & Biometrics** | `react-native-vision-camera`, `react-native-vision-camera-face-detector`, `react-native-nitro-modules`, `react-native-worklets` | `^5.2.5` / `^2.1.0` / `^0.37.2` / `0.5.1` | Front camera preview, photo capture, real-time ML face bounds & eye-open probability liveness |
| **Location** | `expo-location` | `~19.0.8` | Foreground permission checks, high-accuracy GPS fix, reverse geocoding |
| **Documents, OCR & Files** | `expo-file-system`, `expo-sharing`, `expo-intent-launcher`, `expo-document-picker`, `expo-image-picker`, `expo-image-manipulator`, `react-native-webview` | `~19.0.24` / `~14.0.8` / `~13.0.8` / `~14.0.8` / `~17.0.11` / `~14.0.8` / `13.15.0` | Authenticated file download to private cache/docs, PDF preview/share, camera doc capture & compression, hidden WebView OCR/BlazeFace validation |
| **Media & UI Extras** | `expo-video`, `@react-native-community/datetimepicker`, `react-native-svg`, `expo-constants`, `expo-status-bar`, `expo-dev-client` | `~3.0.16` / `8.4.4` / `15.12.1` / `~18.0.14` / `~3.0.9` / `~6.0.21` | Startup logo MP4 animation, native date pickers, SVG charts/hero backgrounds, dev client |
| **Build & Patching** | `expo-build-properties`, `patch-package`, `babel-preset-expo` | `~1.0.10` / `^8.0.1` / `~54.0.10` | Android R8 minification/resource shrinking; `postinstall` applies `expo-video+3.0.16.patch` for Media3 1.9.0 compatibility |
| **Testing** | Node.js built-in test runner (`node --test`), `@babel/core` | Node `v24.14.1` (observed) | 22 `.test.cjs` suites (155 unit/contract/static integration tests) + Babel parse verification |

---

# 4. Repository and Feature Architecture

## 4.1 Directory Structure (Authoritative Key Paths)

```text
hrms_pirnav-master/
├── App.jsx                          # Root providers, StartupGate, RootNavigator
├── index.js                         # Gesture handler import & registerRootComponent(App)
├── app.json / eas.json              # Expo SDK 54 config & EAS build profiles
├── .env                             # Local EXPO_PUBLIC_* environment keys
├── google-services.json             # Firebase Android app config (secrets excluded)
├── plugins/withAdiRegistration.js   # Copies assets/adi-registration.properties to Android assets
├── patches/expo-video+3.0.16.patch  # Media3 1.9.0 PlayerId API compatibility patch
├── android/                         # Prebuilt Android Gradle/Kotlin/Manifest project
├── assets/                          # App icons, splash video MP4, header/icon logos, ADI props
├── docs/                            # checklists, backend risks, release readiness, this report
└── src/
    ├── app/navigation/              # RootNavigator, AuthNavigator, Drawer, Tabs, routeNames, refs
    ├── config/environment.jsx       # Strict EXPO_PUBLIC_API_BASE_URL reader
    ├── services/                    # Centralized apiClient.js & locationService.js
    ├── shared/                      # AppHeader, AppDrawerContent, FloatingTabBar, StartupAnimation, KeyboardTabBarGuard
    ├── theme/                       # Centralized colors, designTokens, typography
    └── features/
        ├── auth/                    # AuthContext, authApi, authStorage, sessionIdentity, sessionManager, sessionOperationGate, screens
        ├── permissions/             # EmployeePermissionContext, Gate, model, policy, lifecycle, API
        ├── admin/                   # AdminNavigator, AdminPermissionContext, Phases 1-6 screens/APIs/models
        ├── dashboard/               # Employee DashboardScreen, components, mappers, API
        ├── attendance/              # MyAttendanceScreen, AttendanceSelfieCamera, liveness/GPS/capture helpers
        ├── notifications/           # PushNotificationManager, pushNotificationService, NotificationsScreen, diagnostics
        ├── leave/                   # EmployeeLeavesScreen, leaveApi
        ├── holidays/                # MyHolidaysScreen, holidaysApi
        ├── teams/                   # TeamsScreen, TeamDetailsScreen, ShiftRequestModals, mappers, date utils
        ├── tickets/                 # MyTicketsScreen, ticketApi, ticketMappers
        ├── payslip/                 # PayslipScreen, payslipApi
        ├── profile/                 # ProfileScreen
        └── employees/               # EditEmployeeScreen, employeeProfileApi, mappers, DocumentValidationWebView, OCR rules
```

## 4.2 Dependency Direction & Component Relationships

Dependencies flow strictly downward from root wiring to feature modules, with shared infrastructure (`apiClient`, `sessionManager`, `theme`) acting as stable leaf services:

```mermaid
flowchart TD
    APP["App.jsx (SafeArea -> Auth -> EmpPerm -> AdminPerm -> StartupGate)"] --> ROOT["RootNavigator.jsx"]
    ROOT --> AUTH_NAV["AuthNavigator (Unauthenticated)"]
    ROOT --> EMP_NAV["AppDrawerNavigator -> AppTabNavigator (Employee)"]
    ROOT --> ADM_NAV["AdminNavigator (Admin)"]
    ROOT --> FCM["PushNotificationManager (Employee Android only)"]

    AUTH_NAV --> AUTH_CTX["AuthContext + sessionIdentity + authStorage"]
    EMP_NAV --> EMP_PERM["EmployeePermissionContext + Gate"]
    ADM_NAV --> ADM_PERM["AdminPermissionContext + AdminModuleGuard"]

    AUTH_CTX --> API["services/apiClient.js + environment.jsx"]
    EMP_PERM --> API
    ADM_PERM --> API
    EMP_NAV --> FEATURES["Employee Features (Dashboard, Attendance, Leave, Teams, Tickets, Payslip, Profile, EditEmployee)"]
    ADM_NAV --> ADM_FEATURES["Admin Features (Phases 1-5; Phase 6 Fail-Closed)"]
    FEATURES --> API
    ADM_FEATURES --> API
    API --> SESS_MGR["sessionManager.js (401 / Expiry Callback)"]
    SESS_MGR --> AUTH_CTX
```

*(For Word export: rendered as a formatted layered architecture flow table in Section 4.2 of the `.docx` deliverable.)*

---

# 5. Application Startup and Provider Order

## 5.1 Startup Sequence

1. **`index.js`** imports `react-native-gesture-handler` first (required before navigation initialization) and registers `App.jsx` via `registerRootComponent(App)`.
2. **`App.jsx`** wraps the application in a fixed provider hierarchy:
   - `SafeAreaProvider` (provides device safe-area insets; `StatusBar` dark-content).
   - `AuthProvider` (restores SecureStore session, validates token expiry and identity claims, manages login/logout lifecycle via `sessionOperationGate`).
   - `EmployeePermissionProvider` (subscribes to `AuthContext`; loads `GET /api/Permission` **only** when `accountType === 'Employee'` and `token` is set; immediately clears otherwise).
   - `AdminPermissionProvider` (subscribes to `AuthContext`; loads `GET /api/AdminPermission/allowed-modules` **only** when `accountType === 'Admin'` and `token` is set; immediately clears otherwise).
   - `StartupGate` (mounts `StartupAnimation`, playing bundled `assets/Pirnav_logo_Animation.mp4` muted via `expo-video`, holding up to `STARTUP_FAILSAFE_MS = 6500` ms until both `authReady` (`!isInitializing`) and video completion/error occur, then fading out over `250` ms before mounting children).
   - `RootNavigator` (routes to `AuthNavigator`, Employee `AuthenticatedNavigator`, or `AdminNavigator`, and mounts `PushNotificationManager` strictly for authenticated Employee Android non-Expo-Go sessions).

## 5.2 Why Provider Order Matters

- `AuthProvider` MUST sit outside `EmployeePermissionProvider` and `AdminPermissionProvider` because both permission providers read `{ accountType, token, user }` via `useAuth()`.
- Both permission providers MUST sit outside `StartupGate` and `RootNavigator` so permission restoration begins concurrently during the startup animation/splash and so both navigators and `PushNotificationManager` can read permissions via hooks (`useEmployeePermissions`, `useAdminPermissions`).
- Separating `EmployeePermissionProvider` and `AdminPermissionProvider` guarantees zero cross-contamination of cached permission modules when switching accounts.

---

# 6. Authentication Architecture

## 6.1 Unified Sign-In & Automatic Account Resolution

`LoginScreen.jsx` renders a single email/password form with **no** manual Employee/Admin account-type switcher. Resolution is orchestrated by `loginWithResolvedAccountType()` in [authApi.js](src/features/auth/authApi.js):

1. **Remembered-Account Hint:** On mount, `LoginScreen` reads `getRememberedCredentials()` (email and optional `accountTypeHint`, never password). If `rememberMe` is checked and the submitted normalized email matches the remembered email, `preferredAccountType` is passed.
2. **Endpoint Attempt Order:**
   - Default order: `[Employee, Admin]` (`POST /api/User/login` first, then `POST /api/Admin/login` if fallback is allowed).
   - Remembered Admin hint order: `[Admin, Employee]` (`POST /api/Admin/login` first).
3. **Strict Fallback Conditions (`shouldTryAlternateLogin`):** Fallback to the second endpoint occurs **only** when the first attempt returns `status === 401` AND the lowercase trimmed error message exactly matches one of `ALTERNATE_LOGIN_MESSAGES`:
   - `'invalid credentials'`
   - `'invalid credentials.'`
   - `'employee not found.'`
4. **Blocked Fallback Conditions:** Any non-401 error (e.g., `403`, `404`, `500`, `REQUEST_TIMEOUT`, `NETWORK_ERROR`) or a specific denial (such as `"Your role is inactive. Please contact the administrator."` which triggers a "Role Inactive" alert with an optional "Create New Account" button) **forbids** fallback to the alternate endpoint.
5. **Double-Rejection Normalization:** If both endpoints fail credential checks cleanly, `loginWithResolvedAccountType` returns a single normalized `{ success: false, status: 401, code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' }`.

## 6.2 Strict Identity Verification (`sessionIdentity.js`)

| Validation Check | Employee (`validateEmployeeIdentity`) | Admin (`validateAdminIdentity`) |
| --- | --- | --- |
| **JWT Claims Required** | `EmployeeId` / `employeeId` non-empty AND `role` / Microsoft `ROLE_CLAIM` non-empty | `AdminId` / `adminId` non-empty AND `role` / `ROLE_CLAIM` equals `'admin'` (case-insensitive) |
| **Role Exclusion / Requirement** | `tokenRole !== 'admin' && tokenRole !== 'superadmin'` | Both response `admin.role` AND JWT `tokenRole` MUST equal `'admin'` |
| **Response Match** | Response `employeeId`/`EmployeeId` matches JWT `EmployeeId` | Response `admin.id`/`Id` matches JWT `AdminId` exactly; `isActive !== false` |
| **`AdminId` Ambiguity Safeguard** | Employee payloads may carry `AdminId` as a tenant reference. `resolveStoredAccountType()` and `validateEmployeeIdentity()` **never** promote an Employee session to Admin based on `AdminId`. | Verified Admin session stores normalized `{ id, email, fullName, role, organizationId, organizationName, subscription }`. |

## 6.3 Authentication Sequence Diagram

```mermaid
sequenceDiagram
    participant U as LoginScreen
    participant API as authApi.js
    participant ID as sessionIdentity.js
    participant STORE as authStorage (SecureStore)
    participant CTX as AuthContext

    U->>API: loginWithResolvedAccountType(email, pw, hint)
    alt No Admin hint
        API->>API: POST /api/User/login (skipAuth: true)
        alt Success
            API->>ID: validateEmployeeIdentity(token, data)
        else 401 Invalid credentials / Employee not found
            API->>API: POST /api/Admin/login (skipAuth: true)
            API->>ID: validateAdminIdentity(token, data)
        else Inactive / 403 / 5xx / Network error
            API-->>U: Abort immediately (no fallback)
        end
    end
    U->>CTX: login(token, user, accountType)
    CTX->>ID: isValidStoredSessionIdentity()
    CTX->>STORE: saveUserSession(token, user, accountType, loginTime)
    CTX->>CTX: sessionOperationGate.begin() + startSessionTimer(105m)
    opt Employee Account
        CTX->>API: getMyEmployeeDetails() (async enrichment)
        CTX->>CTX: isCurrent(operationId) check before persisting/setting user
    end
```

## 6.4 Storage, Expiry, Concurrency & Corrupt-Session Fail-Closed Handling

- **SecureStore Keys ([authStorage.jsx](src/features/auth/authStorage.jsx)):** Uses dedicated `pirnav_*` keys for token, JSON user payload, login timestamp, account type, remember-me flag, remembered email, and remembered account-type hint, plus deletes legacy remembered-password storage (`removeLegacyRememberedPassword()` runs on restore and remember-save). *(Literal key strings withheld from external credential tables per security hygiene; no raw secret values stored.)*
- **Session Expiry (`SESSION_TIMEOUT_MS`):** Fixed client session window of `105 * 60 * 1000` ms (105 minutes) from `loginTime`. `sessionManager.js` sets a timer for remaining duration and checks expiry on `AppState` foreground transitions (`AuthContext.jsx`). Any expired or missing `loginTime` triggers `signOut({ reason: 'expired', showMessage: true })`.
- **Duplicate Sign-In & Async Stale Operation Protection:**
  - `loginAttempt.js` prevents double-tap login submissions (`claimLoginAttempt` / `invalidateLoginAttempt`).
  - `sessionOperationGate.js` (`revision` counter) invalidates in-flight session restore or async Employee profile enrichment whenever `restoreSession`, `login`, `signOut`, or unmount occurs.
- **Fail-Closed Corrupt Restoration:** On app startup, if `getUserSession()` finds no token, invalid JSON, expired timestamp, invalid account type, or failed `isValidStoredSessionIdentity()`, `restoreSession()` calls `clearUserSession()`, clears timers, and resets auth state to `null` (forcing `AuthNavigator`).
- **Forgot / Reset Password Scope:** `ForgotPasswordScreen.jsx` explicitly notes *"EMPLOYEE PASSWORD RECOVERY — Admins should use the web portal or contact Super Admin"*, calling `/api/User/forgot-password`, `/api/User/verify-otp`, and `/api/User/reset-password` (`CreateAccountScreen.jsx` calls `/api/Roles` and `/api/User/register` with a fallback static role list if `/api/Roles` fails — note hardcoded fallback `{ id: 1, name: 'Admin' }, { id: 4, name: 'Manager' }, { id: 5, name: 'HR Admin' }` in `CreateAccountScreen.jsx` L74-78).

---

# 7. Session and Account Isolation

- **Separate Navigation Trees:** `sessionNavigation.js` maps `(isAuthenticated, accountType)` strictly to `'admin'`, `'employee'`, or `'login'`. `RootNavigator` unmounts the previous navigator when switching account types.
- **Provider Isolation & Cleanup:** Both `EmployeePermissionProvider` and `AdminPermissionProvider` compute session keys from `accountType + token`. Any token or account-type change aborts/invalidates active permission requests (`requestIdRef`), clears `modules` to `[]`, and returns deny-all helpers until the new account's permissions verify cleanly.
- **Module-Level State Reset Across Screens:** Admin Phase 1–5 screens bind local state lifecycles to `identity = "${user?.id}:${token}"` (plus `requestRef` + `AbortController`) so switching Admin accounts or logging out wipes cached employees, payroll numbers, audit logs, and biometric metadata immediately.
- **FCM Account Isolation:** `PushNotificationManager` is mounted only when `shouldInitializeEmployeePush(isAuthenticated, accountType)` is true. Admin sessions skip native FCM device registration completely (`mobileAdminPhase0.test.cjs` explicitly asserts this). Manual Employee logout triggers best-effort `DELETE /api/user-notifications/devices/{installationId}` prior to clearing the session.
- **Phase 7 Session-Isolation Fix (Confirmed & Verified):** Previously, `AuthContext` checked only `mountedRef.current` before persisting `enrichAuthenticatedUser` (`getMyEmployeeDetails`) results. If an Employee logged out or switched to an Admin account while `/api/EmployeeFullDetail/my-details` was in flight, the late response could call `updateStoredUser` and `setUser` into the cleared or new session. Phase 7 introduced `createSessionOperationGate()` (`src/features/auth/sessionOperationGate.js`), incrementing the revision on `begin()` during `restoreSession`, `login`, `signOut`, and unmount, and verifying `isCurrent(operationId)` before every storage or state write. Covered by `src/features/auth/__tests__/sessionOperationGate.test.cjs` (3 tests).

---

# 8. API Architecture

All mobile network JSON calls route through the centralized [apiClient.js](src/services/apiClient.js) reading `environment.apiBaseUrl` from [environment.jsx](src/config/environment.jsx).

| Convention | Verified Implementation in Mobile |
| --- | --- |
| **Base URL** | `EXPO_PUBLIC_API_BASE_URL` (required at import; trailing slashes stripped; relative endpoints must start with `/`). Fails loudly if missing. |
| **Standard Headers** | `Accept: application/json`, `'ngrok-skip-browser-warning': 'true'`, `Authorization: Bearer <token>` (when `token` provided), `Content-Type: application/json` (omitted for `FormData`). |
| **Pre-Flight Session Validation** | When `token` is set and `!skipAuth && !isPublic && requiresAuth !== false`, checks stored/passed `authSession` expiry (`105` min). Expired sessions call `notifySessionExpired('expired')` and throw `code = 'SESSION_EXPIRED'` (`status = 401`) without hitting network. |
| **401 Handling** | On authenticated requests returning HTTP `401`, calls `notifySessionExpired('unauthorized')` and throws `SESSION_EXPIRED`. |
| **Error Classification** | Differentiates `403` (permission denied), `404`, `409`, `5xx`, `REQUEST_TIMEOUT` (AbortController, default `20000ms`; `45000ms` for attendance/face uploads; `8000ms` for FCM logout delete), and `NETWORK_ERROR`. Non-GET timeouts/network failures mark `error.isOutcomeUnknown = true` so callers reconcile rather than blind-retry. |
| **Request Cancellation & Stale Rejection** | Feature screens and providers pair `AbortController` (`signal` passed to `apiClient`) with monotonic `requestRef`/`requestId` counters to discard late responses. |
| **Duplicate Mutation Locks** | Ref-based single-flight locks across Login (`claimLoginAttempt`), Dashboard (`claimAdminDashboardRequest`), Roles (`claimMutation`), Leave (`mutationRef`), Payroll (`previewing !== null`), Attendance (`attendanceFlowLockRef`, `reasonSubmissionLockRef`), and FCM (`registrationQueue`). |
| **Debounced Server Search & Pagination** | Server-search screens (Admin Attendance `300ms`; Face Identity & Audit Logs `350ms`) debounce input before issuing API calls. Server pagination (`Page`/`PageSize` for Audit Logs, `pageNumber`/`pageSize` for Face Identity); bounded client pagination (`5` to `12` items/page) for unpaginated endpoints (`/api/Employees`, `/api/Roles`, Phase 4 catalogs, Employee Leaves/Tickets). |
| **Multipart Uploads & Private Downloads** | Attendance selfies, Face Registration/Verification, Leave/WFH attachments, Ticket status attachments, Employee document uploads, and Agreement signature uploads use `FormData`. Binary file previews/downloads (Payslips, Employee Docs, Agreements, Ticket attachments) use `expo-file-system/legacy` `FileSystem.downloadAsync` with `Bearer` headers — never embedding JWTs in URLs or filenames — and reject HTML/JSON error bodies disguised as 200 responses. |
| **Tenant / Identifier Rule** | Admin and Employee mobile endpoints **never** send client-chosen `organizationId` or tenant override headers; backend claims are expected to scope queries server-side. |

*Note:* [employeeProfileApi.js](src/features/employees/employeeProfileApi.js) contains a local `uploadForm` helper (L158–186) that calls `fetch(buildApiUrl(endpoint), ...)` directly for document/agreement multipart uploads instead of `apiClient.post`, bypassing `apiClient`'s 20s timeout/session-expiry handler (documents error code `'UPLOAD_HTTP_ERROR'`). Additionally, `FileSystem.downloadAsync` in `payslipApi.js` and `employeeProfileApi.js` handles headers directly (`payslipApi.js` triggers `notifySessionExpired('unauthorized')` on 401; `employeeProfileApi.js` throws `DOCUMENT_HTTP_ERROR` without calling `notifySessionExpired`).

---

# 9. Permission Architecture

## 9.1 Admin Permissions

- **Provider:** [AdminPermissionContext.jsx](src/features/admin/AdminPermissionContext.jsx)
- **Source Endpoint:** `GET /api/AdminPermission/allowed-modules` via [adminPermissionApi.js](src/features/admin/adminPermissionApi.js).
- **Normalization & Fail-Closed Rules ([adminPermissionModel.js](src/features/admin/adminPermissionModel.js)):**
  - Requires an array `modules`/`Modules` where every entry has non-empty `moduleName` and **strict booleans** (`=== true`) for `canAccess`, `canView`, `canAdd`, `canEdit`, `canDelete`.
  - Verifies returned `adminId` matches `user.id`/`user.Id` of the authenticated Admin session (`AdminPermissionContext` L40–48). Any mismatch, HTTP failure, or malformed record clears `modules` to `[]` (deny-by-default).
- **Enforcement Layers:** Dashboard Launcher (`viewableModules` filtered by `filterSafeAdminModules`), `AdminNavigator` (`AdminModuleGuard` wraps Phase 3–5 routes before mounting screen content), Screen guards (e.g. `AdminRolesScreen`, `AdminRolePermissionsScreen`), and Action guards (`canAdd`, `canEdit`, `canDelete` gating Role create, Permission saves, Leave/WFH Approve/Reject, Notification mark-read).

## 9.2 Employee Permissions

- **Provider:** [EmployeePermissionContext.jsx](src/features/permissions/EmployeePermissionContext.jsx)
- **Source Endpoint:** `GET /api/Permission` via [employeePermissionApi.js](src/features/permissions/employeePermissionApi.js).
- **Normalization ([employeePermissionModel.js](src/features/permissions/employeePermissionModel.js)):**
  - Expects a strict JSON array where every record has non-empty unique `moduleId` and `moduleName`, plus strict booleans (`typeof value === 'boolean'`) for `canAccess`, `canView`, `canAdd`, `canEdit`, `canDelete`. Any duplicate ID/name or non-boolean field fails the **entire** response closed (`modules = []`).
- **Canonical Module Names ([employeePermissionPolicy.js](src/features/permissions/employeePermissionPolicy.js)):**
  - `'Add Employee'` (`ROUTES.EDIT_EMPLOYEE`)
  - `'User Holidays'` (`ROUTES.MY_HOLIDAYS`)
  - `'User Attendance'` (`ROUTES.MY_ATTENDANCE`)
  - `'User Leave Management'` (`ROUTES.EMPLOYEE_LEAVES`)
  - `'User Payslip'` (`ROUTES.PAYSLIP`)
  - `'My Tickets'` (`ROUTES.MY_TICKETS`)
  - `'My Teams'` (`ROUTES.TEAMS_FLOW`, `ROUTES.TEAMS`, `ROUTES.TEAM_DETAILS`)
  - `'User Notifications'` (`ROUTES.NOTIFICATIONS`)
- **Lifecycle & Refresh:** Clears immediately on session change; refreshes automatically on foreground `AppState` resume if stale beyond `EMPLOYEE_PERMISSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000` ms (5 minutes).
- **Enforcement:** Drawer (`AppDrawerContent`), Floating Bottom Tabs (`FloatingTabBar`), AppHeader Notification Bell (`AppHeader`), Dashboard shortcuts (`DashboardScreen`), Notification deep-links (`PushNotificationManager`), and Direct Route mounting (`withEmployeePermission` -> `EmployeePermissionGate`).

## 9.3 Permission Hierarchy & Effective-Permission Calculation

In EMS (`RolePermissionService`, `UserPermissionService`, `PermissionService`) and mirrored in [adminRoleModel.js](src/features/admin/adminRoleModel.js):

> **Admin Ceiling** (`adminModules`) → **Role Permissions** (`rolePermissions`) → **Individual Employee Restrictions** (`effectivePermissions`)

- `applyAdminCeiling(permissions, adminModules)` clamps each action to `(admin.canAccess && admin[action]) && permission[action]`, and derives `canAccess = canView || canAdd || canEdit || canDelete`.
- `calculateEffectivePermissions(adminModules, rolePermissions, individualPermissions)` computes `Admin && Role && Individual` per action.
- **Confirmed EMS Gap:** In EMS `PermissionService.GetFinalPermissions`, user overrides are merged over role permissions and can introduce user-only modules absent from the role; `UserPermissionService` lacks full role-ceiling enforcement server-side. Mobile prevents exceeding ceilings in its UI/payload builders (`buildRolePermissionPayload`, `buildUserPermissionPayload`), while explicitly documenting that server enforcement remains required.

## 9.4 Critical Permission Distinctions

1. **Admin `Holidays` (Module ID `52`) vs Employee `User Holidays` (Module ID `70`):** Exact string matching is enforced (`employeePermissions.test.cjs`). Disabling Admin `Holidays` does not disable `User Holidays`.
2. **Admin `Teams` (no constant in `ModuleIds.cs`) vs Employee `My Teams`:** Completely separate modules, screens, and endpoints (`/api/Team` read-only vs `/api/Team/my-team`).
3. **Admin `All Tickets` (Module ID `72`) vs Employee `My Tickets` (Module ID `73`):** Admin `All Tickets` calls `GET /api/Ticket/GetAll` read-only; Employee `My Tickets` calls `GET /api/Ticket/MyTickets` with work/status/update actions.
4. **Admin `Payroll` (Module ID `64`) vs Employee `User Payslip` (Module ID `65`):** Admin `Payroll` lists `GET /api/PaySlip/recent`; Employee `Payslip` reads `GET /api/PaySlip/my`.
5. **Face Identity Parent (`81`) & Submodules (`82`–`85`):** Submodules are `82` (`View Registered Faces`), `83` (`Register Face`), `84` (`Re-register Face`), `85` (`View Verification History`). Grouped under `'Face Identity'` in Role/User Permission editors, while `AdminFaceIdentityScreen` is gated by parent `Face Identity` (`81`) and intentionally omits images/register/re-register/revoke/history because EMS `FaceRecognitionController.HasFaceIdentityAccessAsync` grants HR/Admin access before evaluating `82`–`85`.
6. **`EmployeeExit` vs `Full & Final Settlement`:** Web routes previously aliased settlement under `EmployeeExit`, whereas the canonical module name is `'Full & Final Settlement'`. Mobile Phase 6 refuses any alias and blocks **both** names fail-closed.

## 9.5 Complete Route-Permission Matrix

| Account | Route Name | Screen / Navigator | Canonical Module | Required Action | Launcher / Entry Guard | Navigator Guard | Screen Guard | EMS Backend Guard (Verified `varsha-branch`) | Mobile Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Employee | `Dashboard` | `DashboardScreen` | Core (none) | Authenticated Employee | Drawer & Tab | Separate Employee Stack | Safe sub-checks (`HOLIDAYS`, `TICKETS`, `LEAVES`, `ATTENDANCE`) | `[Authorize]` on controllers varies; `UserDashboard` inspected | Confirmed current implementation |
| Employee | `Profile` | `ProfileScreen` | Core (none) | Authenticated Employee | Tab Bar | Separate Employee Stack | Conditional Edit shortcut (`ADD_EMPLOYEE`) | `EmployeeFullDetail/my-details` has `[Authorize]` | Confirmed current implementation |
| Employee | `MyAttendance` | `MyAttendanceScreen` | `User Attendance` | `CanView` | Tab Bar & Drawer & Dashboard | `EmployeePermissionGate` | Blocked before mount | `AttendanceController` `[Authorize]` at actions; `[Permission]` mostly commented out | Confirmed current implementation |
| Employee | `EmployeeLeaves` | `EmployeeLeavesScreen` | `User Leave Management` | `CanView` | Tab Bar & Drawer & Dashboard | `EmployeePermissionGate` | Blocked before mount | `EmployeeLeaveController` User routes have `[Authorize]`/`[Permission]` commented out | Confirmed current implementation |
| Employee | `MyHolidays` | `MyHolidaysScreen` | `User Holidays` | `CanView` | Drawer & Dashboard card | `EmployeePermissionGate` | Blocked before mount | `HolidayController` `[Authorize]`/`[Permission]` commented out | Confirmed current implementation |
| Employee | `Payslip` | `PayslipScreen` | `User Payslip` | `CanView` | Drawer | `EmployeePermissionGate` | Blocked before mount | `PaySlipController` `[Authorize]` active | Confirmed current implementation |
| Employee | `MyTickets` | `MyTicketsScreen` | `My Tickets` | `CanView` | Drawer & Dashboard KPI | `EmployeePermissionGate` | Blocked before mount | `TicketController` lacks controller-level `[Authorize]`/`[Permission]` | Confirmed current implementation |
| Employee | `TeamsFlow` / `Teams` / `TeamDetails` | `TeamsFlowNavigator` | `My Teams` | `CanView` | Drawer & Push Tap | `EmployeePermissionGate` | `PushNotificationManager` re-checks `canView` | `TeamController` class `[Authorize]` active | Confirmed current implementation |
| Employee | `Notifications` | `NotificationsScreen` | `User Notifications` | `CanView` | `AppHeader` Bell | `EmployeePermissionGate` | Bell hidden + gated before mount | `UserNotificationController` `[Authorize]` active | Confirmed current implementation |
| Employee | `EditEmployee` | `EditEmployeeScreen` | `Add Employee` | `CanView` | Drawer child & Profile ActionCard | `EmployeePermissionGate` | Blocked before mount | Mixed (`EmployeeFullDetail` `[Authorize]`; Personal/Bank/Edu/Docs vary) | Confirmed current implementation |
| Admin | `AdminDashboard` | `AdminDashboardScreen` | Verified Admin Session | `Admin` Role & JWT | Root switch | `AdminNavigator` | Dashboard overview requires `OrganizationId > 0` | `DashboardController` missing `[Authorize]`; `Attendance` partially authorized | Confirmed current implementation |
| Admin | `AdminRoles` | `AdminRolesScreen` | `Roles` | `CanView` (+ `CanAdd`) | Dashboard Launcher | `AdminNavigator` | Screen-level `PermissionDenied` | `RolesController` `[Authorize]` + `[Permission(Roles, View/Add/Edit/Delete)]` active | Confirmed (Edit/Delete omitted) |
| Admin | `AdminPermissionRoles` / `RolePermissions` / `RoleEmployees` / `EmployeePermissions` | `AdminRoleScreens` | `Screen Permissions` | `CanView` (+ `CanEdit`) | Dashboard Launcher & Roles | `AdminNavigator` | Screen-level `PermissionDenied` & action switches | `RolePermissionController` `[Authorize]` + `[Permission]`; `UserPermissionController` missing class attributes | Confirmed current implementation |
| Admin | `AdminEmployees` / `AdminEmployeeDetails` | `AdminEmployeesScreens` | `Employees` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `EmployeeController` throws Unauthorized on missing claim; `EmployeeFullDetail` `[Authorize]` | Implemented Read-Only |
| Admin | `AdminAttendance` | `AdminAttendanceScreen` | `Attendance` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `AttendanceController` `/today` lacks explicit action `[Permission(Attendance)]` | Implemented Read-Only |
| Admin | `AdminLeave` | `AdminLeaveScreen` | `Leave Management` | `CanView` (+ `CanEdit`) | Dashboard Launcher | `AdminModuleGuard` | Guard + `canMutateRequest` | WFH `[Authorize]` + `[Permission]` active; Leave approve-reject still commented out | Implemented (Approve/Reject) |
| Admin | `AdminNotifications` | `AdminNotificationsScreen` | `Notifications` | `CanView` (+ `CanEdit`) | Dashboard Launcher | `AdminModuleGuard` | Guard + `canEdit` for mark-read | `AdminNotificationController` `[Authorize]` active (no `[Permission]`) | Implemented (Unread list + Read) |
| Admin | `AdminDepartments` | `AdminDepartmentsScreen` | `Departments` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `DepartmentController` `[Authorize]` + `[Permission]` active in EMS; mobile read-only | Implemented Read-Only |
| Admin | `AdminTeams` | `AdminTeamsScreen` | `Teams` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `TeamController` `[Authorize]`; `GetTeams()` omits principal pass | Implemented Read-Only |
| Admin | `AdminHolidays` | `AdminHolidaysScreen` | `Holidays` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `HolidayController` `[Authorize]`/`[Permission]` commented out | Implemented Read-Only |
| Admin | `AdminClients` | `AdminClientsScreen` | `Clients` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `ClientsController` `[Authorize]` + `[Permission]` active in EMS; mobile read-only | Implemented Read-Only |
| Admin | `AdminProjects` | `AdminProjectsScreen` | `Projects` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `ProjectsController` `[Authorize]`/`[Permission]` commented out | Implemented Read-Only |
| Admin | `AdminAssets` | `AdminAssetsScreen` | `Assets` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `AssetsController` `[Authorize]` + `[Permission]` active in EMS; mobile read-only | Implemented Read-Only |
| Admin | `AdminTickets` | `AdminTicketsScreen` | `All Tickets` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `TicketController` lacks `[Authorize]`/`[Permission]` | Implemented Read-Only |
| Admin | `AdminOnboarding` | `AdminOnboardingScreen` | `Onboarding List` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `OnboardingController` `[Authorize]` active | Implemented Read-Only |
| Admin | `AdminPayroll` | `AdminPayrollScreen` | `Payroll` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `PaySlipController` `[Authorize]` + `[Permission(Payroll)]` active | Implemented Read-Only (+PDF preview) |
| Admin | `AdminFaceIdentity` | `AdminFaceIdentityScreen` | `Face Identity` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `FaceRecognitionController` `[Authorize]` active; `82-85` bypass risk | Implemented Read-Only (summary/list) |
| Admin | `AdminAuditLogs` | `AdminAuditLogsScreen` | `Audit Logs` | `CanView` | Dashboard Launcher | `AdminModuleGuard` | Blocked before mount | `AuditLogsController` `[Authorize]` + Admin & permission check active | Implemented Read-Only (redacted) |
| Admin | *(None)* | *(Omitted)* | `Reports`, `Offer Letters`, Phase 6 x6 | Blocked | Removed from Launcher | No route registered | No screen exists | Commented auth / weak tenant scope / unsafe payloads | Intentionally omitted / Fail-closed |

---

# 10. Navigation Architecture

- **Root Switcher ([RootNavigator.jsx](src/app/navigation/RootNavigator.jsx)):** Renders `AppLoader` while `isInitializing`; otherwise switches cleanly between:
  1. `AuthNavigator` (Stack: `Login`, `ForgotPassword`, `VerifyOtp`, `ResetPassword`, `CreateAccount`)
  2. `AuthenticatedNavigator` -> `AppDrawerNavigator` (Employee)
  3. `AdminNavigator` (Admin)
- **Employee Navigation Map:**
  - `AppDrawerNavigator` contains single screen `MainTabs` (`AppTabNavigator`) with custom `AppDrawerContent` drawer menu (`Dashboard`, `My Holidays`, collapsible `Employees -> Add Employee Details`, `Payslip`, `My Tickets`, `My Attendance`, `Teams`, `Employee Leaves`). All drawer items except `Dashboard` filter on `canView(module)`.
  - `AppTabNavigator` sets `backBehavior="history"` and renders custom `FloatingTabBar` showing 4 visible tabs (`Dashboard`, `MyAttendance`, `EmployeeLeaves`, `Profile`) plus 6 tab-button-hidden routes reachable via Drawer/Dashboard/Header/Profile (`EditEmployee`, `MyHolidays`, `Payslip`, `MyTickets`, `Notifications`, `TeamsFlow`). `TeamsFlow` is a nested stack (`Teams` -> `TeamDetails`).
  - `KeyboardTabBarGuard` hides `FloatingTabBar` while software keyboard is opening (`800ms` failsafe) or visible (`keyboardWillShow`/`keyboardDidShow`).
  - `AppHeader` dynamically displays time-of-day greeting on `Dashboard`, screen title elsewhere, drawer/back button, and permission-gated Notification bell (`USER_NOTIFICATIONS`).
- **Admin Navigation Map:** Single `Stack.Navigator` (`headerShown: false`) starting at `AdminDashboard` with 21 registered sub-routes across Phases 2–5 (`AdminRoles`, `AdminPermissionRoles`, `AdminRolePermissions`, `AdminRoleEmployees`, `AdminEmployeePermissions`, `AdminEmployees`, `AdminEmployeeDetails`, `AdminAttendance`, `AdminLeave`, `AdminNotifications`, `AdminDepartments`, `AdminTeams`, `AdminHolidays`, `AdminClients`, `AdminProjects`, `AdminAssets`, `AdminTickets`, `AdminOnboarding`, `AdminPayroll`, `AdminFaceIdentity`, `AdminAuditLogs`). Admin screens use `AdminHeader` (back arrow + title/subtitle).
- **Notification Navigation:** Only authenticated Employee sessions with `canView('My Teams')` navigate via `navigateToTeamsFromNotification(refreshKey)` in [navigationRef.js](src/app/navigation/navigationRef.js). Unknown targets, unauthenticated taps, or denied modules are cleared and discarded safely. Admin notifications can route internally inside `AdminNotificationsScreen` via `getSafeAdminNotificationTarget` only when `permissions.canView(module)` is true.
- **Blocked & Logout Navigation:** Blocked modules (Phase 6, Reports, Letters) are absent from `AdminNavigator` and stripped from the launcher (`filterSafeAdminModules`). On logout (`token` becomes `null`), `RootNavigator` unmounts the authenticated tree and resets directly to `AuthNavigator` (`Login`).

---

# 11. Employee-Side Module Inventory

| Module | Purpose | Key Files | Verified Endpoints | Permission Key | Supported Actions | States & Safeguards | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Dashboard** | KPI summary, attendance stats/weekly chart, upcoming birthdays, recent activity, holidays, quick links | `DashboardScreen.jsx`, `DashboardComponents.jsx`, `dashboardMappers.jsx`, `dashboardApi.js` | `GET /api/user-dashboard`, `GET /api/Attendance/dashboard-attendance`, `GET /api/Employees/upcoming-birthdays` | Core (sub-cards gated by `My Tickets`, `User Holidays`, `User Attendance`, `User Leave Management`) | Pull-to-refresh, scoped section retry, Birthdays modal, Quick Actions | `FlatList` virtualized sections, `Promise.allSettled` partial resilience, `AbortController`, request ID check | Parsed (135/135); no dedicated unit test file |
| **Attendance & Biometrics** | Check-In/Out with face liveness & GPS, Today card, Settings, Period History | `MyAttendanceScreen.jsx`, `AttendanceSelfieCamera.jsx`, `attendanceApi.js`, `faceRecognitionApi.js`, 7 helper modules | `GET /api/Attendance/today`, `weekly`, `previous-week`, `current-month`, `previous-month`, `/api/Settings/attendance`, `/api/FaceRecognition/status`, `register`, `verify`, `POST /api/Attendance/checkin`, `checkout` | `User Attendance` | Check-In, Check-Out, checkout location-change reason retry, Face registration, Period tabs, Detail modal, Reconciliation verify | Double-blink liveness (`2` blinks), single capture lock, `5MB` selfie cap, GPS `<=200m` & `30s` freshness, duplicate locks, checkout ticket continuation | **42 tests** across 12 attendance/location/apiClient `.test.cjs` files |
| **Leave & WFH** | Apply Leave/WFH with optional file/photo attachment, list history, cancel pending | `EmployeeLeavesScreen.jsx`, `leaveApi.js` | `GET /api/EmployeeLeave`, `GET /api/EmployeeLeave/my-wfh`, `POST /api/EmployeeLeave`, `POST /api/EmployeeLeave/apply-wfh`, `DELETE /api/EmployeeLeave/{id}`, `PUT /api/EmployeeLeave/cancel-wfh/{id}` | `User Leave Management` | Apply Leave/WFH, pick document/image, view attachment, delete leave, cancel WFH, paginate (5/page) | Weekend-only date check, `FileSystem.downloadAsync` authenticated attachment viewer, sharing/intent launcher, confirmation alerts | Parsed cleanly |
| **Holidays** | View current-year organization holiday calendar | `MyHolidaysScreen.jsx`, `holidaysApi.js` | `GET /api/Holidays` | `User Holidays` | Pull-to-refresh, view today/upcoming/past badges | Strict current-year filter, date-only parsing without UTC shift, retry on error, empty state | Tested via `employeePermissions.test.cjs` (route denial) |
| **Teams** | View assigned team, weekly WFO/WFH reporting days, request shift swaps & shift changes | `TeamsScreen.jsx`, `TeamDetailsScreen.jsx`, `ShiftRequestModals.jsx`, `TeamsComponents.jsx`, `TeamRequestComponents.jsx`, `teamsApi.js`, `teamMappers.jsx`, `teamRequestMappers.js`, `teamDateUtils.js` | `GET /api/Team/my-team?date=`, `GET /api/Shift`, `GET /api/ShiftSwap`, `POST /api/ShiftSwap`, `POST /api/ShiftSwap/{id}/employee-accept`, `reject`, `GET/POST/DELETE /api/ShiftChangeRequest` | `My Teams` | View team & week navigation, submit/accept/reject Shift Swap, create/cancel Shift Change | Explicit vs missing schedule distinction, month-boundary schedule mapping, `notificationRefreshKey` auto-reload, 404/204 empty state | **5 tests** in `teamSchedule.test.cjs` |
| **My Tickets** | Manage assigned employee tickets, work timers, remarks, attachments | `MyTicketsScreen.jsx`, `ticketApi.js`, `ticketMappers.js` | `GET /api/Ticket/MyTickets`, `GET /api/Ticket/{id}`, `PUT /api/Ticket/Update/{id}`, `PUT /api/Ticket/UpdateStatus/{id}`, `DELETE /api/Ticket/{id}`, `POST /api/Ticket/start-work`, `stop-work`, `GET /api/Employees` | `My Tickets` | Filter/search/paginate (`5/page`), Start/Stop Work with remarks, Update Status with file upload, Edit/Delete (permission- & state-aware), View attachment | Rejects `file:`/`data:`/unsafe URLs; checks origin match in `resolveAttachmentUrl`; session expiry handling | Parsed cleanly |
| **Payslip** | View monthly salary breakdown, preview & download PDFs | `PayslipScreen.jsx`, `payslipApi.js` | `GET /api/PaySlip/my`, `GET /api/PaySlip/preview/{id}`, `GET /api/PaySlip/download/{id}` | `User Payslip` | View Gross/Deductions/Net summary, Preview PDF (cache dir), Download PDF (document dir), Share | Validates content-type (rejects HTML/JSON masquerade), resolves redirect JSON download URLs, maps 401/403/404/5xx safely | Parsed cleanly |
| **Notifications & FCM** | View inbox, mark read, enable Android notifications, handle FCM taps | `NotificationsScreen.jsx`, `notificationsApi.js`, `PushNotificationManager.jsx`, `pushNotificationService.js`, `notificationListModel.js`, `notificationRouting.js`, `notificationPermissionPolicy.js`, diagnostics panel | `GET /api/user-notifications`, `PUT /api/user-notifications/{id}/read`, `PUT /api/user-notifications/mark-all`, `POST /api/user-notifications/devices`, `DELETE /api/user-notifications/devices/{installationId}` | `User Notifications` (`My Teams` for tap deep-link) | Filter All/Unread/Read, paginate (`10/page`), mark read / mark all, OS permission prompt/Settings retry, upgrade onboarding card | Single-flight registration queue, rollout campaign `peoplehrsync-fcm-launch-v1`, diagnostics stripped of tokens/JWTs/PII | Covered in `mobileAdminPhase0.test.cjs` & `employeePermissions.test.cjs` |
| **Profile** | View employee summary, open Edit Employee, Privacy Policy & Account Deletion links, Logout | `ProfileScreen.jsx` | `GET /api/EmployeeFullDetail/my-details` | Core (Edit card requires `Add Employee`) | Refresh profile, navigate to `EditEmployee`, external HTTPS Privacy/Deletion links, Logout | Skeleton loading, error retry banner, masked placeholders, never exposes bank/salary | Parsed cleanly |
| **Onboarding / Edit Employee** | Multi-step profile wizard & document upload/OCR verification | `EditEmployeeScreen.jsx`, `employeeProfileApi.js`, `employeeProfileMappers.jsx`, `documentOcrValidation.js`, `DocumentValidationWebView.jsx` | `/api/EmployeeFullDetail/my-details`, `/api/Departments`, `/api/employeepersonalinfo`, `/api/EmployeeBankDetails`, `/api/EmployeeSalaryStructure`, `/api/EmployeeEducation`, `/api/EmployeeExperience`, `/api/EmployeeDocuments/*`, `/api/Agreement/*` | `Add Employee` | 6-step wizard (`Personal Info`, `Bank Info`, `Education`, `Experience`, `Documents`, `Review`); WebView local OCR (PDF.js + Tesseract.js) & BlazeFace passport photo check; camera doc compression (`<=500KB`); view/download docs | Unsaved navigation guard (`usePreventRemove`), strict PAN/Aadhaar masking helpers (`maskPan`, `maskLastFour`), keyword & face-count validation before upload | Parsed cleanly; note `employeeProfileApi.js` exposes Agreement & Salary endpoints verified in API service |

---

# 12. Attendance and Biometric Architecture

## 12.1 End-to-End Flow

1. **Status Check (`getFaceStatus`):** `MyAttendanceScreen` fetches `GET /api/FaceRecognition/status` alongside `/api/Attendance/today`, `/api/Settings/attendance`, and history. Normalizes `isRegistered`, `isRevoked`, `requiresReRegistration`, `requiresRegistration`, and `allowAlternativeAttendance`.
2. **Pre-Action Gate:**
   - **Check-In:** Checks device time against `checkInStartTime` (default `08:55:00`) as UI guard (backend authoritative) and ensures not already checked in.
   - **Check-Out:** Ensures checked in and not already checked out.
3. **Biometric Consent & Camera Permission:**
   - If `isRevoked`: blocked with Alert ("Contact HR or Admin").
   - If `requiresRegistration || requiresReRegistration`: opens Biometric Privacy Consent modal (`FACE_CONSENT_VERSION = '1.0'`), which upon user consent launches camera in `mode = 'registration'`.
   - Otherwise checks `getLocationPermissionStatus()`; prompts if needed (`continueLocationPermission` / Settings on `AppState` resume).
4. **GPS Prefetch & Shared Location Promise (`startAttendanceAttempt`):**
   - Upon `launchAttendanceCamera`, starts background prefetch `getCurrentLocation({ requestPermission: false, showAlerts: false, addressWaitMs: 500 })` stored on `attempt.locationPromise`.
   - On submission, `resolveAttendanceLocation(attempt)` checks `isUsableAttendanceLocation`: requires valid lat/lng, accuracy `<= 200` meters, and age `<= 30000` ms (`30s`). If stale/failed, performs foreground location fetch (`requestPermission: true, showAlerts: true, addressWaitMs: 500`). Note the `500ms` ceiling on `reverseGeocodeAsync` ensures slow geocoding never stalls attendance submission.
5. **VisionCamera + ML Face Alignment + Double-Blink State Machine (`AttendanceSelfieCamera.jsx`):**
   - Uses `react-native-vision-camera` (`CommonResolutions.FHD_4_3`, quality `0.84`) + `react-native-vision-camera-face-detector` (wrapped in `React.memo`). Unless `allowAlternativeAttendance` triggers `'manual'` mode, auto-capture requires:
     - **Face Alignment (`attendanceFaceAlignment.js`):** Single face only, finite bounds inside guide frame (`widthRatio` `0.44`–`1.08`, `heightRatio` `0.44`–`1.12`), centered (`|centerX|, |centerY| <= 0.14`), steady across `REQUIRED_STABLE_FACE_FRAMES = 3` consecutive fresh detections (`<= 800ms` stale window).
     - **Liveness Blink State Machine (`attendanceBlinkDetection.js`):** Requires `REQUIRED_BLINKS = 2` blinks transitioning `waiting-open` -> `open` (`left/right >= 0.68`) -> `closed` (`<= 0.35`) -> `open`, with closed duration `50ms`–`900ms` and `180ms` cooldown between blinks.
   - **Once-Only Capture & Watchdog (`attendanceAutoCapture.js`, `attendanceCaptureWatchdog.js`):** `claimAutoCaptureAttempt` claims the completion edge atomically (queuing if camera is not yet ready), `captureLockRef` prevents double capture, and `createCaptureWatchdog` warns at `5000ms` ("Still capturing...") and times out at `15000ms` (cleaning up any late photo).
6. **Selfie Preparation & Cleanup (`attendanceSelfieUtils.js`):** Copies photo into `${FileSystem.cacheDirectory}attendance-selfies/` as JPEG, rejects empty files or `> 5 MB` (`MAX_ATTENDANCE_SELFIE_BYTES`), and removes only files inside `SELFIE_DIRECTORY` after completion, failure, cancellation, or timeout.
7. **Face Registration vs Verification (`faceRecognitionApi.js` + `attendanceBiometricFlow.js`):**
   - **Registration:** `POST /api/FaceRecognition/register` (`ApprovedImage`, `ConsentAccepted`, `ConsentVersion='1.0'`, `BlinkVerified`, `BlinkCount`). Does not auto-mark attendance; closes into success modal and refreshes status.
   - **Verification:** `POST /api/FaceRecognition/verify` (`CapturedImage`, `AttendanceType: 'CheckIn'|'CheckOut'`, `BlinkVerified`, `BlinkCount`). Requires `verified === true` AND a non-empty `verificationId`, which is passed as `VerificationId` + `LivenessVerificationToken` in `buildAttendanceFormData` to Check-In / Check-Out.
8. **Check-In / Check-Out & Checkout Reason Continuation (`MyAttendanceScreen.jsx`):**
   - Submits `POST /api/Attendance/checkin` or `checkout` (with `/Attendance/...` 404 fallback, `45000ms` timeout).
   - **Geofence Location-Change Reason:** If Check-Out returns `requiresReason: true` or message containing `'location change'`, retains the captured selfie, location, and continued `verificationId`, opens the Location Change Reason modal (`min 10 chars`), and resubmits `checkOutAttendance` guarded by `REASON_SUBMISSION_STATE` (`IDLE -> SUBMITTING -> VERIFYING -> UNCONFIRMED | COMPLETED`).
   - **Reconciliation & Duplicate Protection:** On timeout, network error, 5xx, or "already checked in/out" conflict, calls `verifyCheckInRecorded` / `verifyCheckoutRecorded` (3 attempts, 1500ms interval against `getTodayAttendance`) or enters explicit `unconfirmedAttendance` recovery UI ("Verify attendance status").
9. **Media3 Compatibility Patch (`patches/expo-video+3.0.16.patch`):** Updates `expo-video` Android dependency `androidxMedia3Version` from `1.8.0` to `1.9.0` and updates `DefaultLoadControl.java` / `VideoPlayerLoadControl.kt` `getAllocator(PlayerId)` / `shouldContinuePreloading(PlayerId, ...)` signatures so startup MP4 playback compiles cleanly alongside VisionCamera/AndroidX dependencies. Applied automatically via `package.json` `"postinstall": "patch-package"`.

## 12.2 Biometric Attendance Sequence Diagram

```mermaid
sequenceDiagram
    participant E as Employee
    participant SCR as MyAttendanceScreen
    participant LOC as locationService
    participant CAM as AttendanceSelfieCamera
    participant FACE as FaceRecognition API
    participant ATT as Attendance API

    E->>SCR: Tap Check In / Check Out
    SCR->>FACE: Status pre-loaded (GET /api/FaceRecognition/status)
    alt Needs Registration / Re-Registration
        E->>SCR: Accept Consent v1.0
        CAM->>CAM: 3 stable frames + 2 blinks -> capture <= 5MB JPEG
        CAM->>FACE: POST /api/FaceRecognition/register
        FACE-->>SCR: Success (refresh status)
    else Active Profile
        par Background GPS Prefetch
            SCR->>LOC: getCurrentLocation (no prompt, 500ms geocode cap)
        and Liveness Camera Capture
            CAM->>CAM: Align (3 frames) + Double-Blink (2x) -> single capture
            CAM->>FACE: POST /api/FaceRecognition/verify
            FACE-->>CAM: { verified: true, verificationId }
        end
        SCR->>SCR: Validate GPS age <= 30s & accuracy <= 200m
        SCR->>ATT: POST /api/Attendance/checkin or checkout (Selfie + Lat/Lng + VerificationId)
        alt Checkout requires location-change reason
            ATT-->>SCR: { requiresReason: true, verificationId }
            E->>SCR: Enter reason (>= 10 chars)
            SCR->>ATT: Resubmit checkout with LocationChangeReason + VerificationId
        end
        SCR->>SCR: Cleanup cache selfie & refresh today/history
    end
```

---

# 13. Notifications and FCM

- **Native Token & Device Registration (`pushNotificationService.js`, `PushNotificationManager.jsx`):**
  - Enabled only when `EXPO_PUBLIC_ENABLE_FCM_PUSH === 'true'`, `Platform.OS === 'android'`, non-Expo-Go (`!IS_EXPO_GO`), authenticated, and `accountType === 'Employee'`.
  - Creates Android channel `hrms_updates` (`Importance.HIGH`, color `#087BAE`, vibration `[0, 250, 250, 250]`) prior to permission prompts.
  - Obtains native FCM device token (`Notifications.getDevicePushTokenAsync()`), generates/persists a UUID `installationId` in SecureStore, and registers via `POST /api/user-notifications/devices` (`{ installationId, platform: 'android', provider: 'fcm', deviceToken }`) on a serialized queue (`registrationQueue`) with `registrationGeneration` staleness checks and token-refresh listeners (`addPushTokenListener`).
  - Manual logout triggers `DELETE /api/user-notifications/devices/{installationId}` (`8000ms` timeout) and sets `blockedRegistrationSessionToken` so late events cannot re-register a signing-out session. Permission revocation invalidates registration cache without calling the terminal DELETE flow.
- **Permission Onboarding & Upgrade Rollout:** Evaluated by `notificationPermissionPolicy.js` for campaign `peoplehrsync-fcm-launch-v1`. Handles fresh OS prompt, ambiguous legacy `presented` state (`NotificationPermissionOnboardingCard.jsx` — non-blocking card offering "Not now" or "Enable notifications" / "Open Settings"), and `canAskAgain === false`.
- **Foreground, Background & Closed Behavior:** Foreground notifications trigger `setNotificationHandler` banner/list/sound and `emitNotificationRefresh()`. Taps (foreground/background/cold launch `getLastNotificationResponseAsync`) pass through `notificationRouting.js`, checking `type === 'TEAM_SCHEDULE_UPDATED'` or `screen === 'teams'`. Navigation proceeds only when authenticated as Employee AND `canView('My Teams')` is true; otherwise ignored and cleared safely.
- **Timing Diagnostics & EMS Cross-Check:** `getNotificationTimingInfo()` inspects `trigger.remoteMessage.notification.eventTime` vs `sentTime` against local clock (`> 7 days` old or `> 5 min` future flagged suspicious). **Verified EMS `varsha-branch` finding:** EMS [FcmNotificationService.cs](C:\Users\ADMIN\Documents\EMS\Backend\Services\FcmNotificationService.cs) (L94–110) currently assigns `EventTimestamp = DateTime.UtcNow` inside `AndroidConfig.Notification` for multicast notifications, whereas mobile [docs/android-notification-release-checklist.md](docs/android-notification-release-checklist.md) recommends omitting `event_time` for ordinary notifications to prevent bogus ages from clock/serialization mismatches.
- **Admin FCM & Unread-Count Limitation:** Admin sessions **skip** FCM registration entirely because EMS has no Admin FCM device registration contract (`AdminNotificationController` exposes only HTTP `GET`, `GET count`, `PUT read/{id}`, `PUT read-all`). Moreover, `AdminNotificationService.GetUnreadCount` counts globally instead of scoped cleanly, so mobile deliberately skips `/api/admin-notifications/count` and derives unread counts directly from the returned list in `AdminNotificationsScreen`.

---

# 14. Admin-Side Architecture Overview (As-Built Phases 0–7)

| Phase | Scope Delivered in Current `Sarath-branch` | Current Status |
| --- | --- | --- |
| **Phase 0** | Unified auto-resolved login, strict JWT/role identity validation (`AdminId` + `'Admin'`), SecureStore account-type isolation, `AdminPermissionContext`, `AdminNavigator` | **Confirmed current implementation** |
| **Phase 1** | `AdminDashboardScreen` (workforce KPIs, today's attendance overview, upcoming birthdays, activity, upcoming holidays), `OrganizationId > 0` scope guard, permission-filtered Module Launcher | **Confirmed current implementation** |
| **Phase 2** | Roles (`AdminRolesScreen`: list & create only), Screen Permissions (`AdminRolePermissionsScreen`: role permission matrix capped by Admin ceiling), `AdminRoleEmployeesScreen`, `AdminEmployeePermissionsScreen` (`Admin AND Role AND Individual`) | **Confirmed current implementation** |
| **Phase 3** | Operational modules: `AdminEmployeesScreen` + `AdminEmployeeDetailsScreen` (read-only whitelisted fields), `AdminAttendanceScreen` (read-only), `AdminLeaveScreen` (Approve/Reject Leave & WFH gated by `CanEdit`), `AdminNotificationsScreen` (unread list & mark-read gated by `CanEdit`) | **Confirmed current implementation** |
| **Phase 4** | 8 Read-Only Org/Catalog screens via shared `AdminCatalogScreen`: Departments, Teams, Holidays, Clients, Projects, Assets, All Tickets, Onboarding List | **Implemented read-only** (mutations omitted) |
| **Phase 5** | Sensitive Read-Only modules: `AdminPayrollScreen` (list + authenticated private-cache PDF preview), `AdminFaceIdentityScreen` (summary/list/detail metadata only), `AdminAuditLogsScreen` (server-paginated + field whitelist + recursive redaction). `Reports`, `Offer Letters`, Salary Structures, Manual/Gen Payroll, Face images/actions blocked | **Implemented read-only** / Partial block |
| **Phase 6** | Policy enforcement only (`adminPhase6Policy.js`): explicitly strips `Performance`, `EmployeeExit`, `Employee Clearance`, `Exit Interview`, `Full & Final Settlement`, `Settings` from launcher; zero routes, screens, or API clients exist | **Intentionally omitted / Fail-closed** |
| **Phase 7** | Release audit, confirmed P1 `sessionOperationGate` fix in `AuthContext`, regression verification (`155/155` tests), `mobile-admin-release-readiness.md` (`CONDITIONAL GO`) | **Confirmed current implementation** |

---

# 15. Admin Module Inventory

| Phase | Module | Mobile Status | Screen(s) | API Endpoints | Canonical Permission | Supported Actions | Mutations? | Sensitive Data Handling | Backend Risk Status | Manual Test Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Auth & Shell | Implemented | `LoginScreen`, `AdminNavigator` | `POST /api/Admin/login`, `GET /api/AdminPermission/allowed-modules` | Verified Admin JWT | Sign-in, restore, logout, navigation | N/A | SecureStore only | High (`AdminController` auth gaps) | Manual device required |
| 1 | Admin Dashboard | Implemented | `AdminDashboardScreen` | `GET /api/dashboard`, `/api/Attendance/admin-dashboard-overview`, `/api/Employees/upcoming-birthdays` | Verified Admin (`OrganizationId > 0` for overview) | View metrics, birthdays, launcher, refresh/retry | No | Valid zeros preserved | High (`DashboardController` no `[Authorize]`) | Manual device required |
| 2 | Roles | Implemented (Partial) | `AdminRolesScreen` | `GET /api/Roles`, `POST /api/Roles` | `Roles` (`CanView`, `CanAdd`) | List, search, paginate (10), Create role | **Yes** (`Create`) | Omits Edit/Delete (no org marker) | Medium (global role scope risk) | Manual device required |
| 2 | Screen Permissions | Implemented | `AdminRolePermissionsScreen`, `AdminRoleEmployeesScreen`, `AdminEmployeePermissionsScreen` | `GET /api/RolePermission/{role}`, `POST /api/RolePermission/save`, `GET /api/RolePermission/employees/{role}`, `GET /api/UserPermission/{id}`, `POST /api/UserPermission` | `Screen Permissions` (`CanView`, `CanEdit`) | Edit role permissions (capped), view role employees, edit user restrictions | **Yes** (`Save`) | Omits reset-to-defaults | High (`UserPermissionController` no auth; weak server ceiling) | Manual device required |
| 3 | Employees | Implemented Read-Only | `AdminEmployeesScreen`, `AdminEmployeeDetailsScreen` | `GET /api/Employees`, `GET /api/EmployeeFullDetail/{id}` | `Employees` | Search, status/dept/role filters, paginate (12), detail view | No | Excludes bank, salary, edu, exp, docs | High (`EmployeeFullDetail` aggregate exposure) | Manual device required |
| 3 | Attendance | Implemented Read-Only | `AdminAttendanceScreen` | `GET /api/Attendance/today?date=&status=&search=` | `Attendance` | Date filter, status chips, debounced search, summary, detail modal | No | Omits selfies/biometric internals | Medium (`GetAttendanceByDate` principal gap) | Manual device required |
| 3 | Leave Management | Implemented | `AdminLeaveScreen` | `GET /api/EmployeeLeave/all`, `/all-wfh`, `PUT /api/EmployeeLeave/approve-reject/{id}`, `/update-wfh-status/{id}` | `Leave Management` (`CanEdit` for actions) | Filter Leave/WFH & status, Approve/Reject pending with remark | **Yes** (Approve/Reject) | Attachment preview omitted | High (Leave approve attributes commented out) | Manual device required |
| 3 | Notifications | Implemented | `AdminNotificationsScreen` | `GET /api/admin-notifications`, `PUT /api/admin-notifications/read/{id}`, `/read-all` | `Notifications` (`CanEdit` for mark-read) | View unread list, safe-route tap, mark read / mark all | **Yes** (Mark Read) | Skips `/count`; no FCM token | Medium (Unread count bug; no `[Permission]`) | Manual device required |
| 4 | Departments | Read-Only | `AdminDepartmentsScreen` | `GET /api/Departments`, `/api/Departments/{id}` | `Departments` | Search, status filter, paginate (12), detail modal | No | Catalog fields only | Resolved/mitigated in EMS (`[Authorize]`+`[Permission]` active; mobile remains read-only) | Manual device required |
| 4 | Teams | Read-Only | `AdminTeamsScreen` | `GET /api/Team`, `GET /api/Team/{id}` | `Teams` | Search, engagement filter, paginate (12), detail modal | No | No member mutations | Medium (`GetTeams()` principal gap) | Manual device required |
| 4 | Holidays | Read-Only | `AdminHolidaysScreen` | `GET /api/Holidays` | `Holidays` (ID `52`) | Search, type filter, paginate (12), detail modal | No | Date-only parsing | High (`HolidayController` attrs commented) | Manual device required |
| 4 | Clients | Read-Only | `AdminClientsScreen` | `GET /api/Clients`, `/api/Clients/by-name/{name}` | `Clients` | Search, paginate (12), detail modal | No | Safe business fields | Active EMS auth, kept read-only | Manual device required |
| 4 | Projects | Read-Only | `AdminProjectsScreen` | `GET /api/Projects`, `/api/Projects/{id}` | `Projects` | Search, status filter, paginate (12), detail modal | No | Preserves project ID | High (`ProjectsController` attrs commented) | Manual device required |
| 4 | Assets | Read-Only | `AdminAssetsScreen` | `GET /api/Assets`, `/api/Assets/{id}` | `Assets` | Search, status filter, paginate (12), detail modal | No | Serial/assignee fields | Active EMS auth, kept read-only | Manual device required |
| 4 | All Tickets | Read-Only | `AdminTicketsScreen` | `GET /api/Ticket/GetAll`, `/api/Ticket/{id}` | `All Tickets` (ID `72`) | Search, status filter, paginate (12), detail modal | No | Omits attachments/assign/delete | High (`TicketController` no auth attrs) | Manual device required |
| 4 | Onboarding List | Read-Only | `AdminOnboardingScreen` | `GET /api/Onboarding/candidates` | `Onboarding List` | Search, status filter, paginate (12), summary flags | No | Omits sensitive sub-sections | Medium (`Onboarding` details lack guard) | Manual device required |
| 5 | Payroll | Read-Only | `AdminPayrollScreen` | `GET /api/PaySlip/recent`, `/api/PaySlip/preview/{id}` | `Payroll` (ID `64`) | Search, paginate (10), share/view private cached PDF (<=20MB) | No | Omits salary structure, gen, email, delete | High (ManualPaySlip & SalaryStructure exposed) | Manual device required |
| 5 | Face Identity | Read-Only | `AdminFaceIdentityScreen` | `GET /api/FaceRecognition/summary`, `/registrations`, `/registrations/{id}` | `Face Identity` (ID `81`) | Summary cards, debounced search, server page (10), metadata modal | No | Omits images, history, register, revoke, alt-att | High (submodules `82-85` bypass) | Manual device required |
| 5 | Audit Logs | Read-Only | `AdminAuditLogsScreen` | `GET /api/AuditLogs`, `/summary`, `/{id}` | `Audit Logs` (ID `74`) | Filters (search/module/action), server page (10), detail modal | No | Whitelist + recursive key/JWT redaction | Low (`[Authorize]` + Org + Perm active) | Manual device required |
| 5 | Reports & Letters | Blocked | *(None)* | *(Omitted)* | `Reports`, `Offer Letters` | Shows "Coming later" if in launcher; non-interactive | No | Completely blocked | Critical (commented auth / unscoped report) | N/A (Fail-closed) |
| 6 | Phase 6 (x6) | Fail-Closed | *(None)* | *(Omitted)* | `Performance`, `EmployeeExit`, `Employee Clearance`, `Exit Interview`, `Full & Final Settlement`, `Settings` | Filtered out of launcher completely via `filterSafeAdminModules` | No | Zero UI, route, or API client | Critical (missing auth, conditional tenant scope, PII/creds) | Verified by `adminPhase6.test.cjs` |

---

# 16. Admin Dashboard and Module Launcher

- **Endpoints & Scoping ([adminDashboardApi.js](src/features/admin/adminDashboardApi.js), [adminDashboardLifecycle.js](src/features/admin/adminDashboardLifecycle.js)):** Calls `GET /api/dashboard`, `GET /api/Attendance/admin-dashboard-overview`, and `GET /api/Employees/upcoming-birthdays`. Checks `hasOrganizationDashboardScope()` (`Number(organizationId) > 0`) before calling `/api/dashboard`; if absent, skips `/api/dashboard` with an explicit unavailability notice while attendance and birthdays proceed.
- **Valid Zero vs Unavailable ([adminDashboardModel.js](src/features/admin/adminDashboardModel.js)):** Distinguish strictly between `0` (`typeof value === 'number'`, rendered as `0`) and missing/non-numeric (`null`, rendered as `'—'`). Malformed responses return `{ valid: false }`. Birthdays use `formatAuthoritativeDate()` on `YYYY-MM-DD` strings directly without UTC shifts.
- **Partial Success Merging:** `mergeAdminDashboardSettledResults` (`Promise.allSettled`) preserves successful sections when sibling requests fail, allowing targeted per-section retry buttons (`scope: 'overview' | 'attendance' | 'birthdays'`). Pull-to-refresh preserves existing valid same-session data on failure.
- **Launcher Behavior:** `AdminDashboardScreen` filters `viewableModules` through `filterSafeAdminModules()`, removing all 6 Phase 6 module names. Modules matching `IMPLEMENTED_ADMIN_MODULE_ROUTES` render interactive chevron buttons; unimplemented server-granted modules (e.g., `Reports`, `Offer Letters`) render non-interactive `"Coming later"` badges.

---

# 17. Roles and Permission Management

Implemented in [AdminRoleScreens.jsx](src/features/admin/AdminRoleScreens.jsx), [adminRoleApi.js](src/features/admin/adminRoleApi.js), and [adminRoleModel.js](src/features/admin/adminRoleModel.js):

- **Role List & Creation (`AdminRolesScreen`):** Serves both `Roles` (`ADMIN_ROLES`) and `Screen Permissions` (`ADMIN_PERMISSION_ROLES`) entry points. Supports search, pagination (`10/page`), and creating a role (`CreateRoleModal` with `validateRoleName` <= 80 chars) when `canAdd('Roles')` is granted. **Role Edit & Delete are intentionally omitted** because `GET /api/Roles` omits `OrganizationId` and global system-role flags.
- **Role Permission Editor (`AdminRolePermissionsScreen`):** Fetches `GET /api/RolePermission/{roleName}`, applies `applyAdminCeiling`, groups rows via `groupPermissionRows` (consolidating Module IDs `81`–`85` under `'Face Identity'`), guards unsaved edits via `beforeRemove` confirmation (`useUnsavedGuard`), submits `POST /api/RolePermission/save`, and **reloads server state** (`await load()`) rather than trusting optimistic edits. Actions outside the Admin ceiling render disabled with *"Not granted to this Admin"*.
- **Role Employees & Individual Restrictions (`AdminRoleEmployeesScreen` -> `AdminEmployeePermissionsScreen`):** Lists role employees (`GET /api/RolePermission/employees/{roleName}`), then loads role + user permissions concurrently, calculates `Admin && Role && Individual`, labels sources (`Granted by role` vs `Restricted for employee`), disables grants beyond Role or Admin ceilings, and submits `POST /api/UserPermission`. Omits "Reset to Role defaults" due to lack of a verified delete/reset override endpoint.

---

# 18. Admin Operational Modules

- **Employees & Details (Read-Only):** `AdminEmployeesScreen` loads `/api/Employees`, filters by search/status/department/role, paginates (`12/page`). `AdminEmployeeDetailsScreen` fetches `/api/EmployeeFullDetail/{id}`, enforces strict identity verification (`normalized.details.employeeId === employeeId`), and whitelists only 12 safe work/contact fields — deliberately omitting bank, salary structure, education, experience, and document attachments.
- **Admin Attendance (Read-Only):** `AdminAttendanceScreen` queries `/api/Attendance/today?date=&status=&search=` with `300ms` debounce, local YYYY-MM-DD formatting (`getLocalDateInput`), summary counters (`present`, `absent`, `late`, `onLeave`, `total`), `12/page` pagination, and detail modal showing check-in/out addresses (omits attendance selfies).
- **Admin Leave & WFH (Interactive Approvals):** `AdminLeaveScreen` loads `/api/EmployeeLeave/all` and `/all-wfh` in parallel via `Promise.allSettled`. Only `Pending` requests with valid numeric IDs allow Approve (`ApproveAsLeave` / `ApproveAsWFH`) or Reject when `canEdit('Leave Management')` is true. Rejection requires a non-empty remark; submission uses double-confirmation Alert + `mutationRef` lock. Leave/WFH attachments show existence notice only (preview omitted cleanly).
- **Admin Notifications (Interactive Unread List & Mark-Read):** `AdminNotificationsScreen` loads unread notifications (`GET /api/admin-notifications`), derives count locally (avoiding broken `/count` endpoint), marks single/all read when `canEdit('Notifications')` is granted, and performs permission-checked navigation (`AdminLeave`, `AdminAttendance`, `AdminEmployees`).
- **Phase 4 Read-Only Catalog Modules (`AdminCatalogScreen`):** Uniform parameterized implementation for `Departments`, `Teams`, `Holidays`, `Clients`, `Projects`, `Assets`, `All Tickets`, and `Onboarding List`. Provides debounced/instant search, status chips, `12/page` pagination, detail modals (where safe detail endpoint exists), and an explicit banner noting why mutations are omitted.

---

# 19. Financial, Document, Biometric and Audit Modules

- **Admin Payroll (`AdminPayrollScreen` & `adminPayrollFiles.js`):**
  - Lists tenant-scoped recent payslips from `GET /api/PaySlip/recent`, searches, paginates (`10/page`), and displays Gross/Deductions/Net formatted cleanly via `formatMoney`.
  - PDF preview calls `/api/PaySlip/preview/{id}` via `getAdminPayslipPreview`, validates MIME `application/pdf`, enforces `<= 20 MB` (`MAX_ADMIN_DOCUMENT_BYTES`), stores only in `FileSystem.cacheDirectory`, opens via `Sharing.shareAsync`, and deletes temp files in `finally` and on unmount/account-change.
  - Omits salary structure CRUD (`EmployeeSalaryStructureController`), manual payslip generation (`ManualPaySlipController`), bulk generation/email/delete/export.
- **Admin Face Identity (`AdminFaceIdentityScreen`):**
  - Fetches `/api/FaceRecognition/summary` + server-paginated `/api/FaceRecognition/registrations` + `/registrations/{employeeId}` (`350ms` search debounce, `10/page`).
  - Omits registered images (`/registrations/{id}/image`), verification history, register/re-register, revoke, and alternative attendance endpoints due to EMS `HasFaceIdentityAccessAsync` sub-permission bypass risk (`82`–`85`).
- **Admin Audit Logs (`AdminAuditLogsScreen` & `adminPhase5Model.js`):**
  - Fetches `/api/AuditLogs`, `/api/AuditLogs/summary`, and `/api/AuditLogs/{id}` (`Page`/`PageSize=10`, filters for Search/Module/Action).
  - Applies strict safe-field whitelist (`actor`, `actorId`, `role`, `action`, `module`, `entity`, `entityId`, `description`, `method`, `statusCode`, `createdAt`, `oldValues`, `newValues`) and recursively redacts sensitive keys (`SENSITIVE_KEY` regex matching `password`, `passcode`, `token`, `secret`, `authorization`, `cookie`, `face`, `image`, `biometric`, `embedding`, `similarity`, `bank`, `accountnumber`, `taxid`, `government`, `aadhaar`, `pan`) and inline JWTs (`JWT_VALUE` -> `[REDACTED]`).
- **Blocked Financial/Document Modules:** `Reports` (`/api/reports/all`), `Offer Letters`, `Relieving Letters`, and `Settings` remain completely blocked with no mobile code.

---

# 20. Sensitive-Data Handling

| Category | Verified Mobile Protection Controls |
| --- | --- |
| **Passwords & JWTs** | Passwords never persisted (`removeLegacyRememberedPassword()` deletes old keys on startup/save); never logged. JWTs stored exclusively in `expo-secure-store`, sent only via `Authorization: Bearer` headers, never appended to URLs or filenames. |
| **AsyncStorage** | Confirmed **zero** AsyncStorage usage for secrets/tokens/sessions (`package.json` does not even depend on `@react-native-async-storage/async-storage`). |
| **Payroll & Salary** | Separated Employee (`/api/PaySlip/my`) vs Admin (`/api/PaySlip/recent`). Masked/formatted cleanly; no client-side salary fabrication; Admin salary structure edits blocked. |
| **Documents & PDFs** | Downloaded exclusively to app-private `cacheDirectory` / `documentDirectory` with filename sanitization (`sanitizeFilename`), MIME/HTML/JSON error rejection, and automatic cache deletion (`cleanupAdminDocument`, `deleteIfExists`). |
| **Biometric Data & Selfies** | Attendance selfies written to `${cacheDirectory}attendance-selfies/`, capped at `5 MB`, deleted on confirm/fail/cancel/timeout. Admin Face Identity never fetches or caches biometric face images/embeddings. |
| **Audit Payloads** | `redactAuditText` and `redactAuditValue` scrub JWTs and sensitive JSON keys before UI rendering. |
| **FCM Tokens & Diagnostics** | Native tokens/installation IDs never logged in production; `FcmRegistrationDiagnosticsPanel` & `updateFcmDiagnostics` emit status/code enums only (default disabled in EAS builds via `EXPO_PUBLIC_FCM_REGISTRATION_DIAGNOSTICS="false"`). |
| **Account Switching & Cleanup** | `clearUserSession()`, `AuthContext` operation gate, permission context clear, Admin screen `identity` resets, and `navigationReady` unmount clear all cross-account memory/cache state. |

---

# 21. Native and Expo Configuration

Verified from [app.json](app.json), [eas.json](eas.json), [AndroidManifest.xml](android/app/src/main/AndroidManifest.xml), [android/app/build.gradle](android/app/build.gradle), [android/build.gradle](android/build.gradle), [android/gradle.properties](android/gradle.properties), [plugins/withAdiRegistration.js](plugins/withAdiRegistration.js), and [patches/expo-video+3.0.16.patch](patches/expo-video+3.0.16.patch):

- **Identifiers & Architecture:** Name `PeopleHRSync`, slug `hrms-pirnav`, EAS Project ID `a6cc1c31-570d-4288-92b7-62c7937ff306`, Android package / iOS bundle ID `com.pirnav.hrms`, portrait orientation, `newArchEnabled: true`, Hermes enabled (`hermesEnabled=true`), `edgeToEdgeEnabled=true`.
- **Android Build Settings:** Release minification (`android.enableMinifyInReleaseBuilds=true`) and resource shrinking (`enableShrinkResourcesInReleaseBuilds=true`) configured via both `expo-build-properties` and `android/gradle.properties`. Google Services Gradle plugin `com.google.gms:google-services:4.4.1` applied with root `google-services.json`. *(Note: local `android/app/build.gradle` sets `versionCode 1` / `versionName "1.0.0"` and `signingConfig signingConfigs.debug` on release template for local builds, while EAS uses remote versioning `autoIncrement: true` and EAS-managed credentials.)*
- **Permissions (`AndroidManifest.xml` & Expo Plugins):** `INTERNET`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `CAMERA`, `VIBRATE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`, plus `RECORD_AUDIO` explicitly stripped via `tools:node="remove"`! `POST_NOTIFICATIONS` merged by `expo-notifications` (`color: #087BAE`, `defaultChannel: hrms_updates`).
- **Config Plugins:** `@react-native-community/datetimepicker`, `expo-image-picker`, `expo-camera`, `./plugins/withAdiRegistration` (copies `assets/adi-registration.properties`), `expo-build-properties`, `expo-notifications`.
- **EAS Build Profiles (`eas.json`):** `development` (devClient, internal), `preview` (APK, internal), `fcm-test` (extends `preview`), `production` (`autoIncrement: true`), `verification` (extends `production`, APK). All profiles set `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_ENABLE_FCM_PUSH="true"`, `EXPO_PUBLIC_FCM_REGISTRATION_DIAGNOSTICS="false"`.
- **Patch Lifecycle:** `postinstall` runs `patch-package` applying `patches/expo-video+3.0.16.patch`.

---

# 22. Testing Architecture and Results

All tests reside under feature `__tests__/` directories using Node's native test runner (`node:test`, `.test.cjs`). No external Jest or RNTL runtime is used; components, navigators, stores, and policies are verified through deterministic module/contract/AST/static assertions.

## 22.1 Direct Verification Executed During This Audit (2026-12-15)

| Verification Command | Result Observed | Details / Notes |
| --- | --- | --- |
| `node --test <all 22 .test.cjs files>` | **PASSED (155 passed, 0 failed, 0 skipped)** | Ran in `21s` (`15878.34ms` test runner); covered all 22 test files across `admin`, `attendance`, `auth`, `permissions`, `teams`. |
| Babel JS/JSX Parse Check (`@babel/core` + `babel-preset-expo`) | **PASSED (135 / 135 files parsed, exit 0)** | Parsed `App.jsx`, `index.js`, and all `133` `.js`/`.jsx` source files under `src/`. |
| `$env:EXPO_NO_TELEMETRY='1'; npx.cmd expo config --json` | **PASSED (exit 0)** | Resolved SDK `54.0.0`, version `1.0.3`, package `com.pirnav.hrms`, `newArchEnabled: true`, all 6 plugins. |
| `git diff --check` | **PASSED (exit 0)** | Zero whitespace errors prior to report creation (and re-verified post-write). |
| `npx.cmd expo-doctor` | **NOT COMPLETED (offline/sandbox `ENOTFOUND`)** | `expo-doctor` is not in local `devDependencies`; `npx` attempted network fetch to `registry.npmjs.org` (`ENOTFOUND`). Historical baseline note: [docs/mobile-admin-release-readiness.md](docs/mobile-admin-release-readiness.md) recorded `18/18` checks passing during Phase 7. |

*No Metro bundler, APK/AAB build, emulator, live device test, or live API call was executed during this audit.*

---

# 23. Backend Risk Register

Consolidated from [docs/mobile-admin-phase-0-backend-risks.md](docs/mobile-admin-phase-0-backend-risks.md) and verified against EMS (`C:\Users\ADMIN\Documents\EMS`, `varsha-branch` `c422269`) controllers. **Note:** EMS `varsha-branch` shows incremental fixes in selected controllers (e.g., `DepartmentController`, `ClientsController`, `AssetsController`, `RolesController`), while the mobile app conservatively keeps affected management modules read-only until uniform server verification completes.

| Risk ID | Module | EMS Controller / Endpoint | Risk Description | Mobile Mitigation | Required Backend Action | Severity | Current Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| BR-01 | Admin Identity | `AdminController` (`/api/Admin`) | Admin list/status endpoints lack class `[Authorize]`; token identity & active/tenant checks must be uniform | Verifies JWT `AdminId` + `'Admin'` role + active flag; never promotes Employee `AdminId` | Enforce `[Authorize(Roles="Admin")]` + tenant validation | High | Open |
| BR-02 | Admin Dashboard | `DashboardController`, `AttendanceController` | `/api/dashboard` & `/admin-dashboard-overview` lack explicit `[Authorize]`/`[Permission]`; `DateTime.UtcNow.Date` vs `DateTime.Today` drift; unscoped fallback when `OrganizationId <= 0` | Skips `/api/dashboard` unless `OrganizationId > 0`; displays date-only values unchanged | Add `[Authorize]`, fail closed without `OrganizationId`, unify timezone | High | Open |
| BR-03 | Roles & Permissions | `RolesController`, `RolePermissionController`, `UserPermissionController` | `UserPermissionController` lacks class `[Authorize]`/`[Permission]`; role lookups by name risk cross-tenant collision; `GET /api/Roles` omits `OrganizationId` & system flag; `POST /api/UserPermission` ceiling validation incomplete | Omits Role Edit/Delete & Reset overrides; computes `Admin && Role && Individual` client ceiling; reloads server state | Add `[Authorize]` + `[Permission]`, org-scope by ID, enforce Role+Admin ceilings server-side | High | Partial (`RolesController` secured in EMS; `UserPermission` open) |
| BR-04 | Employee Effective Perms | `PermissionService.GetFinalPermissions` | Merges user-only modules absent from Role without strict ceiling | Consumes `GET /api/Permission` fail-closed; client never grants extra actions | Enforce `Admin && Role && User` effective ceiling server-side | High | Open |
| BR-05 | Employee Details & Dir | `EmployeeController`, `EmployeeFullDetailController` | Unpaginated `/api/Employees`; `EmployeeFullDetail/{id}` exposes sensitive bank/personal/edu/exp sections with ownership checks incomplete | Bounded client pagination (12); whitelists only 12 work/identity fields in Admin view | Paginate `/api/Employees`, apply `[Permission(Employees, View)]`, redact/scope detail DTO | High | Open |
| BR-06 | Admin Attendance | `AttendanceController` (`today`) | Controller lacks explicit `Attendance` `[Permission]`; list service principal forwarding incomplete | Read-only screen; omits selfies & edit mutations | Enforce `[Permission(Attendance, View)]` & principal-derived tenant scope | Medium | Open |
| BR-07 | Leave & WFH | `EmployeeLeaveController` | Leave `approve-reject/{id}` still has `[Authorize]`/`[Permission]` commented out (WFH active); attachments lack dedicated secure MIME contract | Hides mutation unless `CanEdit`; omits attachment preview | Uncomment/enforce `[Authorize]` & `[Permission(LeaveManagement, Edit)]` on Leave + add secure attachment MIME endpoint | High | Partial (WFH active; Leave commented) |
| BR-08 | Admin FCM & Count | `AdminNotificationService`, no Admin FCM endpoint | No Admin device registration contract; `GetUnreadCount` queries global table without filter | Skips FCM for Admin; ignores `/count`; derives count from `/api/admin-notifications` list | Fix `GetUnreadCount` org filter; add Admin FCM registration contract if push desired | Medium | Open |
| BR-09 | Org / Catalog Modules | `Holiday`, `Projects`, `Ticket`, `Team` | `Holiday`, `Projects`, `Ticket` controllers have auth/perm attributes commented out or missing; `TeamController.GetTeams()` omits principal; `Departments`/`Clients`/`Assets` historically exposed | All 8 Phase 4 modules strictly read-only; no mutations or ticket attachments/deletes | Complete `[Authorize]` + `[Permission]` + claim-based org filtering across all Phase 4 controllers | High | Partial (`Dept`/`Clients`/`Assets` active in EMS `varsha-branch`; others open) |
| BR-10 | Payroll & Salary | `EmployeeSalaryStructureController`, `ManualPaySlipController` | Unauthenticated/commented permissions on salary structures & manual payslip endpoints | Salary structures, generation, email, export, delete completely omitted; only `recent` + private PDF preview exposed | Add `[Authorize]` + `[Permission(Payroll)]` + org scoping across all payroll/salary endpoints | Critical | Open |
| BR-11 | Reports & Letters | `ReportsController`, `OfferLetter`, `RelievingLetter`, `Agreement` | Auth/permission attributes commented out on Reports & Letters; `/api/reports/all` unscoped | Reports, Offer Letters, Relieving Letters completely omitted/blocked | Restore auth, permissions, and strict org filtering | Critical | Open |
| BR-12 | Face Identity | `FaceRecognitionController` | `HasFaceIdentityAccessAsync` short-circuits HR/Admin before checking granular sub-modules `81`–`85` | Exposes read-only summary/list/detail only; omits face images, history, register, re-register, revoke, alt-attendance | Enforce exact `ModuleIds` `82`–`85` independently without HR/Admin bypass | High | Open |
| BR-13 | Phase 6 Blockers | `PerformanceDashboard`, `Cycle`, `Goal`, `Appraisal`, `EmployeeResignation`, `Clearance`, `ExitInterview`, `FullFinalSettlement`, `SettingsController` | Missing controller auth or action permissions; conditional/missing tenant filters; `EmployeeResignation` checks `AdminId` actor before `EmployeeId`; Settlement web route aliases `EmployeeExit`; `SettingsController` mixes org & email credential settings with no class auth | Entire Phase 6 omitted fail-closed (zero routes, launchers, APIs, caches) | Implement full auth, canonical permissions, fail-closed tenant queries, and secret separation before mobile rollout | Critical | Blocked |
| BR-14 | Employee FCM Event Time | `FcmNotificationService.cs` | Currently sets `EventTimestamp = DateTime.UtcNow` on Android multicast FCM notifications; must never serialize default/epoch/invalid timestamps | Mobile `getNotificationTimingInfo` flags suspicious timestamps in diagnostics; cannot override killed-app shade timestamps | Per [android-notification-release-checklist.md](docs/android-notification-release-checklist.md), omit `EventTimestamp` (`event_time`) on ordinary notifications or validate rigorously | Medium | Active watch item |

---

# 24. Implemented, Read-Only, Blocked and Future Scope

- **Fully Implemented (with interactive mutations where safe):**
  - Unified Auth (`Login`, OTP recovery for Employee, Register), Session & Identity Guard (`sessionOperationGate`), Permission Contexts (Employee + Admin)
  - Employee Modules: Dashboard, Biometric Attendance & Face Registration, Leave & WFH (apply/cancel/delete), Holidays, Teams + Weekly Schedule + Shift Swap/Change Requests, My Tickets (work timer, status/remarks/edit/delete/attachments), Payslips (preview/download), Notifications & Android FCM, Profile, Edit Employee (6-step onboarding + local OCR/face photo validation)
  - Admin Modules: Dashboard + Launcher, Roles (list/create), Screen Permissions (role matrix + employee individual restrictions), Leave & WFH Approvals, Admin Notifications (unread + mark-read)
- **Implemented Read-Only (Mutations Intentionally Omitted):**
  - Admin Employees & Details (whitelisted fields)
  - Admin Attendance (daily list + detail modal)
  - Admin Phase 4 Catalogs: Departments, Teams, Holidays, Clients, Projects, Assets, All Tickets, Onboarding Candidates
  - Admin Payroll (recent list + private-cache PDF preview)
  - Admin Face Identity (summary/list/detail metadata)
  - Admin Audit Logs (server-paginated + redacted detail modal)
- **Intentionally Blocked / Fail-Closed:**
  - All Phase 6 Modules: `Performance`, `EmployeeExit` (Resignations), `Employee Clearance`, `Exit Interview`, `Full & Final Settlement`, `Settings`
  - Sensitive Phase 5 Surfaces: `Reports`, `Offer Letters`, `Relieving Letters`, Employee Salary Structures (Admin), Payroll generation/email/export/delete, Face Identity images/history/register/revoke/alt-attendance, Role Edit/Delete, Role override reset, Leave/Ticket Admin attachments
- **Future Optional Scope:**
  - **Super Admin Mobile** (confirmed absent from mobile routes/auth; `validateEmployeeIdentity` rejects `superadmin` and `validateAdminIdentity` strictly requires `'admin'`)
  - Admin FCM push registration (awaiting backend Admin device token contract)
  - Enabling Phase 4–6 modules and Role/Salary mutations once EMS resolves Backend Risk Register items BR-01 through BR-13

---

# 25. Release Readiness

- **Phase 7 Audit Summary & Defect Status:** Phase 7 resolved the sole confirmed P1 lifecycle defect (`sessionOperationGate` protecting async Employee profile enrichment across session boundaries). **Zero P0 or P1 mobile defects** remain open in static analysis or local tests.
- **Local Verification Results (Re-verified 2026-12-15):**
  - Node Test Suite: **155/155 passed** (`0` failed, `0` skipped) across `22` `.test.cjs` files.
  - Babel Parse Check: **135/135 JS/JSX files parsed** cleanly.
  - Expo Config Resolution: Passed (`sdkVersion: 54.0.0`, `version: 1.0.3`, `com.pirnav.hrms`).
  - `expo-doctor`: Offline check could not query `registry.npmjs.org` (`ENOTFOUND`); historical Phase 7 report recorded `18/18` passing.
- **Mandatory Manual Verification Remaining Before Store Rollout:**
  - Signed release APK/AAB & iOS IPA smoke testing against authorized staging/production API (`EXPO_PUBLIC_API_BASE_URL`).
  - Physical Android & iOS lifecycle: slow-network login, Admin fallback, rapid logout/account switching, OS back-navigation post-logout, small-screen layout/keyboard/touch-target checks.
  - Real-device Android FCM (`fcm-test` -> `production` profile): fresh install permission, legacy upgrade onboarding card, notification shade timestamps (verify `event_time` fix on live backend), foreground/background/killed-app tap routing to `Teams`, permission denial on blocked modules.
  - Biometric Attendance hardware test: VisionCamera preview initialization, 2-blink capture, `<= 5 MB` upload, GPS `200m` / `30s` handling, checkout location-change reason flow, startup MP4 + Media3 release stability.
  - Secure PDF preview/download/share & temporary cache cleanup (`PayslipScreen`, `AdminPayrollScreen`, `EditEmployeeScreen`).
- **Release Versioning & Artifact Steps (Not Performed Here):** Updating `versionCode` / `app.json` version (if bumped beyond `1.0.3`), EAS production signing & AAB build, and Google Play / App Store submission remain manual release actions.
- **Final Recommendation:** **CONDITIONAL GO** — Ship mobile binaries **only after** physical-device/release-artifact checks pass, keeping all Phase 6 and unsafe Phase 5 modules blocked until EMS backend security hardening is verified.

---

# 26. Developer Handoff Guide

- **Running Locally:** Configure `.env` with `EXPO_PUBLIC_API_BASE_URL`, `EXPO_PUBLIC_ENABLE_FCM_PUSH`, and `EXPO_PUBLIC_FCM_REGISTRATION_DIAGNOSTICS=false`. Run `npm install` (which triggers `postinstall` `patch-package` for Media3) and `npx expo start` / EAS dev client (`development` profile) — note VisionCamera/Nitro/Notifications require a native dev build (`expo-dev-client`), not Expo Go.
- **Session Mechanics:** Never store passwords or secrets in AsyncStorage or logs. Read auth via `useAuth()`, pass `token` and `signal` to `apiClient`, and respect `SESSION_EXPIRED` / `sessionOperationGate`.
- **Adding a New Employee Module:**
  1. Register route name in `src/app/navigation/routeNames.jsx` and map canonical EMS module name in `src/features/permissions/employeePermissionPolicy.js`.
  2. Create `<feature>Api.js` (using `apiClient`) and pure `<feature>Model.js` normalizers failing closed on malformed arrays/types.
  3. Wrap route screen inside `AppTabNavigator` with `withEmployeePermission(Screen, EMPLOYEE_MODULES.X)` (using `EmployeePermissionGate`). Add Drawer/Dashboard entry gated by `canView(...)`.
  4. Add unit + navigation-gate tests in `__tests__/` and update permission/navigation assertions.
- **Adding or Unlocking an Admin Module (Especially Phase 4–6):**
  1. **Mandatory Pre-Check:** Audit the target EMS Controller + Service in `C:\Users\ADMIN\Documents\EMS` first for `[Authorize]`, `[Permission(ModuleId, Action)]`, claim-derived `OrganizationId` tenant isolation, and absence of secrets/unredacted PII. Document findings in `docs/mobile-admin-phase-0-backend-risks.md`. If unsafe, **keep blocked fail-closed**.
  2. Add canonical module constant (matching EMS `ModuleIds` name verbatim, never aliasing), route in `routeNames.jsx`, `IMPLEMENTED_ADMIN_MODULE_ROUTES` entry in `AdminDashboardScreen.jsx`, and `guardedScreen(...)` in `AdminNavigator.jsx` using `AdminModuleGuard`.
  3. Key screen state on `identity = "${user?.id}:${token}"`, use `requestRef` + `AbortController`, sanitize errors (`403` distinct from network), and add phase unit tests covering guard denial, state wipe on switch, and read/mutation limits.
- **Never Hardcode:** API base URLs, JWTs, FCM tokens, test passwords, client-side `organizationId` query parameters, or fallback Admin roles outside explicit server contracts.

---

# 27. QA Test Matrix

| Test ID | Account | Module | Preconditions | Test Steps | Expected Result | Priority | Automation Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| QA-01 | Employee | Auth / Login | Valid Employee credentials | Enter credentials on `LoginScreen`, tap Sign In | Calls `/api/User/login` only, opens Employee Dashboard, registers FCM (Android) | P0 | Unit mocked (`mobileAdminPhase0.test.cjs`) |
| QA-02 | Admin | Auth Fallback | Valid Admin email not remembered | Enter Admin email/pw, tap Sign In | `/api/User/login` returns 401 `Invalid credentials`, falls back to `/api/Admin/login`, opens Admin Dashboard | P0 | Unit mocked (`mobileAdminPhase0.test.cjs`) |
| QA-03 | Employee | Auth Negative | Role inactive or 5xx error on Employee login | Attempt login | No fallback to `/api/Admin/login`; shows Role Inactive / server error | P0 | Unit mocked (`mobileAdminPhase0.test.cjs`) |
| QA-04 | Both | Session Restore & Timeout | Logged-in session >= 105 mins old or corrupted JSON | Launch or foreground app | Fails closed, clears SecureStore keys, routes cleanly to `Login` | P0 | Unit mocked (`mobileAdminPhase0.test.cjs`) |
| QA-05 | Both | Account Switching & Gate | Slow network during Employee login -> immediate Logout / Admin login | Trigger slow `/my-details` then logout | Old profile response rejected by `sessionOperationGate`; zero Employee data leaks | P0 | Unit tested (`sessionOperationGate.test.cjs`) |
| QA-06 | Employee | Permission Grants/Denials | Disable `User Holidays` in Admin; keep `Holidays` on | Open Employee Drawer, Dashboard, `MyHolidays` | `My Holidays` hidden from Drawer/Dashboard; direct nav blocked before mount (`MyHolidaysScreen` unmounted) | P0 | Unit tested (`employeePermissions.test.cjs`) |
| QA-07 | Admin | Direct Route Guard & Launcher | Admin lacks `Payroll` permission | Force-navigate to `AdminPayroll` | Blocked by `AdminModuleGuard`; no `/api/PaySlip/recent` call fired | P0 | Unit tested (`adminPhase5.test.cjs`) |
| QA-08 | Admin | Phase 6 Fail-Closed | Server grants `Settings`, `Performance`, `Full & Final Settlement`, `EmployeeExit` | Inspect Admin Dashboard launcher & navigation state | None appear on Dashboard; zero Phase 6 routes or API clients callable | P0 | Unit tested (`adminPhase6.test.cjs`) |
| QA-09 | Employee | Biometric Registration | Unregistered Employee profile | Tap Check In -> accept Consent v1.0 -> complete 2 blinks | Captures 1 JPEG `<=5MB`, posts `/FaceRecognition/register`, deletes cache file, updates status | P0 | Partial unit (camera requires Manual Device) |
| QA-10 | Employee | Check-Out Location Reason | Checked in; checkout outside original location | Tap Check Out -> blink verify -> enter <10 chars then >=10 chars reason | Blocks <10 chars; retains `VerificationId` + selfie; submits reason and reconciles cleanly | P0 | Partial unit (requires Manual Device) |
| QA-11 | Employee | Notifications & FCM | Android physical build (`fcm-test`), `My Teams` allowed vs denied | Send FCM `TEAM_SCHEDULE_UPDATED` (background/killed); tap notification | Opens `Teams` when permitted; discards safely when `My Teams` revoked or logged out | P0 | Policy unit tested; live push Manual |
| QA-12 | Both | Payslip / Payroll PDF | Payslip exists | Open `PayslipScreen` or `AdminPayrollScreen`, tap Preview | Downloads via `Bearer` header to cache, rejects non-PDF/oversize, opens Share sheet, cleans cache | P1 | Manual device verification required |
| QA-13 | Both | Offline & Timeout Handling | Airplane mode during Check-Out or Leave Approve | Perform mutation & restore network | Shows explicit outcome-unknown / offline state without duplicate submission | P1 | Unit mocked (`attendanceApi`, `apiClient`) |
| QA-14 | Admin | Pagination & Search | >25 Employees / >10 Audit Logs | Type search filter & step pages | Debounced search (`350ms` Audit/Face), page bounds accurate, stale query results ignored | P1 | Unit tested (`adminPhase3`, `adminPhase5`) |
| QA-15 | Admin | Sensitive Data Redaction | Audit entry containing JWT / `password` / `aadhaar` JSON | Open Audit detail modal | Values replaced with `[REDACTED]`; Admin Employees omits bank/salary; Face Identity omits images | P0 | Unit tested (`adminPhase3`, `adminPhase5`) |
| QA-16 | Admin | Read-Only Integrity | Any Phase 4 / 5 module | Inspect cards & detail modals | Explicit read-only notices rendered; no Edit/Delete/Generate buttons exist | P1 | Unit tested (`adminPhase4`, `adminPhase5`) |

---

# 28. Appendices

## Appendix A: Complete Screen / Route Inventory

Defined in [src/app/navigation/routeNames.jsx](src/app/navigation/routeNames.jsx):

- **Auth Stack (`AuthNavigator.jsx`):** `Login` (`LoginScreen`), `CreateAccount` (`CreateAccountScreen`), `ForgotPassword` (`ForgotPasswordScreen`), `VerifyOtp` (`VerifyOtpScreen`), `ResetPassword` (`ResetPasswordScreen`).
- **Employee Shell (`AppDrawerNavigator.jsx` -> `AppTabNavigator.jsx`):** `AppDrawer`, `MainTabs`, `Dashboard` (`DashboardScreen`), `MyAttendance` (`MyAttendanceScreen`), `EmployeeLeaves` (`EmployeeLeavesScreen`), `Profile` (`ProfileScreen`), `EditEmployee` (`EditEmployeeScreen`), `MyHolidays` (`MyHolidaysScreen`), `Payslip` (`PayslipScreen`), `MyTickets` (`MyTicketsScreen`), `Notifications` (`NotificationsScreen`), `TeamsFlow` (`TeamsFlowNavigator` -> `Teams` [`TeamsScreen`] & `TeamDetails` [`TeamDetailsScreen`]). *(Note: `ROUTES.EMPLOYEES` is declared in `routeNames.jsx` L37 as a string constant used for drawer grouping concepts, with no standalone `Employees` screen registered in `AppTabNavigator`.)*
- **Admin Stack (`AdminNavigator.jsx`):** `AdminDashboard` (`AdminDashboardScreen`), `AdminRoles` & `AdminPermissionRoles` (`AdminRolesScreen`), `AdminRolePermissions` (`AdminRolePermissionsScreen`), `AdminRoleEmployees` (`AdminRoleEmployeesScreen`), `AdminEmployeePermissions` (`AdminEmployeePermissionsScreen`), `AdminEmployees` (`AdminEmployeesScreen`), `AdminEmployeeDetails` (`AdminEmployeeDetailsScreen`), `AdminAttendance` (`AdminAttendanceScreen`), `AdminLeave` (`AdminLeaveScreen`), `AdminNotifications` (`AdminNotificationsScreen`), `AdminDepartments` (`AdminDepartmentsScreen`), `AdminTeams` (`AdminTeamsScreen`), `AdminHolidays` (`AdminHolidaysScreen`), `AdminClients` (`AdminClientsScreen`), `AdminProjects` (`AdminProjectsScreen`), `AdminAssets` (`AdminAssetsScreen`), `AdminTickets` (`AdminTicketsScreen`), `AdminOnboarding` (`AdminOnboardingScreen`), `AdminPayroll` (`AdminPayrollScreen`), `AdminFaceIdentity` (`AdminFaceIdentityScreen`), `AdminAuditLogs` (`AdminAuditLogsScreen`).

## Appendix B: Complete Mobile API Endpoint Matrix

| Domain | Method & Endpoint | Caller File | Purpose |
| --- | --- | --- | --- |
| Auth | `POST /api/User/login`, `register`, `forgot-password`, `verify-otp`, `reset-password`; `GET /api/Roles` | `authApi.js` | Employee sign-in, onboarding register, OTP reset, role lookup (`skipAuth: true`) |
| Auth | `POST /api/Admin/login` | `authApi.js` | Admin sign-in (`skipAuth: true`) |
| Perms | `GET /api/Permission` | `employeePermissionApi.js` | Employee merged effective permissions |
| Perms | `GET /api/AdminPermission/allowed-modules` | `adminPermissionApi.js` | Admin allowed modules ceiling |
| Dashboard | `GET /api/user-dashboard`, `/api/Attendance/dashboard-attendance`, `/api/Employees/upcoming-birthdays` | `dashboardApi.js` | Employee Dashboard metrics, weekly attendance, birthdays |
| Dashboard | `GET /api/dashboard`, `/api/Attendance/admin-dashboard-overview`, `/api/Employees/upcoming-birthdays` | `adminDashboardApi.js` | Admin Dashboard overview, daily summary, birthdays |
| Attendance | `GET /api/Attendance/today`, `weekly`, `previous-week`, `current-month`, `previous-month`, `/api/Settings/attendance` (+ `/Attendance/*` fallback); `POST /api/Attendance/checkin`, `checkout` | `attendanceApi.js` | Attendance status, history, office timing config, biometric check-in/out |
| Biometrics | `GET /api/FaceRecognition/status`, `POST /register`, `POST /verify` | `faceRecognitionApi.js` | Face registration status, liveness registration, verification ticket |
| Leave/WFH | `GET/POST/DELETE /api/EmployeeLeave`; `GET my-wfh`, `POST apply-wfh`, `PUT cancel-wfh/{id}` | `leaveApi.js` | Employee leave & WFH management |
| Admin Leave | `GET /api/EmployeeLeave/all`, `all-wfh`; `PUT approve-reject/{id}`, `update-wfh-status/{id}` | `adminLeaveApi.js` | Admin Leave/WFH list & approval/rejection |
| Holidays | `GET /api/Holidays` | `holidaysApi.js`, `adminPhase4Api.js` | Shared holiday calendar endpoint |
| Teams | `GET /api/Team/my-team?date=`, `/api/Shift`, `GET/POST /api/ShiftSwap`, `POST /{id}/employee-accept`, `reject`, `GET/POST/DELETE /api/ShiftChangeRequest` | `teamsApi.js` | Employee team schedule, shift swap & change workflow |
| Tickets | `GET /api/Ticket/MyTickets`, `GET /{id}`, `PUT /Update/{id}`, `PUT /UpdateStatus/{id}`, `DELETE /{id}`, `POST start-work`, `stop-work`, `GET /api/Employees` | `ticketApi.js` | Employee ticket management & work timer |
| Payslip | `GET /api/PaySlip/my`, `preview/{id}`, `download/{id}` | `payslipApi.js` | Employee payslip list & authenticated PDF preview/download |
| Notifications | `GET /api/user-notifications`, `PUT {id}/read`, `PUT mark-all`, `POST devices`, `DELETE devices/{installationId}` | `notificationsApi.js`, `pushNotificationService.js` | Employee inbox + Android FCM device lifecycle |
| Admin Roles | `GET/POST /api/Roles`, `GET /api/RolePermission/{role}`, `POST save`, `GET employees/{role}`, `GET /api/UserPermission/{id}`, `POST /api/UserPermission` | `adminRoleApi.js` | Role list/create, role permissions, role users, individual overrides |
| Admin Ops | `GET /api/Employees`, `GET /api/EmployeeFullDetail/{id}`, `GET /api/Attendance/today`, `GET /api/admin-notifications`, `PUT read/{id}`, `PUT read-all` | `adminEmployeesApi.js`, `adminAttendanceApi.js`, `adminNotificationsApi.js` | Phase 3 operational endpoints |
| Admin Catalog | `GET /api/Departments[/{id}]`, `/api/Team[/{id}]`, `/api/Holidays`, `/api/Clients[/by-name/{name}]`, `/api/Projects[/{id}]`, `/api/Assets[/{id}]`, `/api/Ticket/GetAll`, `/api/Ticket/{id}`, `/api/Onboarding/candidates` | `adminPhase4Api.js` | Phase 4 read-only catalog endpoints |
| Admin Ph 5 | `GET /api/PaySlip/recent`, `/api/PaySlip/preview/{id}`, `/api/FaceRecognition/summary`, `/registrations[/{id}]`, `/api/AuditLogs`, `/summary`, `/{id}` | `adminPhase5Api.js`, `adminPayrollFiles.js` | Phase 5 read-only payroll PDF preview, face summary/list, audit logs |
| Emp Profile | `GET /api/EmployeeFullDetail/my-details`, `GET /api/Departments`, `GET/POST/PUT /api/employeepersonalinfo`, `EmployeeBankDetails`, `EmployeeSalaryStructure`, `EmployeeEducation`, `EmployeeExperience`, `EmployeeDocuments/*`, `Agreement/*` | `employeeProfileApi.js` | Profile details & 6-step Edit Employee / Documents / Agreements |

## Appendix C: Canonical Permission Identifiers (`EMS ModuleIds.cs` vs Mobile)

| Module ID (`ModuleIds.cs`) | Canonical Name | Mobile Account Consumer | Status |
| --- | --- | --- | --- |
| `46` | `Dashboard` | Admin (session-verified) | Implemented |
| `47` | `Employees` | Admin | Read-Only |
| `48` | `Add Employee` | Employee (`EditEmployeeScreen`) | Implemented |
| `49` | `Screen Permissions` | Admin | Implemented |
| `50` | `Departments` | Admin | Read-Only |
| `52` | `Holidays` | Admin (distinct from `70`) | Read-Only |
| `53` | `Projects` | Admin | Read-Only |
| `55` | `Roles` | Admin | Implemented (list/create) |
| `56` | `Assets` | Admin | Read-Only |
| `57` | `Clients` | Admin | Read-Only |
| `58` | `Attendance` | Admin | Read-Only |
| `59` | `User Attendance` | Employee | Implemented |
| `60` | `Leave Management` | Admin | Implemented (Approve/Reject) |
| `61` | `User Leave Management` | Employee | Implemented |
| `64` | `Payroll` | Admin | Read-Only (+PDF preview) |
| `65` | `User Payslip` | Employee | Implemented |
| `66` | `Offer Letters` | Admin | Blocked (`Coming later`) |
| `67` | `Reports` | Admin | Blocked (`Coming later`) |
| `70` | `User Holidays` | Employee (distinct from `52`) | Implemented |
| `71` | `User Notifications` | Employee | Implemented |
| `72` | `All Tickets` | Admin (distinct from `73`) | Read-Only |
| `73` | `My Tickets` | Employee | Implemented |
| `74` | `Audit Logs` | Admin | Read-Only (Redacted) |
| `81` | `Face Identity` | Admin | Read-Only |
| `82`–`85` | `Face Identity - View Registered Faces`, `Register Face`, `Re-register Face`, `View Verification History` | Admin (Role editor rows; actions blocked in Phase 5) | Blocked in runtime UI |
| *(Dynamic string)* | `My Teams` / `Teams` / `Notifications` / `Onboarding List` | Employee (`My Teams`), Admin (`Teams`, `Notifications`, `Onboarding List`) | Implemented |
| *(Blocked Ph 6)* | `Performance`, `EmployeeExit`, `Employee Clearance`, `Exit Interview`, `Full & Final Settlement`, `Settings` | Stripped by `filterSafeAdminModules` | Intentionally Fail-Closed |

## Appendix D: Key Source-File Map

- **Entry & Providers:** `index.js`, `App.jsx`, `src/config/environment.jsx`, `src/services/apiClient.js`, `src/services/locationService.js`.
- **Auth & Session:** `src/features/auth/{AuthContext.jsx, authApi.js, authStorage.jsx, accountTypes.js, loginAttempt.js, sessionIdentity.js, sessionManager.js, sessionOperationGate.js}`.
- **Navigation:** `src/app/navigation/{RootNavigator.jsx, AuthNavigator.jsx, AppDrawerNavigator.jsx, AppTabNavigator.jsx, navigationRef.js, routeNames.jsx, sessionNavigation.js}`.
- **Shared Chrome & Theme:** `src/shared/components/{AppHeader.jsx, AppDrawerContent.jsx, FloatingTabBar.jsx, StartupAnimation.jsx}`, `src/shared/keyboard/KeyboardTabBarGuard.jsx`, `src/theme/{index.jsx, colors.jsx, designTokens.jsx, typography.jsx}`.
- **Permissions:** `src/features/permissions/{EmployeePermissionContext.jsx, EmployeePermissionGate.jsx, employeePermissionApi.js, employeePermissionLifecycle.js, employeePermissionModel.js, employeePermissionPolicy.js}`, `src/features/admin/{AdminPermissionContext.jsx, adminPermissionApi.js, adminPermissionModel.js, adminPhase6Policy.js}`.
- **Attendance Biometrics:** `src/features/attendance/{MyAttendanceScreen.jsx, AttendanceSelfieCamera.jsx, attendanceApi.js, faceRecognitionApi.js, attendanceAutoCapture.js, attendanceBiometricFlow.js, attendanceBlinkDetection.js, attendanceFaceAlignment.js, attendanceAttemptPipeline.js, attendanceCaptureWatchdog.js, attendanceLocationTelemetry.js, attendanceSelfieUtils.js}`.
- **Push Notifications:** `src/features/notifications/{PushNotificationManager.jsx, pushNotificationService.js, nativePushConfig.js, pushSessionPolicy.js, notificationRouting.js, notificationPermissionPolicy.js, notificationListModel.js, NotificationsScreen.jsx, NotificationPermissionOnboardingCard.jsx, fcmRegistrationDiagnostics.js}`.
- **Admin Screens & Catalogs:** `src/features/admin/{AdminNavigator.jsx, AdminDashboardScreen.jsx, AdminRoleScreens.jsx, AdminEmployeesScreens.jsx, AdminAttendanceScreen.jsx, AdminLeaveScreen.jsx, AdminNotificationsScreen.jsx, AdminCatalogScreen.jsx, AdminPhase4AScreens.jsx, AdminPhase4BScreens.jsx, AdminPhase4CScreens.jsx, AdminPayrollScreen.jsx, AdminFaceIdentityScreen.jsx, AdminAuditLogsScreen.jsx}`.

## Appendix E: Test-File Inventory (22 Suites / 155 Verified Tests)

| Test File Path | Verified Count | Scope Covered |
| --- | --- | --- |
| `src/features/admin/__tests__/adminDashboard.test.cjs` | 14 tests | Admin dashboard endpoints, normalization, valid zero vs missing, org scope, partial success |
| `src/features/admin/__tests__/adminRoles.test.cjs` | 22 tests | Roles list/create, ceilings, `Admin && Role && Individual`, grouping, unsaved/save payloads |
| `src/features/admin/__tests__/adminPhase3.test.cjs` | 9 tests | Employees whitelist, Admin Attendance, Leave/WFH mutations, Admin Notifications, identity resets |
| `src/features/admin/__tests__/adminPhase4.test.cjs` | 10 tests | Phase 4 read-only catalogs, date-only holidays, route guards, account switch cleanup |
| `src/features/admin/__tests__/adminPhase5.test.cjs` | 11 tests | Payroll PDF private cache, Face Identity 81-85 separation, Audit Log key/JWT redaction, Reports/Letters blocked |
| `src/features/admin/__tests__/adminPhase6.test.cjs` | 7 tests | Phase 6 fail-closed removal, zero routes/APIs/aliases, backend risk verification |
| `src/features/attendance/__tests__/apiClientSession.test.cjs` | 2 tests | Pre-check session expiry rejection & 401 unauthorized handling |
| `src/features/attendance/__tests__/attendanceApi.test.cjs` | 4 tests | Attendance FormData contract & `VerificationId` propagation |
| `src/features/attendance/__tests__/attendanceAttemptPipeline.test.cjs` | 4 tests | GPS 30s freshness / 200m accuracy & shared attempt promise |
| `src/features/attendance/__tests__/attendanceAutoCapture.test.cjs` | 6 tests | Once-only capture claim, queue promotion, stale invalidation |
| `src/features/attendance/__tests__/attendanceBiometricFlow.test.cjs` | 2 tests | Registration vs verification stage branching |
| `src/features/attendance/__tests__/attendanceBlinkDetection.test.cjs` | 2 tests | Double-blink open/closed transitions & cooldown |
| `src/features/attendance/__tests__/attendanceCaptureWatchdog.test.cjs` | 2 tests | 5s delayed / 15s timeout watchdog & cleanup |
| `src/features/attendance/__tests__/attendanceFaceAlignment.test.cjs` | 3 tests | Oval size, multi-face rejection, 3-frame stability |
| `src/features/attendance/__tests__/attendanceLocationTelemetry.test.cjs` | 3 tests | Buffered/once-only stage emission & cancel suppression |
| `src/features/attendance/__tests__/attendanceSelfieUtils.test.cjs` | 3 tests | Private cache JPEG prep, >5MB rejection, scoped cleanup |
| `src/features/attendance/__tests__/faceRecognitionApi.test.cjs` | 2 tests | Face register payload & strict `verified=true` + `verificationId` check |
| `src/features/attendance/__tests__/locationService.test.cjs` | 4 tests | Background no-prompt prefetch, geocode cap, 200m threshold |
| `src/features/auth/__tests__/mobileAdminPhase0.test.cjs` | 18 tests | Default Employee auth, exact Admin fallback rule, identity/JWT validation, SecureStore, FCM Admin skip |
| `src/features/auth/__tests__/sessionOperationGate.test.cjs` | 3 tests | Async operation generation invalidation & late profile enrichment rejection |
| `src/features/permissions/__tests__/employeePermissions.test.cjs` | 19 tests | `/api/Permission` normalization, Holidays `52` vs `70` distinction, fail-closed route/UI/FCM gating |
| `src/features/teams/__tests__/teamSchedule.test.cjs` | 5 tests | Explicit vs missing schedules, WFO/WFH normalization, month-boundary date mapping |
| **Total** | **155 tests** | **All 155 passed (`0` failed, `0` skipped) via `node --test`** |

## Appendix F: Known Backend Blockers (Summary)

1. Missing `[Authorize]` / `[Permission]` attributes on `DashboardController`, `UserPermissionController`, `HolidayController`, `ProjectsController`, `TicketController`, `ManualPaySlipController`, `EmployeeSalaryStructureController`, `ReportsController`, `OfferLetterController`, `RelievingLetterController`, `EmployeeLeaveController` Leave approval route, and Phase 6 controllers (`Performance*`, `SettingsController`).
2. Incomplete server-side tenant (`OrganizationId`) filtering on `/api/dashboard` (when org <= 0), `GetTeams()`, `GetAttendanceByDate`, and Phase 6 exit workflows.
3. Incomplete server-side Role/Admin permission ceiling enforcement in `UserPermissionService` / `PermissionService.GetFinalPermissions`.
4. `FaceRecognitionController.HasFaceIdentityAccessAsync` bypassing granular submodules `82`–`85`.
5. `AdminNotificationService.GetUnreadCount` un-scoped count bug and absence of an Admin FCM device registration API.
6. EMS `FcmNotificationService.cs` setting `EventTimestamp = DateTime.UtcNow` on Android multicast notifications (watch item per release checklist).

## Appendix G: Glossary

- **ADI Registration:** Android Developer Verification configuration injected via `./plugins/withAdiRegistration.js` from `assets/adi-registration.properties`.
- **Admin Ceiling:** Maximum set of module/action grants returned by `/api/AdminPermission/allowed-modules`, capping what an Admin can grant to Roles or Employees.
- **Canonical Module Name:** Exact verbatim string identifier published by EMS `ModuleIds` (e.g., `'User Holidays'` vs `'Holidays'`); mobile forbids aliasing.
- **Fail-Closed:** Security posture where malformed, missing, mismatched, or unverified server responses result in total denial (`modules = []`) or complete feature omission.
- **Media3 Patch:** Tracked `patches/expo-video+3.0.16.patch` upgrading `expo-video` Media3 dependency to `1.9.0` for Android native build compatibility.
- **Session Operation Gate:** Monotonic revision counter (`sessionOperationGate.js`) preventing late async enrichment from mutating a signed-out or switched session.
- **Verification ID / Ticket:** Server-issued one-time token (`verificationId`) returned by `POST /api/FaceRecognition/verify` and required by Attendance Check-In / Check-Out.
