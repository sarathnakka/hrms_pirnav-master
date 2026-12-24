# Attendance Location Security Handoff

## Scope

This document records the mobile audit and the backend work required to reduce attendance location fraud. The mobile mock-location check is a useful signal, but it does not prove that a location is genuine and does not completely prevent GPS spoofing.

## Confirmed Mobile Findings

- Attendance coordinates come only from `expo-location` through `getCurrentPositionAsync({ accuracy: Location.Accuracy.High })`.
- Check In, Check Out, and the checkout location-reason continuation all use the same `MyAttendanceScreen` flow. No second mobile attendance mutation route was found.
- The existing attempt-scoped promise prevents duplicate native location acquisition within one attempt.
- Before this change, `LocationObject.mocked` and the operating-system timestamp were discarded.
- Freshness was calculated from `Date.now()` after acquisition, which could make an old operating-system fix look new.
- Latitude and longitude were checked only for numeric finiteness, not legal coordinate ranges.
- Android coarse-location permission and disabled location services were not explicitly rejected.
- The API helper accepted any finite coordinates supplied by a caller. Accuracy and location provenance were not sent to or validated by the backend.
- The existing 200-meter accuracy ceiling, 30-second freshness window, bounded reverse-geocode wait, cancellation checks, request locks, and mutation reconciliation were already present and remain in place.

## Mobile Enforcement Implemented

- Android `mocked === true` is rejected before reverse geocoding and before any attendance mutation.
- The employee sees: `Simulated location detected. Turn off mock location services and try again.`
- `mocked === false` is recorded as `not-detected`, not as proof of authenticity.
- Missing mock metadata is recorded as `unknown`; this is expected on iOS with the installed Expo Location API and does not bypass the existing quality checks.
- The operating-system location timestamp now drives the 30-second freshness check.
- Coordinate ranges, the 200-meter accuracy ceiling, Android precise-location permission, location-services availability, and a bounded GPS wait are checked.
- The shared guard runs during acquisition, prefetch reuse, and again at the attendance API boundary.
- The checkout reason continuation reuses the same already validated location, selfie, and verification ticket. Its static trust checks are repeated without inventing new multipart fields.

The installed `expo-location` 19.0.8 type contract exposes `LocationObject.mocked` only on Android. It does not expose an iOS source-information field equivalent to Android's mock flag. iOS therefore remains `unknown` at this layer; no unsupported source claim is fabricated.

## Existing API Limitation

The current multipart contract sends `Latitude`, `Longitude`, optional `Address`, the selfie, and verification fields. It does not send accuracy, capture timestamp, mock state, or device attestation. These fields were not added because the backend contract has not been confirmed.

Any client can be modified, and direct web/API callers can submit arbitrary coordinates unless the server independently validates them. A client-provided `mocked=false` value must never be trusted by the backend.

## Required Backend Work

1. Apply server-side geofence policy to Check In, Check Out, and the location-reason continuation.
2. Define signed or attested request metadata for location timestamp and accuracy, with an allowed freshness window and clear behavior for unavailable accuracy.
3. Issue a short-lived, single-use attendance challenge bound to employee, action, verification ticket, and attempt.
4. Verify Google Play Integrity or Apple App Attest server-side before accepting the attendance mutation.
5. Bind the attestation to a stable hash of the exact attendance operation and challenge; reject mismatches and replay.
6. Apply equivalent authorization, geofence, freshness, and anti-replay policy to mobile, web, and direct API access.
7. Record suspicious patterns such as impossible travel, repeated distant punches, and repeated integrity failures for review. VPN usage alone is not evidence of GPS fraud.
8. Keep an explicit, auditable exception policy for authorized remote employees and approved alternative attendance.

## Play Integrity and App Attest Plan

The preferred Expo integration candidate is Expo's maintained `@expo/app-integrity`, which uses Play Integrity Standard requests on Android and App Attest on iOS. Expo introduced it for SDK 54 as an alpha package, so the exact SDK-54-compatible package version must be pinned and validated before adoption; the current latest documentation targets a newer Expo SDK.

Coordinated rollout:

1. Backend creates an attendance challenge endpoint and stores a short expiry, action, employee, and one-time-use state.
2. Android prepares the Play Integrity token provider ahead of attendance using the Google Cloud project number supplied through environment/configuration, never hardcoded credentials.
3. For each attendance action, the client hashes a stable serialization of the server challenge plus action-relevant values and requests a Standard integrity token with that `requestHash`.
4. The client sends the opaque integrity token with the attendance operation only after the backend contract is deployed.
5. The backend calls Google Play to decrypt and verify the token, then verifies package name `com.pirnav.hrms`, request hash, timestamp, app recognition, device integrity, and configured account/licensing policy.
6. iOS uses a per-user, per-device App Attest key, a server challenge, server-side attestation verification, and request assertions for attendance.
7. Start in telemetry-only mode across Play-distributed production builds and approved test tracks. Measure unsupported, transient, and legitimate failure rates before enforcement.
8. Move to tiered enforcement only after policy approval. Do not globally block users solely because one optional verdict is unavailable; provide the authorized exception path.

Official references:

- https://developer.android.com/google/play/integrity/standard
- https://developer.android.com/google/play/integrity/verdicts
- https://developer.android.com/google/play/integrity/setup
- https://docs.expo.dev/versions/latest/sdk/app-integrity/
- https://docs.expo.dev/workflow/customizing/

Adding `@expo/app-integrity` is a dependency and native-binary change. It requires backend support, Play Console/Google Cloud configuration, EAS signing validation, a new development build, and staged physical-device testing. It was intentionally not installed or enforced in this mobile-only change.

## Release Blockers

- Backend geofence and remote-employee policy are not confirmed.
- No server challenge or integrity-token verification contract exists in the inspected mobile repository.
- Play Integrity is not configured or evaluated against internal, Play test-track, production, unsupported, and temporarily unavailable device scenarios.
- iOS App Attest enrollment and assertion verification are not implemented.
- The new mobile checks require physical Android and iOS validation before release.
