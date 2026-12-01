# Backend sync route for RevenueCat (HealthAge)

> Rewritten. The earlier version of this file described a route (`/licenses/revenuecat/sync`) and a request body (`isActive`,
> `expiryDate`, transaction ids) that the backend no longer uses. The backend now decides who has Pro; the app only asks.
> The authoritative design is `Healthapp-Backend/docs/SUBSCRIPTION_VERIFICATION.md`.

## What the app does

1. **Pro needs an account.** Buying, restoring and opening checkout all require a signed-in HealthAge account (`purchaseAuth.ts`, `usePurchaseGate`). A guest is sent to sign in, and returns to the Purchase screen afterwards without anything being charged.
2. **Buy.** RevenueCat is logged in as the account's id (`ensureRevenueCatIdentity`), then the store sheet opens.
3. **Confirm with the backend** (`confirmSubscriptionWithBackend`, `purchaseConfirmation.ts`):

   ```
   POST /api/v1/entitlements/revenuecat/sync        Authorization: Bearer <access token>
   { "action": "purchase" | "restore" | "status_check" }
   ```

   Nothing else is sent. The backend verifies the account with RevenueCat and answers with the account's access.
4. **Show Pro only when the backend says so** (`refreshSubscription` reads `GET /entitlements/me`).

Buying, Restore Purchases, *Check again* and *Refresh status* all use the same function; they differ only in `action`.

## What the person sees

| Backend answer | App |
| --- | --- |
| confirmed | Pro unlocked |
| not yet (RevenueCat is catching up, or the backend is briefly unreachable) | "Confirming your subscription…", retried for ~20 s, then "Purchase completed. Your payment went through; you don't need to pay again" with **Check again**. Never "purchase failed". |
| `verification.result = claim_required` | a subscription from this device is not linked to any account: **Restore Purchases** while signed in attaches it |
| `409` | "This subscription is already linked to another account" |
| the store is still settling the payment (Ask to Buy) | "Waiting for approval from the store" |

## Environment

`EXPO_PUBLIC_ENTITLEMENT_REVENUECAT_SYNC_PATH` (default `/entitlements/revenuecat/sync`), `EXPO_PUBLIC_ENTITLEMENT_STATUS_PATH` (default `/entitlements/me`) and `EXPO_PUBLIC_REVENUECAT_ENTITLEMENT_ID` (must equal the backend's `REVENUECAT_ENTITLEMENT_ID`, default `pro`).

The app holds only RevenueCat's **public** SDK key. The secret key and the webhook secret exist only on the server.
