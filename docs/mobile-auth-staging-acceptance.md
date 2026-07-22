# Project Fleet — mobile Auth acceptance

**Date:** 2026-07-22  
**Environment:** staging (live endpoint unavailable during this check)  
**Decision:** PENDING BLOCKED STAGING CHECKS

## Scope

This acceptance covers only mobile authentication. The backend-backed paths are
`login`, `complete-first-login`, `refresh`, `GET /me` and administrator logout.
Administrator, driver and logist business data in the working zones remain mock.

Excluded from this acceptance:

- Admin, Driver, People, Orders, Boards and Overview APIs;
- driver HTTP logout and active-shift handling (`preserve` / `end-and-logout`);
- logout-all UI;
- maps, GPS and background tracking;
- a global business-request 401 interceptor.

## Tested commits

- `6d754a0` — API transport and secure storage;
- `abb447a` — HTTP login and role routing;
- `8f375a6` — mandatory first-login password change;
- `c8401e3` — session bootstrap, refresh and single-flight refresh;
- `79e1d8f` — administrator HTTP logout.

## Automated coverage

| Area | Scenario | Result | Evidence |
|---|---|---|---|
| Login | authenticated login, exact DTO, device, `/me` | PASSED | `HttpAuthService` tests |
| Login | invalid credentials, no saved session and no `/me` | PASSED | typed transport/service tests |
| Login | inactive account returned by `/me` | PASSED | session is cleared and `USER_INACTIVE` is raised |
| First login | challenge storage, completion and `/me` role | PASSED | service and UI contract tests |
| First login | expired/invalid challenge | PASSED | challenge/session cleanup and safe Ukrainian copy |
| Bootstrap | no session, valid session, corrupted storage | PASSED | storage and service tests |
| Refresh | skew boundary, rotation and `/me` | PASSED | injected-clock service test |
| Refresh | invalid refresh, temporary network error and retry | PASSED | deterministic service tests |
| Refresh | 2/5 parallel callers and parallel bootstrap | PASSED | single-flight tests |
| Routing | admin, driver, logist and dispatcher | PASSED | role is derived only from `/me` |
| Logout | admin DTO, local cleanup and duplicate submit | PASSED | service/provider tests |
| Logout | refresh/logout race | PASSED | controlled-promise regression test |
| Security | components do not hold tokens or call `fetch` | PASSED | structural tests and source audit |

## Confirmed implementation

- `POST /api/v1/auth/login` saves only a normal session after an authenticated
  response and then resolves the complete user through `GET /api/v1/me`.
- `PASSWORD_CHANGE_REQUIRED` stores only the short-lived first-login challenge
  in Secure Store. It does not create a normal session.
- `POST /api/v1/auth/complete-first-login` creates a normal session only after
  success, clears the challenge, then reads `/me`.
- Cold start uses `/me` for a valid access token and one refresh for an expired
  or near-expiry access token. Refresh replaces both tokens and both expiry
  timestamps.
- Refresh is single-flight: concurrent callers share one request; a failed
  request releases the queue for a later retry.
- Role routing always uses `/me`: admin → mobile admin, driver → driver,
  logist → logist, dispatcher → web-cabinet notice.
- Administrator logout calls `POST /api/v1/auth/logout` with
  `{ "activeShiftHandling": "none" }`. It clears the normal session and
  first-login challenge, changes auth state to `signed_out`, and route guards
  prevent a protected workspace from reopening through Back.
- A refresh completing after logout cannot write a session back or restore the
  authenticated state.

## Staging prerequisites

Manual staging acceptance requires the following accounts or backend controls.
Credentials must be entered manually and must never be stored in source,
documentation or logs.

1. Active administrator and driver accounts.
2. Active logist and dispatcher accounts for routing checks.
3. An inactive account.
4. Administrator and driver accounts requiring first-login password change.
5. A controlled expired/revoked password-change challenge.
6. A short-lived access token and a revocable/expired refresh session.

