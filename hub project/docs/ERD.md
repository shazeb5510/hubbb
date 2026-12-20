# HUB Platform — Entity-Relationship Diagram (ERD) & Firebase Architecture

HUB uses **Firebase Firestore** (20 collections & subcollections) and **Firebase Authentication** (Google, Apple, and Email/Password), paired with an **Express** backend for serving the untouched frontend HTML, server-verified Premium subscription checkout (`/api/billing/*`), verification & CV email notifications (`/api/emails/*`), backend REST API routes, the interactive ERD page (`GET /erd` and `GET /api/erd`), and the built-in backend code viewer (`GET /backend-code`).

> The ERD and backend source viewer live strictly on the **backend** (`/erd`, `/api/erd`, `/backend-code`, `/api/backend-code`, `/download/hub-backend-code.html`) and are intentionally hidden from the public-facing frontend UI. A normalized relational SQL equivalent (`database/schema.sql`) and JSON blueprint (`firebase-blueprint.json`) are included alongside the deployed Firestore security rules (`firestore.rules`).

## Mermaid ER Diagram

```mermaid
erDiagram
    USERS ||--o| ADMINS : "granted"
    USERS ||--o{ BOOKMARKS : "subcollection"
    USERS ||--o{ NOTIFICATIONS : "subcollection"
    USERS ||--o{ PAYMENT_METHODS : "owner_only_subcollection"
    USERS ||--o{ SUBSCRIPTIONS : "subscribes"
    USERS ||--o{ PAYMENTS : "pays"
    PAYMENT_METHODS ||--o{ SUBSCRIPTIONS : "referenced_by"
    SUBSCRIPTIONS ||--|| PAYMENTS : "recorded_as"
    USERS ||--o{ COMMUNITIES : "authors"
    USERS ||--o{ COMMUNITY_MEMBERSHIPS : "joins"
    COMMUNITIES ||--o{ COMMUNITY_MEMBERSHIPS : "has_members"
    USERS ||--o{ INTERNSHIPS : "authors"
    USERS ||--o{ PREMIUM_INTERNSHIPS : "admin_authors"
    USERS ||--o{ INTERNSHIP_APPLICATIONS : "submits"
    INTERNSHIPS ||--o{ INTERNSHIP_APPLICATIONS : "receives"
    PREMIUM_INTERNSHIPS ||--o{ INTERNSHIP_APPLICATIONS : "premium_receives"
    INTERNSHIP_APPLICATIONS ||--o| APPLICATION_CV_FILES : "isolated_cv_file"
    USERS ||--o{ PROJECTS : "authors"
    PROJECTS ||--o| PROJECT_PRIVATE_CONTACT : "split_pii"
    USERS ||--o{ PROJECT_COLLABORATIONS : "requests"
    PROJECTS ||--o{ PROJECT_COLLABORATIONS : "receives"
    USERS ||--o{ ACCOMMODATIONS : "authors"
    USERS ||--o{ ACCOMMODATION_INQUIRIES : "sends"
    ACCOMMODATIONS ||--o{ ACCOMMODATION_INQUIRIES : "receives"
    USERS ||--o{ EMAIL_LOGS : "receives_verification"
```

## Core Domain Databases (All Stored in Firebase Firestore)

1. **Internships & CVs** (`/internships`, `/premiumInternships`, `/internshipApplications`, `/internshipApplications/{applicationId}/cv/file`):
   - Applicants can attach a CV by **uploading a file** (PDF, DOC, DOCX, or TXT up to 450 KB raw, stored in the strictly isolated private subcollection `/cv/file` so list queries remain lightweight), **sharing a CV link** (`cvUrl`), and/or **entering CV highlights** (`cvSummary`).
   - `cvMethod` records `none`, `uploaded`, `link`, `text`, or `multiple`. Uploaded CV files are readable only by the applicant, the internship owner, or an Admin, and are batch-deleted when a pending application is withdrawn.
2. **Communities & Member Tracking** (`/communities`, `/communityMemberships`):
   - Deterministic IDs (`{communityId}_{userId}`) prevent duplicate joins and atomically sync `memberCount`.
   - Each new membership stores `userName`, verified `userEmail` (checked against the Firebase Auth token email), and `communityOwnerId` (checked against `communities/{communityId}.authorId`), allowing community owners and Admins to see which user joined which community.
