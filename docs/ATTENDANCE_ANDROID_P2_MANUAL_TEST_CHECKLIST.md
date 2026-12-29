# Android Attendance P2 Manual Test Checklist

Use a staging backend and dedicated test employee only. Never mark a real employee's production attendance. Record redacted evidence without JWTs, integrity tokens, face tickets, raw selfies, coordinates, or device identifiers. Every scenario starts **NOT TESTED**.

## A. Pre-Test Prerequisites

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| A01 | Confirm staging contains the P0/P1 backend revision; ask backend owner for deployed commit and test base URL. | Challenge and verify endpoints exist; no legacy fallback is needed. | NOT TESTED | |
| A02 | Confirm server-side Google Play Integrity credentials, linked Play app/package `com.pirnav.hrms`, and Cloud project number `887638172525` with backend owner. | Server can validate real verdicts; no credentials are shipped in APK. | NOT TESTED | |
| A03 | Provision staging employee, face profile, office geofence, and documented remote/alternative policy. Set rollout to `AUDIT_ONLY`. | Test account and policy are isolated from production records. | NOT TESTED | |
| A04 | Record native APK build timestamp/version, signing/distribution channel, backend URL, device model, Android version, Play services version, and test network. | Test binary contains `@expo/app-integrity 0.1.10`; old dev client is not reused. | NOT TESTED | |

## B. Android Smoke

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| B01 | Install the new staging APK manually and open it. | Splash plays; login/home opens without crash. | NOT TESTED | |
| B02 | Log in with staging employee and open My Attendance. | Correct account and today status; no premature mutation. | NOT TESTED | |
| B03 | Grant camera and precise foreground location through normal prompts. | Camera preview, GPS and consent states work; denied permissions have recovery. | NOT TESTED | |
| B04 | Open Check-In or Check-Out camera, align face, blink twice, retake/cancel once. | One capture per valid attempt, no stale callback, no registration during attendance. | NOT TESTED | |
| B05 | Receive a staging notification in foreground, background, and closed-app states; tap it. | Delivery/routing remain correct; no duplicate listeners or sensitive log values. | NOT TESTED | |

## C. GPS Security

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| C01 | With genuine precise GPS, start an eligible staging attempt. | A current OS fix with real accuracy at most 200 m proceeds. | NOT TESTED | |
| C02 | Enable an Android mock-location provider and attempt attendance. | Client blocks detected mock location before attendance mutation; server audit records signal if submitted through a separate authorized test harness. | NOT TESTED | |
| C03 | Disable location services and retry. | Clear recovery message; no security verify or attendance POST. | NOT TESTED | |
| C04 | Grant approximate-only location and retry. | Precise-location requirement shown; no attendance POST. | NOT TESTED | |
| C05 | Test a poor GPS fix above 200 m in a controlled environment. | Fix is rejected; do not substitute a fabricated accuracy. | NOT TESTED | |
| C06 | Keep the face flow open beyond 30 seconds after a valid fix, then complete it. | Fresh GPS/security authorization is obtained before mutation; valid selfie/face ticket is not needlessly recaptured. | NOT TESTED | |
| C07 | Enable VPN while retaining genuine GPS, then attempt in an approved staging location. | VPN alone does not trigger mock-location rejection; backend geofence remains authoritative. | NOT TESTED | |

## D. Attendance Security

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| D01 | Initiate Check-In and Check-Out separately; inspect redacted backend request metadata. | Each creates one challenge with `CheckIn` or `CheckOut`, `Android`, same device hash per attempt and actual app version. | NOT TESTED | |
| D02 | Compare a staging attempt's backend canonical hash against client-side diagnostic hash using a secure, non-logging test method. | Field order, decimal precision, OS timestamp and base64url digest match; no token disclosure. | NOT TESTED | |
| D03 | With `requireIntegrityToken=true`, complete an authorized Play-distributed staging attempt. | A fresh Standard token is requested for that request hash and accepted by backend; live Google verdict is server-verified. | NOT TESTED | |
| D04 | Simulate unavailable Play services or integrity service on a staging device. | No fake token or legacy fallback; clear failure, no attendance mutation. | NOT TESTED | |
| D05 | Delay beyond challenge or authorization expiry in a controlled staging attempt. | Expired evidence is blocked or reauthorized safely; no unauthorized POST. | NOT TESTED | |
| D06 | Test outside an approved geofence and an HR-approved alternative policy. | Backend decides location policy; client does not invent an office coordinate or override the verdict. | NOT TESTED | |

## E. Attendance and Continuation

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| E01 | With eligible staging employee, complete secure Check-In. | Face verification is true with server ticket; security authorization and valid location precede one multipart POST; success only after backend confirmation. | NOT TESTED | |
| E02 | Complete secure Check-Out after staged Check-In. | Correct attendance state, one checkout, selfie and both tickets attached; history refresh cannot undo confirmed UI. | NOT TESTED | |
| E03 | Trigger the backend's over-500 m checkout reason condition using an approved staging setup. Enter a reason of at least 10 characters. | 400 is not success; modal retains original selfie, face/security tickets, location, and idempotency key; final checkout consumes once. | NOT TESTED | |
| E04 | Leave the reason modal past the client's known authorization expiry; submit. | Safe restart prompt, no blind token reuse or duplicate checkout. | NOT TESTED | |
| E05 | Rapidly tap attendance controls and reason submit. | Single active attempt and one mutation; no duplicate records. | NOT TESTED | |
| E06 | Interrupt network during POST, then restore it and use status reconciliation. | No automatic duplicate POST; UI reports unconfirmed until server state is established. | NOT TESTED | |
| E07 | Log out or switch staging accounts while challenge, GPS, face, or security verification is pending. | Old attempt cannot mutate the new account or show stale success. | NOT TESTED | |
| E08 | Complete face registration separately with explicit consent. | Registration never requests attendance GPS or creates an attendance record. | NOT TESTED | |

## F. Regression

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| F01 | Re-login and receive a staging FCM notification; test token refresh and logout/re-login. | Existing installation ID stays stable; registration/unregistration and routing work, no duplicate registration. | NOT TESTED | |
| F02 | Browse today/week/month history and return to Profile. | Attendance history and session navigation remain correct. | NOT TESTED | |
| F03 | Validate iOS build/export in CI or an authorized simulator, without Android integrity calls. | iOS does not invoke the Android-only provider; existing flow remains available. | NOT TESTED | |

## G. Backend Audit Review

| ID | Preconditions and exact steps | Expected result / observe | Status | Notes / redacted evidence |
| --- | --- | --- | --- | --- |
| G01 | Ask backend owner to inspect staging audit for test attempt IDs, redacted in shared notes. | Challenge ownership, verify decision, integrity status, geofence decision and final attendance state correlate. | NOT TESTED | |
| G02 | Confirm denied, expired, mocked, replayed and timeout scenarios in staging audit. | No unauthorized attendance record; no secret or raw biometric material in app/backend logs. | NOT TESTED | |
| G03 | Before considering `ENFORCED`, review Play-distribution coverage, false-positive rates, alternative attendance and support procedure with HR/security. | Explicit rollout approval; no automatic promotion from `AUDIT_ONLY`. | NOT TESTED | |
