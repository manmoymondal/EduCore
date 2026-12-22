# EduCore

EduCore is a full-stack learning platform with three roles — **Student**, **Instructor**, and **Admin** — built with an Express/Prisma REST API and a lightweight vanilla JavaScript frontend.

Students can browse and enroll in published courses, watch video lessons, download learning materials, track lesson progress, and manage their profile. Instructors author courses, build curricula, upload media, and submit revisions for approval. Admins manage users, categories, enrollments, and the course publication workflow.

---

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
  - [System Diagram](#system-diagram)
  - [Request Lifecycle](#request-lifecycle)
  - [Data Model (ER Diagram)](#data-model-er-diagram)
- [Project Structure](#project-structure)
- [Getting Started](#getting-started)
  - [Prerequisites](#prerequisites)
  - [Environment Variables](#environment-variables)
  - [Backend Setup](#backend-setup)
  - [Frontend Setup](#frontend-setup)
- [API Reference](#api-reference)
  - [Conventions](#conventions)
  - [Endpoints](#endpoints)
- [Core Workflows](#core-workflows)
- [Frontend Architecture](#frontend-architecture)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Features

### Student
- Register and log in with email + password (JWT).
- Browse published courses with search, category, and difficulty filters.
- Preview course overview before enrolling.
- Enroll in / cancel enrollment in published courses.
- Access enrolled courses with a video player (YouTube or uploaded video).
- Track per-lesson completion and overall course progress.
- View and download PDF learning materials.
- Keep private study notes per lesson (stored in browser `localStorage`).
- Update profile (name, bio, learning interests) and change password.

### Instructor
- Instructor Studio dashboard with course/student metrics.
- Create draft courses under a category.
- Build curriculum: modules → lessons → video (YouTube URL or uploaded file) + PDF materials.
- Upload videos, PDF materials, and thumbnails with MIME validation.
- Create course revisions and submit them for admin review.
- View students enrolled in owned courses.
- Update profile (bio, expertise, experience).

### Admin
- Platform overview dashboard (users, courses, enrollments, pending reviews).
- User management: list users, create instructors, activate/deactivate accounts.
- Category management: create, update, delete categories (guarded against deleting categories with courses).
- Review instructor course revisions (approve/reject with comment).
- Publish approved draft courses to the public catalog.
- View all platform enrollments.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Backend runtime** | Node.js (ES Modules), Express 5 |
| **Database** | PostgreSQL (hosted on Neon) |
| **ORM** | Prisma 6 |
| **Authentication** | JWT (`jsonwebtoken`), `bcryptjs` password hashing |
| **File uploads** | `multer` (disk storage) + `file-type` (magic-byte MIME detection) |
| **API docs** | OpenAPI 3 spec (`Backend/docs/openapi.yaml`) served via `swagger-ui-express` |
| **Frontend** | Vanilla HTML + CSS + ES Module JavaScript (no build step) |
| **UI libraries** | Tailwind CSS (CDN), Lucide icons (CDN), Inter font |
| **Frontend hosting** | Any static file server (e.g. `python3 -m http.server`) |

---

## Architecture

The system is a decoupled **two-tier** application: a stateless JSON REST API and a static single-page-per-role frontend. The frontend never talks to the database directly.

### System Diagram

```mermaid
flowchart LR
    subgraph Client["Browser (Static Frontend)"]
        UI["HTML Pages<br/>login, register, index"]
        SPA["Role Portals<br/>student/, instructor/, admin/"]
        JS["JS Modules<br/>api.js · auth.js · config.js · utils.js · student.js"]
        LS["localStorage<br/>JWT + user + notes"]
    end

    subgraph Server["Backend (Express 5)"]
        MW["Global Middleware<br/>cors · express.json · urlencoded"]
        AUTH["Auth Middleware<br/>authenticate → authorize(roles)"]
        ROUTES["Route Modules<br/>auth · users · categories · courses ·<br/>enrollments · learning · uploads · profile · dashboard"]
        CTRL["Controllers<br/>Validation + Business Logic"]
        STATIC["Static /uploads"]
    end

    subgraph Infra["Data & Media"]
        PRISMA["Prisma Client"]
        DB[("PostgreSQL<br/>(Neon)")]
        DISK[("Local disk<br/>Backend/uploads")]
    end

    CDN["CDNs<br/>Tailwind · Lucide · Google Fonts"]
    SWAGGER["Swagger UI<br/>/api-docs"]

    UI --> JS
    SPA --> JS
    JS <--> LS
    JS -- "fetch JSON / FormData<br/>Authorization: Bearer JWT" --> MW
    UI -.-> CDN
    MW --> ROUTES
    ROUTES --> AUTH --> CTRL
    CTRL --> PRISMA --> DB
    CTRL --> DISK
    MW --> STATIC --> DISK
    MW --> SWAGGER
```

### Request Lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (api.js)
    participant E as Express App
    participant A as authenticate
    participant Z as authorize(role)
    participant C as Controller
    participant P as Prisma
    participant D as PostgreSQL

    B->>E: HTTP request + Authorization: Bearer <JWT>
    E->>A: Protected route
    A->>A: Verify signature & expiry (JWT_SECRET)
    A->>P: Load user by decoded.sub
    P->>D: SELECT user
    D-->>P: User row
    A->>A: Reject if missing or !isActive
    A->>Z: Attach req.user, next()
    Z->>Z: Check req.user.role against allowed roles
    Z->>C: next()
    C->>C: Validate params/body
    C->>P: Query / mutate
    P->>D: SQL
    D-->>P: Result
    C-->>E: res.json({ success, message, data })
    E-->>B: JSON response
    Note over B,E: 401 → api.js clears token and redirects to login for protected pages
```

### Data Model (ER Diagram)

```mermaid
erDiagram
    USER ||--o| STUDENT_PROFILE : "has"
    USER ||--o| INSTRUCTOR_PROFILE : "has"
    USER ||--o{ COURSE : "instructs"
    USER ||--o{ ENROLLMENT : "enrolls"
    USER ||--o{ COURSE_REVISION : "reviews"

    CATEGORY ||--o{ COURSE : "classifies"

    COURSE ||--o{ MODULE : "contains"
    COURSE ||--o{ COURSE_REVISION : "has"
    COURSE ||--o{ ENROLLMENT : "receives"

    MODULE ||--o{ LESSON : "contains"
    LESSON ||--o{ MATERIAL : "attaches"
    LESSON ||--o{ LESSON_PROGRESS : "tracks"

    ENROLLMENT ||--o{ LESSON_PROGRESS : "records"

    USER {
        uuid id PK
        string name
        string email UK
        string passwordHash
        enum role "ADMIN | INSTRUCTOR | STUDENT"
        boolean isActive
    }
    STUDENT_PROFILE {
        uuid id PK
        uuid userId FK
        string bio
        string profilePicture
        string[] learningInterests
    }
    INSTRUCTOR_PROFILE {
        uuid id PK
        uuid userId FK
        string bio
        string profilePicture
        string expertise
        int experience
    }
    CATEGORY {
        uuid id PK
        string name UK
        string description
    }
    COURSE {
        uuid id PK
        string title
        string description
        string thumbnail
        uuid instructorId FK
        uuid categoryId FK
        enum difficulty "BEGINNER | INTERMEDIATE | ADVANCED"
        enum status "DRAFT | PUBLISHED | ARCHIVED"
        datetime publishedAt
    }
    COURSE_REVISION {
        uuid id PK
        uuid courseId FK
        uuid reviewerId FK
        json contentSnapshot
        enum status "DRAFT | PENDING | APPROVED | REJECTED"
        string reviewComment
        datetime submittedAt
        datetime reviewedAt
    }
    MODULE {
        uuid id PK
        uuid courseId FK
        string title
        string description
        int position
    }
    LESSON {
        uuid id PK
        uuid moduleId FK
        string title
        string description
        enum videoType "YOUTUBE | UPLOAD"
        string videoUrl
        int duration
        int position
    }
    MATERIAL {
        uuid id PK
        uuid lessonId FK
        string title
        string fileUrl
        string originalFilename
        bigint fileSize
        string mimeType
    }
    ENROLLMENT {
        uuid id PK
        uuid studentId FK
        uuid courseId FK
        enum status "ACTIVE | CANCELLED"
        datetime enrolledAt
        datetime cancelledAt
    }
    LESSON_PROGRESS {
        uuid id PK
        uuid enrollmentId FK
        uuid lessonId FK
        boolean isCompleted
        datetime completedAt
    }
    ASSET {
        uuid id PK
        enum assetType "VIDEO | PDF | THUMBNAIL | PROFILE_PICTURE"
        string title
        string fileUrl
        string originalFilename
        string mimeType
        bigint fileSize
    }
```

**Key constraints**

- `User.email` is unique. Passwords are stored as bcrypt hashes (12 rounds).
- Roles: `ADMIN`, `INSTRUCTOR`, `STUDENT` (default).
- `Enrollment` is unique per `(studentId, courseId)`. Cancelling sets `status = CANCELLED`; re-enrolling reactivates the same record so lesson progress is preserved.
- `LessonProgress` is unique per `(enrollmentId, lessonId)` and is upserted on toggle.
- `Module.position` is unique per `(courseId, position)`; `Lesson.position` is unique per `(moduleId, position)`.
- Deleting a `Course` cascades revisions, modules, lessons, materials, enrollments, and progress. Deleting a `Category` is blocked if it still has courses.

---

## Project Structure

```text
EduCore/
├── .gitignore
├── README.md
├── Backend/
│   ├── docs/
│   │   └── openapi.yaml              # OpenAPI 3 specification
│   ├── prisma/
│   │   ├── schema.prisma             # Data model (PostgreSQL)
│   │   ├── migrations/               # SQL migrations
│   │   └── seed.js                   # Creates initial ADMIN from .env
│   ├── src/
│   │   ├── app.js                    # Express app, middleware, route mounting
│   │   ├── server.js                 # Startup: connect DB, listen
│   │   ├── config/
│   │   │   └── db.js                 # Prisma client singleton
│   │   ├── controllers/              # Business logic per domain
│   │   │   ├── auth.controller.js
│   │   │   ├── category.controller.js
│   │   │   ├── course.controller.js
│   │   │   ├── courseRevision.controller.js
│   │   │   ├── dashboard.controller.js
│   │   │   ├── enrollment.controller.js
│   │   │   ├── learning.controller.js
│   │   │   ├── profile.controller.js
│   │   │   ├── upload.controller.js
│   │   │   └── user.controller.js
│   │   ├── middlewares/
│   │   │   ├── authenticate.js       # JWT verification + user lookup
│   │   │   ├── authorize.js          # Role-based guard
│   │   │   └── upload.middleware.js  # Multer storage + error handling
│   │   └── routes/                   # Endpoint definitions
│   ├── uploads/                      # Runtime media storage (gitignored)
│   ├── .env                          # Secrets (gitignored)
│   ├── package.json
│   └── package-lock.json
└── Frontend/
    ├── index.html                    # Landing page
    ├── login.html / register.html    # Public auth pages
    ├── student/index.html            # Student portal
    ├── instructor/dashboard.html     # Instructor Studio
    ├── admin/dashboard.html          # Admin Console
    ├── css/custom.css
    └── js/
        ├── config.js                 # API base URL + storage keys
        ├── auth.js                   # Token/user storage + route guards
        ├── api.js                    # Fetch wrapper + all API methods
        ├── utils.js                  # Formatters, toasts, PDF helper
        ├── login.js
        ├── register.js
        └── student.js                # Student portal controller
```

---

## Getting Started

### Prerequisites

- **Node.js** 18+ (ES Modules; tested on Node 22)
- **npm**
- A **PostgreSQL** database (e.g. free Neon / Supabase / local Postgres)
- **Python 3** (or any static server) for the frontend
- Internet access for CDN assets (Tailwind, Lucide, Google Fonts) and hosted DB

### Environment Variables

Copy the committed example file and fill in your own values:

```bash
cd Backend
cp .env.example .env
```

`Backend/.env` (never commit this file):

```env
# Database connection string (PostgreSQL)
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require"

# Secret used to sign JWT access tokens
# Generate one with: openssl rand -hex 32
JWT_SECRET="replace-with-a-long-random-secret"

# Optional: API port (defaults to 5000)
PORT=5000

# Used by prisma/seed.js to create the first admin account
ADMIN_EMAIL=your-admin@example.com
ADMIN_PASSWORD=choose-a-strong-password
```


### Backend Setup

```bash
cd Backend
npm install

# Generate Prisma client from schema
npx prisma generate

# Apply migrations to your database
npx prisma migrate deploy

# Create the initial admin user from ADMIN_EMAIL / ADMIN_PASSWORD
node prisma/seed.js

# Start the API
npm start          # production-style run
# or
npm run dev        # auto-restart with node --watch
```

Expected output:

```text
Database connected successfully
Server running at http://localhost:5000
Swagger documentation: http://localhost:5000/api-docs
```

- API base URL: `http://localhost:5000/api/v1`
- Health check: `GET http://localhost:5000/api/v1/health`
- Swagger UI: `http://localhost:5000/api-docs`
- Uploaded files are served from `http://localhost:5000/uploads/...`

If you are starting from an empty database without migration history, you can use `npx prisma db push` instead of `migrate deploy` (development only).

### Frontend Setup

The frontend is static — no build step is required.

```bash
cd Frontend
python3 -m http.server 8080
```

Open **http://localhost:8080/login.html** in a browser.

> **Important:** open the app over `http://`, not by double-clicking the HTML files. ES modules and CORS do not work from `file://`.

If your backend runs on a different host/port, update `API_BASE_URL` and `UPLOADS_BASE_URL` in `Frontend/js/config.js`:

```js
export const CONFIG = {
  API_BASE_URL: 'http://localhost:5000/api/v1',
  UPLOADS_BASE_URL: 'http://localhost:5000',
  ...
};
```

### Accounts & Roles

No credentials are stored in this repository — use the values from your own `Backend/.env` and local database.

- **Admin:** created by running `node prisma/seed.js` using the `ADMIN_EMAIL` / `ADMIN_PASSWORD` you set in `Backend/.env` (change the example placeholders above before seeding).
- **Student:** self-register at `http://localhost:8080/register.html`.
- **Instructor:** created by an authenticated admin via `POST /api/v1/users/instructors` (or the Admin → Add Instructor action in the dashboard).

Users belong to whichever database `DATABASE_URL` points to, so accounts created in one environment (e.g. a shared hosted database) will not exist in a fresh local database.

---

## API Reference

Full specification: `Backend/docs/openapi.yaml` (also browsable at `/api-docs`).

### Conventions

- **Base path:** `/api/v1`
- **Content type:** `application/json` (uploads use `multipart/form-data` with field name `file`)
- **Authentication:** `Authorization: Bearer <accessToken>` (JWT, expires in `1d`)
- **Response envelope:**

  ```json
  { "success": true, "message": "...", "data": { ... } }
  ```

  Errors use `{ "success": false, "message": "..." }` with an appropriate HTTP status.
- **Common status codes:** `400` validation error, `401` missing/invalid token, `403` forbidden role/ownership, `404` not found, `409` conflict/state error, `413` upload too large, `500` server error.
- **Pagination:** endpoints that list collections accept `?page=` (default `1`) and `?limit=` (default `10`, max `100`). Most return a `pagination` object (`page`, `limit`, `total`, `totalPages`) alongside `data`.

### Endpoints

#### Auth — `/api/v1/auth`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/register` | Public | Register a student account |
| POST | `/login` | Public | Authenticate and receive JWT + user |
| GET | `/me` | Authenticated | Current user with role profile |
| PATCH | `/change-password` | Authenticated | Change password (verifies current password) |

#### Users — `/api/v1/users` (Admin only)

| Method | Path | Description |
|---|---|---|
| GET | `/` | List users (`?role=`, `?page=`, `?limit=`) |
| POST | `/instructors` | Create an instructor account + profile |
| GET | `/:userId` | Get user by ID |
| PATCH | `/:userId` | Update user details |
| PATCH | `/:userId/status` | Activate / deactivate an account |

#### Categories — `/api/v1/categories`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/` | Public | List categories with course counts |
| GET | `/:categoryId` | Public | Get single category |
| POST | `/` | Admin | Create category |
| PATCH | `/:categoryId` | Admin | Update category |
| DELETE | `/:categoryId` | Admin | Delete category (blocked if courses assigned) |

#### Courses — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/courses` | Public | List published courses (`?search=`, `?categoryId=`, `?difficulty=`) |
| GET | `/courses/:courseId` | Public | Published course details with modules, lessons, video, materials |
| GET | `/courses/:courseId/modules` | Public | Published course curriculum |
| GET | `/instructor/courses` | Instructor | Own courses |
| GET | `/instructor/courses/:courseId` | Instructor (owner) | Full course with modules, lessons, materials, latest revision |
| POST | `/courses` | Instructor | Create draft course |
| PATCH | `/courses/:courseId` | Instructor (owner) | Update draft course metadata (DRAFT only) |
| DELETE | `/courses/:courseId` | Owner or Admin | Delete course |
| GET | `/courses/:courseId/students` | Owner or Admin | Students enrolled in the course |
| GET | `/admin/courses` | Admin | All courses (`?status=`) |
| PATCH | `/admin/courses/:courseId/publish` | Admin | Publish a DRAFT course (requires latest submitted revision APPROVED) |

#### Course Revisions — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/courses/:courseId/revisions` | Instructor | Create a revision (draft snapshot) |
| GET | `/courses/:courseId/revisions` | Instructor / Admin | List revisions for a course |
| GET | `/courses/:courseId/revisions/:revisionId` | Instructor / Admin | Revision details |
| PUT | `/courses/:courseId/revisions/:revisionId/content` | Instructor | Update draft revision content (modules/lessons/material refs) |
| POST | `/courses/:courseId/revisions/:revisionId/submit` | Instructor | Submit revision for admin review |
| GET | `/admin/revisions` | Admin | Revisions for review (`?status=`) |
| PATCH | `/admin/revisions/:revisionId/review` | Admin | Approve or reject with `reviewComment` |

#### Enrollments — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/courses/:courseId/enroll` | Student | Enroll (or reactivate cancelled enrollment) |
| DELETE | `/courses/:courseId/enroll` | Student | Cancel active enrollment |
| GET | `/enrollments/my-courses` | Student | My enrollments (`?status=ACTIVE\|CANCELLED`) |
| GET | `/courses/:courseId/enrollment` | Student | My enrollment status for a course |
| GET | `/admin/enrollments` | Admin | All platform enrollments |

#### Learning — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/lessons/:lessonId` | Authenticated | Lesson details + video + materials (students need ACTIVE enrollment; instructors must own the course) |
| GET | `/lessons/:lessonId/progress` | Student | My progress for a lesson |
| PATCH | `/lessons/:lessonId/progress` | Student | Mark complete/incomplete (`{ "isCompleted": boolean }`) |
| GET | `/courses/:courseId/progress` | Student | Aggregated progress for an enrolled course |

#### Uploads — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/uploads/videos` | Instructor | Upload video (mp4/webm/mov/avi/mkv, max 500 MB) |
| POST | `/uploads/materials` | Instructor | Upload PDF material (requires `title` field, max 20 MB) |
| POST | `/uploads/thumbnails` | Authenticated | Upload thumbnail image (jpg/png/webp/gif, max 5 MB) |

Files are validated by content (magic bytes), stored in `Backend/uploads/<type>/`, and recorded in the `Asset` table.

#### Profile — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/profile/me` | Authenticated | Current profile (role-specific fields) |
| PATCH | `/profile/me` | Authenticated | Update role-allowed fields (student: `name`, `bio`, `learningInterests`, `profilePictureAssetId`; instructor: `name`, `bio`, `expertise`, `experience`, `profilePictureAssetId`) |

#### Dashboards & Misc — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/student/dashboard` | Student | Enrolled course count, completed courses, recent courses with progress |
| GET | `/instructor/dashboard` | Instructor | Course counts, active learners, recent courses |
| GET | `/instructor/students` | Instructor | Unique students in owned courses |
| GET | `/admin/dashboard` | Admin | Platform-wide stats |
| GET | `/health` | Public | Health check |

---

## Core Workflows

### 1. Authentication & Authorization
1. Student registers (`POST /auth/register`) → bcrypt hash + `StudentProfile` created.
2. Login (`POST /auth/login`) → checks password + `isActive`, signs JWT `{ sub: userId, role }` (1 day).
3. Frontend stores token + user in `localStorage`, attaches `Authorization: Bearer` on every request via `api.js`.
4. On any protected route, `authenticate` verifies the JWT, reloads the user from DB (rejecting deleted/deactivated accounts), and attaches `req.user`.
5. `authorize(...roles)` enforces role access per route.

### 2. Course Publication (Revision Workflow)
```mermaid
stateDiagram-v2
    [*] --> DRAFT: Instructor creates course
    DRAFT --> DRAFT: Edit metadata
    DRAFT --> DRAFT: Create revision (status DRAFT)
    DRAFT --> DRAFT: Update revision content (modules/lessons/materials)
    DRAFT --> DRAFT: Submit revision (status PENDING)
    DRAFT --> DRAFT: Admin rejects (status REJECTED + comment)
    DRAFT --> DRAFT: Admin approves (status APPROVED)
    DRAFT --> PUBLISHED: Admin publishes (latest submitted revision must be APPROVED)
    PUBLISHED --> [*]
```
- Draft courses can only be edited directly; published courses must be changed through revisions for admin re-approval.
- `PATCH /admin/courses/:id/publish` only succeeds while the course is still `DRAFT` and its **latest submitted revision** is `APPROVED`.

### 3. Enrollment & Reactivation
- Only `PUBLISHED` courses can be enrolled in.
- `POST /courses/:courseId/enroll`:
  - reject if already `ACTIVE` (409),
  - if a `CANCELLED` enrollment exists, reactivate it (keeps lesson progress),
  - otherwise create a new `ACTIVE` enrollment.

### 4. Learning & Progress
- Opening an enrolled course loads its curriculum structure from the public course details endpoint, then fetches each lesson's protected video URL and PDF materials through `GET /lessons/:id` alongside per-lesson progress.
- Public course endpoints expose curriculum metadata (module/lesson titles, descriptions, durations) but never video URLs or material file URLs.
- Toggling completion calls `PATCH /lessons/:id/progress` → upserts `LessonProgress` for the student's active enrollment.
- `GET /student/dashboard` computes per-course completion (`completedLessons / totalLessons`), which the frontend also uses for enrolled-course cards before opening the player.

### 5. File Uploads
- Uploads are processed by Multer to a temporary disk path, then `file-type` inspects the actual file bytes and maps them to an allowed MIME/extension.
- Valid files are renamed to a UUID and moved to `Backend/uploads/<folder>/`; the public URL (`/uploads/...`) is stored in the `Asset` table.
- Invalid files are removed from disk and rejected with `400`.

---

## Frontend Architecture

- **Config** (`js/config.js`): single source of truth for `API_BASE_URL`, `UPLOADS_BASE_URL`, page size, and `localStorage` keys:
  - `elearning_token`, `elearning_user`, `elearning_notes_<lessonId>`, `elearning_active_tab`, `elearning_active_course_id`, `elearning_active_lesson_id`.
- **Auth** (`js/auth.js`): token/user helpers plus `requireAuth(role, loginPath)` route guard — redirects unauthenticated users to login (saving the intended URL in `sessionStorage.redirect_after_login`) and wrong-role users to their own portal.
- **API client** (`js/api.js`): `ApiService.request()` wraps `fetch`, injects `Content-Type: application/json` (skipped for `FormData`), adds the Bearer token, normalizes errors (`err.status`, `err.data`), and on `401` clears the session and redirects to `../login.html` from protected pages. Domain groups: `api.auth`, `api.categories`, `api.courses`, `api.enrollments`, `api.learning`, `api.dashboard`, `api.admin`, `api.instructor`, `api.profile`, `api.uploads`.
- **Pages:**
  - `login.html` + `js/login.js`
  - `register.html` + `js/register.js` (auto-logs in after registration)
  - `student/index.html` + `js/student.js` (tabbed SPA: Enrolled Courses, All Courses, Learning Progress, Profile, Learning Player, PDF reader modal, notes)
  - `instructor/dashboard.html` (tabs: Overview, My Courses & Curriculum, Enrolled Learners, Profile)
  - `admin/dashboard.html` (tabs: Overview, Course Revisions, Users, Categories, Enrollments)
- **No bundler:** pages are plain HTML with `<script type="module">`; Tailwind is loaded from CDN for styling.

---

## Security

### Implemented Controls

- Passwords are hashed with bcrypt (12 rounds) and never returned by the API.
- JWTs are verified with expiry checks; the user is reloaded from the database on each request so deactivated or deleted accounts are rejected immediately.
- Role-based authorization (`ADMIN`, `INSTRUCTOR`, `STUDENT`) is enforced on every sensitive route.
- Instructors can only access and modify resources they own (courses, revisions, curriculum, lesson content).
- Lesson videos and PDF materials are only returned by `GET /lessons/:id` to an actively enrolled student (or the owning instructor / an admin); public course endpoints omit protected URLs.
- Uploads are validated by content (magic bytes) and size limits; stored filenames are replaced with UUIDs.
- Database access goes through Prisma's parameterized queries.
- File sizes (Prisma `BigInt`) are serialized safely in API responses.

### Production Hardening Roadmap

The current configuration is tailored for local development and coursework. Before a production deployment, the following are recommended:

- Restrict CORS to the deployed frontend origin instead of allowing `*`.
- Move JWTs out of `localStorage` (e.g. `HttpOnly`, `Secure` cookies with CSRF protection) to reduce XSS impact.
- Add rate limiting on authentication endpoints, security headers (`helmet`), and enforce HTTPS.
- Store uploaded media in object storage/CDN with signed URLs rather than local disk.
- Introduce refresh-token rotation and shorter access-token TTLs.
- Add automated tests and CI (linting + integration tests against a test database).

If you discover a security issue, please report it privately to the maintainer rather than opening a public issue.

---

## Troubleshooting

| Problem | Cause / Fix |
|---|---|
| `OSError: [Errno 98] Address already in use` (port 8080) | A static server is already running. Open `http://localhost:8080` directly or stop it with `pkill -f "http.server 8080"`. |
| Backend fails to start: `Database connected` error | Check `DATABASE_URL` in `Backend/.env` and network access to your Postgres provider. |
| `Failed to start server` / Prisma client not found | Run `npx prisma generate` in `Backend/`. |
| Frontend logs CORS errors / blank data | Ensure backend is running on the URL configured in `Frontend/js/config.js` (`http://localhost:5000/api/v1`) and that you opened the frontend via `http://`, not `file://`. |
| Browser shows old JS/CSS after changes | Hard refresh (`Ctrl+Shift+R`). |
| First load/tab switch is slow | The default database is remote (Neon); queries can take a few seconds. |
| PDF link returns 404 | The `Material.fileUrl` record points to a file missing from `Backend/uploads/materials/`. Re-upload the material; `uploads/` is gitignored and not synced with DB backups. |
| Login says invalid credentials for admin | Run `node prisma/seed.js` in `Backend/` after setting `ADMIN_EMAIL` / `ADMIN_PASSWORD`, or create the user through the DB. |

---

## License

This project is provided for educational purposes. See the repository owner for licensing terms.