3. **FYP Projects & Collaborations** (`/projects`, `/projects/{projectId}/private/contact`, `/projectCollaborations`):
   - Stores full project details (title, category, description, skills, status, author) while isolating `contactEmail` in `/private/contact` (unlocked only for the author, accepted collaborators, and Admins).
4. **Accommodations & Inquiries** (`/accommodations`, `/accommodationInquiries`):
   - Stores **city** (across 32 main cities in Pakistan), **area** (sub-area / neighborhood), type (`Hostel`, `Shared Room`, `Apartment`), and **approximate PKR rent range** (`Around PKR 6,000 – 10,000 / mo` up to `Around PKR 100,000+ / mo`) rather than exact figures.
5. **Verification & Confirmation Emails** (`/emailLogs`):
   - Immutable email audit log created for every internship application (including CV attachment metadata & link), shared project idea, collaboration request, community join, accommodation inquiry, and status update (`Received` → `Processing` → `Confirmed` / `Declined`).
   - Sends/records both a **member confirmation email** and a **publisher verification email** (`khanyousra2005@gmail.com`, with base64 CV file attached when `RESEND_API_KEY` is configured).

## Role-Based Access Control (RBAC)

- **Student** (default for all new registrations): browse/search listings, join/leave communities, apply to internships with a CV, publish/edit/delete own open FYP projects, send collaboration requests & accommodation inquiries, manage bookmarks/notifications/profile.
- **Professional / Entrepreneur / Organization** (assigned by Admin after reviewing `requestedRole`): all Student permissions plus creating/editing/deleting their own communities, internships, and accommodations, reviewing incoming applications (with CV download/links) and inquiries, and seeing which members joined their communities in **Inbox**.
- **Admin** (bootstrapped verified owner email + `/admins/{uid}` grants): manage all listings, post or seed Premium-exclusive internships (`meta/premiumSeedStatus`), review all incoming requests, inspect all 4 live Firebase databases inside **Dashboard → Admin Records**, activate or update Premium subscriptions and view the `payments` ledger in **Admin Billing**, initialize starter catalog once (`meta/seedStatus`), and manage user roles and account status.

## Premium Subscriptions, Payments & Exclusive Internships

- **Payment Methods** (`/users/{uid}/paymentMethods/{methodId}`): strictly owner-only (not even Admins can read another user's saved methods). Supports exactly 4 providers: **JazzCash, EasyPaisa, Mastercard, and Visa Card**. Only masked metadata (`last4`, holder name, label, and expiry for Mastercard/Visa Card) is stored — full card numbers, CVV/CVC, MPIN, and PINs are never collected or stored.
- **Subscriptions** (`/subscriptions/{referenceCode}`) & **Payments** (`/payments/{paymentId}`): `POST /api/billing/checkout` verifies the caller's Firebase ID token against Google's public signing keys, enforces authoritative PKR pricing (`999` monthly / `7,999` yearly), validates the 4 supported providers, and generates paired `HUB-SUB-...`, `HUB-PAY-...`, and `HUB-RCT-...` codes. Both `/subscriptions` and `/payments` records are written atomically in a single Firestore batch with initial `status == 'Pending'`.
- **Activated Profile Benefits**: When an Admin activates a subscription, `/payments/{paymentId}` is marked `Completed` and `/users/{uid}` receives `isPremium: true`, `premiumPlan`, and the 3 profile benefits displayed inside **Dashboard → Profile**:
  1. Gold Premium member badge on your HUB profile
  2. Priority review visibility on applications & inquiries (`isPriority: true`, sorted first in Inbox with a gold `★ Priority` badge)
  3. Downloadable payment receipts and cancel anytime (`.txt` receipt with `HUB-RCT-...` / `HUB-PAY-...` and 1-click cancel)
- **Premium-Exclusive Internships** (`/premiumInternships/{internshipId}`): strictly protected by Firestore security rules (`isPremiumUser() || isAdmin()`). Hidden for guests and Free accounts, and automatically unlocked at the top of the Internships section once a user's Premium subscription is active.
