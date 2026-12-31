# Android Attendance P3 Network Evidence Manual Tests

Use a staging test account and the staging API only. Do not use production attendance. Record redacted results; do not include JWTs, integrity tokens, face images, coordinates, or device IDs. Every scenario remains **NOT TESTED** until completed on a device.

| ID | Scenario | Expected result / observe | Status |
| --- | --- | --- | --- |
| P3-01 | Genuine GPS, Wi-Fi, VPN off; Check-In | `/verify` includes `isVpnOrProxyDetected: false`, `networkTransport: wifi` where Android reports NOT_VPN. Normal face, GPS, integrity, attendance flow continues. | NOT TESTED |
| P3-02 | Genuine GPS, cellular, VPN off; Check-Out | `/verify` includes `false`, `cellular` where supported. Checkout and reason continuation retain existing ticket and location rules. | NOT TESTED |
| P3-03 | Genuine GPS, VPN on over Wi-Fi; Check-In | `/verify` reports `true`, preferably `wifi+vpn` if underlying transport is exposed, otherwise `vpn`. Backend audit records VPN risk; VPN alone does not block attendance in AUDIT_ONLY. | NOT TESTED |
| P3-04 | Genuine GPS, VPN on over cellular; Check-Out | `/verify` reports `true`, preferably `cellular+vpn` if exposed, otherwise `vpn`. Backend records VPN risk without independently rejecting. | NOT TESTED |
| P3-05 | Configured Android proxy, VPN off | `/verify` reports `true` where Android exposes active proxy. Ordinary ngrok routing alone must not be treated as client proxy proof. | NOT TESTED |
| P3-06 | Change Wi-Fi/cellular/VPN between two separate attempts | Each attempt reads fresh active-network evidence; no cached network result crosses attempts. | NOT TESTED |
| P3-07 | Network unavailable or native evidence unavailable | `null`/`unknown` is sent; no fabricated `false`, hang, or automatic bypass of other security. | NOT TESTED |
| P3-08 | Enable mock GPS with VPN off and on | Existing client-side mock-location block remains; no attendance POST. | NOT TESTED |
| P3-09 | Genuine GPS from a permitted remote location | Flexible attendance works without mandatory office geofence. | NOT TESTED |
| P3-10 | Repeat Check-In and Check-Out face verification | Two blinks, one selfie, server-issued verification ID, GPS accuracy/freshness, and mutation idempotency still work. | NOT TESTED |
| P3-11 | Backend Play Integrity credentials configured | Confirm real verdict verification and canonical hash parity using backend audit, not just client token issuance. | NOT TESTED |

Also complete the [P2 checklist](ATTENDANCE_ANDROID_P2_MANUAL_TEST_CHECKLIST.md) for broader attendance regression coverage.