## Staging matrix

| ID | Role | Scenario | Expected result | Actual result | Status | Note |
|---|---|---|---|---|---|---|
| ADMIN-01 | Admin | Successful login | `/me` returns admin and mobile admin opens | Not run | BLOCKED | staging endpoint unavailable |
| ADMIN-02 | Admin | Invalid password | no session, no `/me`, neutral error | Not run | BLOCKED | staging endpoint unavailable |
| ADMIN-03 | Admin | Inactive account | no workspace and session cleanup | Not run | BLOCKED | endpoint unavailable; inactive test account required |
| ADMIN-04 | Admin | First login | password change, `/me`, admin route | Not run | BLOCKED | endpoint unavailable; temporary account required |
| ADMIN-05 | Admin | Expired challenge | Login, challenge cleanup, safe error | Not run | BLOCKED | controllable backend challenge required |
| ADMIN-06 | Admin | Restore session | no Login flash, `/me`, same role | Not run | BLOCKED | staging endpoint unavailable |
| ADMIN-07 | Admin | Refresh success | one refresh, rotated session, `/me` | Not run | BLOCKED | short-lived access token required |
| ADMIN-08 | Admin | Refresh failure | cleanup, Login, no loop | Not run | BLOCKED | revoked refresh session required |
| ADMIN-09 | Admin | Logout | one logout with `none`, Login after restart | Not run | BLOCKED | staging endpoint unavailable |
| ADMIN-10 | Admin | Logout network failure | safe error; user remains authenticated | Not run | BLOCKED | requires reachable staging then controlled offline test |
| DRIVER-01 | Driver | Successful login | `/me` driver and driver zone opens | Not run | BLOCKED | endpoint unavailable; driver account required |
| DRIVER-02 | Driver | Invalid password | neutral error, no session | Not run | BLOCKED | staging endpoint unavailable |
| DRIVER-03 | Driver | First login | password change then driver route | Not run | BLOCKED | endpoint unavailable; temporary driver required |
| DRIVER-04 | Driver | Restore session | `/me`, driver route | Not run | BLOCKED | staging endpoint unavailable |
| DRIVER-05 | Driver | Refresh success/failure | rotation or safe cleanup | Not run | BLOCKED | short-lived/revocable tokens required |
| DRIVER-06 | Driver | HTTP logout | Not in this scope | Not applicable | NOT APPLICABLE | deferred until active-shift policy is implemented |
| ROUTE-01 | Logist | Login and route | logist zone opens from `/me` | Not run | BLOCKED | endpoint unavailable; logist account required |
| ROUTE-02 | Dispatcher | Login and route | web-cabinet notice opens from `/me` | Not run | BLOCKED | endpoint unavailable; dispatcher account required |

## Backend and staging status

- **BLOCKED:** the previously provided ngrok staging address was offline during
  this acceptance attempt. Its `/docs` page returned the ngrok offline page;
  `/openapi.json` was unavailable. Therefore no live OpenAPI re-verification,
  API request or device acceptance claim is made here.
- **NOT VERIFIED:** whether logout immediately invalidates an already issued
  access JWT. The app removes it locally and the backend should revoke the
  refresh session. The old-access-token `/me` check needs a reachable staging
  environment and a safe API client process that keeps the token only in memory.

## Security audit

Automated structural checks confirm that React components do not receive raw
access, refresh or password-change tokens; they do not read Secure Store, call
`fetch`, or contain the backend URL. The transport owns Authorization handling
and logs only redacted request metadata. Test fixtures use only fake values.

No real credentials, tokens, staging URL or device identifiers are included in
this document.

## Known limitations

- Working-zone business data are mock.
- Driver HTTP logout, `preserve` and `end-and-logout` are deferred.
- `logout-all` has no mobile UI and is not called by normal logout.
- Live staging acceptance is pending a reachable environment and the accounts
  listed above.
