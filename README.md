# EduCore

EduCore is a full-stack learning platform with three roles — **Student**, **Instructor**, and **Admin** — built with an Express/Prisma REST API and a lightweight vanilla JavaScript frontend.

Students can browse and enroll in published courses, watch video lessons, download learning materials, track lesson progress, and manage their profile. Instructors author courses, build curricula, upload media, and submit revisions for approval. Admins manage users, categories, enrollments, and the course publication workflow.

---

## Table of Contents

- [Platform at a Glance](#platform-at-a-glance)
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
  - [Accounts & Roles](#accounts--roles)
- [API Reference](#api-reference)
  - [Conventions](#conventions)
  - [Endpoints](#endpoints)
- [Core Workflows](#core-workflows)
- [Frontend Architecture](#frontend-architecture)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Platform at a Glance

```mermaid
flowchart LR
    subgraph StudentLane["Student"]
        direction TB
        STUDENT["🎓 Student"]
        SP["Student Portal<br/>browse · enroll · learn"]
        STUDENT --> SP
    end

    subgraph InstructorLane["Instructor"]
        direction TB
        INSTRUCTOR["🧑‍🏫 Instructor"]
        IP["Instructor Studio<br/>author · upload · revise"]
        INSTRUCTOR --> IP
    end

    subgraph AdminLane["Admin"]
        direction TB
        ADMIN["🛡️ Admin"]
        AP["Admin Console<br/>review · publish · manage"]
        ADMIN --> AP
    end

    subgraph Platform["EduCore Backend"]
        direction TB
        API["Express REST API<br/>/api/v1 · JWT auth"]
        CACHES["In-memory TTL caches<br/>GET responses · auth users"]
        API --> CACHES
    end

    subgraph Data["Data & Media"]
        direction TB
        DB[("Neon PostgreSQL<br/>via Prisma")]
        FILES[("Local uploads<br/>videos · PDFs · images")]
    end

    SP --> API
    IP --> API
    AP --> API
    API --> DB
    API --> FILES

    classDef student fill:#d1fae5,stroke:#059669,color:#064e3b,stroke-width:2px
    classDef instructor fill:#e0e7ff,stroke:#4f46e5,color:#312e81,stroke-width:2px
    classDef admin fill:#fef3c7,stroke:#d97706,color:#78350f,stroke-width:2px
    classDef api fill:#e0f2fe,stroke:#0284c7,color:#0c4a6e,stroke-width:2px
    classDef cache fill:#cffafe,stroke:#0891b2,color:#164e63,stroke-width:2px
    classDef database fill:#f3e8ff,stroke:#9333ea,color:#581c87,stroke-width:2px
    classDef files fill:#ffe4e6,stroke:#e11d48,color:#881337,stroke-width:2px

    class STUDENT,SP student
    class INSTRUCTOR,IP instructor
    class ADMIN,AP admin
    class API api
    class CACHES cache
    class DB database
    class FILES files

    style StudentLane fill:#ecfdf5,stroke:#6ee7b7,color:#065f46
    style InstructorLane fill:#eef2ff,stroke:#a5b4fc,color:#3730a3
    style AdminLane fill:#fffbeb,stroke:#fcd34d,color:#92400e
    style Platform fill:#f0f9ff,stroke:#7dd3fc,color:#0c4a6e
    style Data fill:#faf5ff,stroke:#d8b4fe,color:#6b21a8
```

Color distinguishes the three roles and shared infrastructure; every node also has a text label.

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
| **Backend runtime** | Node.js 22+ (ES Modules), Express 5 |
| **Database** | PostgreSQL (hosted on Neon) |
| **ORM** | Prisma 6 |
| **Authentication** | JWT (`jsonwebtoken`), `bcryptjs` password hashing |
| **File uploads** | `multer` (disk storage) + `file-type` (magic-byte MIME detection) |
| **API docs** | OpenAPI 3 spec (`Backend/docs/openapi.yaml`) served via `swagger-ui-express` |
| **Frontend** | Vanilla HTML + CSS + ES Module JavaScript (no runtime bundler) |
| **UI libraries** | Tailwind CSS v4 (prebuilt local CSS), Lucide 1.95 (local bundle), Inter (self-hosted woff2) |
| **Frontend hosting** | Any static file server (e.g. `python3 -m http.server`) |

---

## Architecture

The system is a decoupled **two-tier** application: a JSON REST API with short-lived in-memory caches and a static single-page-per-role frontend. The frontend never talks to the database directly.

### System Diagram

```mermaid
flowchart LR
    subgraph Client["Browser (Static Frontend)"]
        direction TB
        UI["HTML Pages<br/>login · register · index"]
        SPA["Role Portals<br/>student · instructor · admin"]
        JS["JS Modules<br/>config · auth · api · utils<br/>login · register · student"]
        LS["localStorage + Memory Cache<br/>JWT · user · notes · GET responses"]
        ASSETS["Local Static Assets<br/>Tailwind CSS · Lucide · Inter"]

        UI --> JS
        SPA --> JS
        JS <--> LS
        UI -.-> ASSETS
        SPA -.-> ASSETS
    end

    subgraph Server["Backend (Express 5)"]
        direction TB
        MW["Global Middleware<br/>cors · JSON · urlencoded<br/>cache invalidation"]
        ROUTES["Route Modules<br/>auth · users · categories · courses ·<br/>enrollments · learning · uploads · profile · dashboard"]
        AUTH["Auth Middleware<br/>authenticate → authorize(roles)"]
        CACHE["GET Response Cache<br/>in-memory TTL · user + URL key"]
        CTRL["Controllers<br/>validation + business logic"]
        STATIC["Static /uploads"]

        MW --> ROUTES
        ROUTES --> AUTH
        AUTH --> CACHE
        CACHE --> CTRL
    end

    subgraph Infra["Data & Media"]
        direction TB
        PRISMA["Prisma Client"]
        DB[("PostgreSQL<br/>(Neon)")]
        DISK[("Local disk<br/>Backend/uploads")]
        PRISMA --> DB
    end

    SWAGGER["Swagger UI<br/>/api-docs"]

    JS -- "fetch JSON / FormData<br/>Authorization: Bearer JWT" --> MW
    CACHE -. "HIT: skip database" .-> JS
    CTRL --> PRISMA
    CTRL --> DISK
    MW --> STATIC --> DISK
    MW --> SWAGGER

    classDef client fill:#ccfbf1,stroke:#0d9488,color:#134e4a,stroke-width:2px
    classDef storage fill:#d1fae5,stroke:#059669,color:#064e3b,stroke-width:2px
    classDef backend fill:#e0e7ff,stroke:#4f46e5,color:#312e81,stroke-width:2px
    classDef cache fill:#cffafe,stroke:#0891b2,color:#164e63,stroke-width:2px
    classDef prisma fill:#ede9fe,stroke:#7c3aed,color:#4c1d95,stroke-width:2px
    classDef database fill:#f3e8ff,stroke:#9333ea,color:#581c87,stroke-width:2px
    classDef disk fill:#ffe4e6,stroke:#e11d48,color:#881337,stroke-width:2px
    classDef docs fill:#fef3c7,stroke:#d97706,color:#78350f,stroke-width:2px

    class UI,SPA,JS,ASSETS client
    class LS storage
    class MW,ROUTES,AUTH,CTRL,STATIC backend
    class CACHE cache
    class PRISMA prisma
    class DB database
    class DISK disk
    class SWAGGER docs

    style Client fill:#f0fdfa,stroke:#5eead4,color:#115e59
    style Server fill:#eef2ff,stroke:#a5b4fc,color:#3730a3
    style Infra fill:#faf5ff,stroke:#d8b4fe,color:#6b21a8
```

### Request Lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (api.js)
    participant E as Express + cacheResponse
    participant A as authenticate
    participant Z as authorize(role)
    participant C as Controller
    participant P as Prisma
    participant D as PostgreSQL

    rect rgba(16, 185, 129, 0.16)
        Note over B: Browser GET cache + in-flight dedupe
        alt Fresh GET entry
            B-->>B: Return cloned data (no network)
        else Cache miss or mutation
            B->>E: HTTP request + Authorization: Bearer JWT
        end
    end

    rect rgba(79, 70, 229, 0.14)
        Note over E,A: Protected route authentication
        E->>A: authenticate
        A->>A: Verify signature & expiry (JWT_SECRET)
        alt User in auth cache (30s TTL)
            A->>A: Reuse cached user
        else Cache miss or in-flight lookup
            A->>P: Load user by decoded.sub
            P->>D: SELECT user
            D-->>P: User row
            P-->>A: User record
            A->>A: Store user in auth cache
        end
        A->>A: Reject if missing or inactive
        A->>Z: Attach req.user, next()
    end

    rect rgba(245, 158, 11, 0.18)
        Note over Z,E: Role check + response cache
        Z->>Z: Check req.user.role against allowed roles
        Z->>E: next() → cacheResponse
        alt GET cache hit (same user + URL)
            E-->>B: Cached JSON (X-Cache: HIT)
        else GET miss or mutation
            E->>C: next()
            C->>C: Validate params/body
            C->>P: Query / mutate
            P->>D: SQL
            D-->>P: Result
            P-->>C: Data
            C-->>E: res.json({ success, message, data })
            opt 2xx GET
                E->>E: Cache response (20–60s)
            end
            E-->>B: JSON response
        end
    end

    Note over E: Successful mutation clears response cache + auth user cache
    Note over B,E: 401 → api.js clears session and redirects to login on protected pages
```

### Data Model (ER Diagram)

```mermaid
erDiagram
    USER ||--o| STUDENT_PROFILE : "has"
    USER ||--o| INSTRUCTOR_PROFILE : "has"
    USER ||--o{ COURSE : "instructs"
    USER ||--o{ ENROLLMENT : "enrolls"
    USER |o--o{ COURSE_REVISION : "reviews"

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

- `User.email` and `Category.name` are unique. Passwords are stored as bcrypt hashes (12 rounds).
- Roles: `ADMIN`, `INSTRUCTOR`, `STUDENT` (default).
- `Enrollment` is unique per `(studentId, courseId)`. Cancelling sets `status = CANCELLED`; re-enrolling reactivates the same record so lesson progress is preserved.
- `LessonProgress` is unique per `(enrollmentId, lessonId)` and is upserted on toggle.
- `Module.position` is unique per `(courseId, position)`; `Lesson.position` is unique per `(moduleId, position)`.
- `CourseRevision.reviewerId` is optional (set when an admin reviews); `submittedAt` is set on submit and drives the "latest submitted revision" check during publishing.
- `Asset` rows are not foreign-keyed to courses or lessons. Revision snapshots store asset IDs, while `Material`, `Course.thumbnail`, and profile pictures store asset URLs.
- Deleting a `Course` cascades revisions, modules, lessons, materials, enrollments, and progress. Deleting a `Category` is blocked if it still has courses. Uploaded files on disk and `Asset` rows are not removed automatically when a course is deleted.

---

## Project Structure

```text
EduCore/
├── .gitignore
├── README.md
├── Backend/
│   ├── docs/
│   │   └── openapi.yaml              # OpenAPI 3 specification (served at /api-docs)
│   ├── prisma/
│   │   ├── schema.prisma             # Data model (PostgreSQL)
│   │   ├── migrations/               # SQL migrations
│   │   └── seed.js                   # Creates initial ADMIN from .env
│   ├── src/
│   │   ├── app.js                    # Express app, middleware, route mounting
│   │   ├── server.js                 # Startup: connect DB, listen
│   │   ├── config/
│   │   │   ├── db.js                 # Prisma client singleton
│   │   │   └── uploads.js            # Absolute path to Backend/uploads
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
│   ├── uploads/                      # Runtime media storage (gitignored, auto-created)
│   ├── .env                          # Secrets (gitignored)
│   ├── .env.example                  # Documented environment template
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

- **Node.js** 22+ (ES Modules; required by `file-type` 22, tested on Node 22.23)
- **npm**
- A **PostgreSQL** database (e.g. free Neon / Supabase / local Postgres)
- **Python 3** (or any static file server) for the frontend
- Internet access for the hosted PostgreSQL database (frontend CSS, icons, and fonts are served locally)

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
- `Backend/uploads/{videos,materials,thumbnails}` is created automatically; its location is resolved from the backend source tree, not the shell's working directory.

If you are starting from an empty database without migration history, you can use `npx prisma db push` instead of `migrate deploy` (development only).

> `node prisma/seed.js` only creates the admin if `ADMIN_EMAIL` does not exist yet. Changing `.env` later does not update an existing admin; update the account or remove it before re-seeding.

### Frontend Setup

The frontend is static — no runtime build step is required. The compiled Tailwind stylesheet is committed, so the app is ready to serve immediately.

```bash
cd Frontend
python3 -m http.server 8080
```

Open **http://localhost:8080/login.html** in a browser.

If you add or change Tailwind utility classes in the HTML or JavaScript, rebuild the local stylesheet:

```bash
cd Frontend
npm install
npm run build:css
```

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
- **Common status codes:** `200` success, `201` created, `400` validation error, `401` missing/invalid/expired token, `403` forbidden role/ownership or deactivated account, `404` not found, `409` conflict/state error, `413` upload too large, `500` server error.
- **Pagination:** paginated list endpoints accept `?page=` (default `1`) and `?limit=` (default `10`, max `100`). Pagination metadata (`page`, `limit`, `total`, `totalPages`) is returned either at the top level next to `data` (for example `GET /courses`, `GET /admin/revisions`) or nested at `data.pagination` (for example `GET /users`, `GET /courses/:courseId/students`). A few list endpoints return all rows without pagination (`GET /categories`, `GET /courses/:courseId/revisions`).

Example request flow:

```bash
# 1. Log in and copy data.accessToken from the response
curl -s -X POST http://localhost:5000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"student@example.com","password":"your-password"}'

# 2. Call a protected endpoint
curl -s http://localhost:5000/api/v1/auth/me \
  -H "Authorization: Bearer <accessToken>"
```

### Endpoints

#### Auth — `/api/v1/auth`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/register` | Public | Register a student account (password min 8 characters) |
| POST | `/login` | Public | Authenticate and receive JWT + user |
| GET | `/me` | Authenticated | Current user with role profile |
| PATCH | `/change-password` | Authenticated | Change password (`currentPassword`, `newPassword`; verifies current password) |

#### Users — `/api/v1/users` (Admin only)

| Method | Path | Description |
|---|---|---|
| GET | `/` | List users (`?role=`, `?page=`, `?limit=`) |
| POST | `/instructors` | Create an instructor account + profile |
| GET | `/:userId` | Get user by ID |
| PATCH | `/:userId` | Update `name` and/or `email` |
| PATCH | `/:userId/status` | Activate / deactivate an account (`{ "isActive": boolean }`) |

#### Categories — `/api/v1/categories`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/` | Public | List categories with course counts (not paginated) |
| GET | `/:categoryId` | Public | Get single category |
| POST | `/` | Admin | Create category |
| PATCH | `/:categoryId` | Admin | Update category `name` / `description` |
| DELETE | `/:categoryId` | Admin | Delete category (409 if courses are assigned) |

#### Courses — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/courses` | Public | List published courses (`?search=`, `?categoryId=`, `?difficulty=`, `?page=`, `?limit=`) |
| GET | `/courses/:courseId` | Public | Published course overview with modules/lessons metadata only (no protected video or material URLs) |
| GET | `/courses/:courseId/modules` | Public | Published curriculum metadata (no protected video or material URLs) |
| GET | `/instructor/courses` | Instructor | Own courses, including drafts (`?page=`, `?limit=`) |
| GET | `/instructor/courses/:courseId` | Instructor (owner) | Full owned course with modules, lessons, uploaded materials, and latest revision |
| POST | `/courses` | Instructor | Create draft course |
| PATCH | `/courses/:courseId` | Instructor (owner) | Update draft course metadata (`title`, `description`, `thumbnail`, `categoryId`, `difficulty`; DRAFT only) |
| DELETE | `/courses/:courseId` | Owner or Admin | Delete course (cascades curriculum, revisions, enrollments, and progress) |
| GET | `/courses/:courseId/students` | Owner or Admin | Active students enrolled in the course (`?page=`, `?limit=`) |
| GET | `/admin/courses` | Admin | All courses (`?status=`, `?page=`, `?limit=`) |
| PATCH | `/admin/courses/:courseId/publish` | Admin | Publish a DRAFT course (requires latest submitted revision APPROVED) |

#### Course Revisions — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/courses/:courseId/revisions` | Instructor (owner) | Create a revision draft snapshot (409 if a DRAFT/PENDING revision already exists) |
| GET | `/courses/:courseId/revisions` | Instructor (owner) / Admin | List revisions for a course (not paginated) |
| GET | `/courses/:courseId/revisions/:revisionId` | Instructor (owner) / Admin | Revision details |
| PUT | `/courses/:courseId/revisions/:revisionId/content` | Instructor (owner) | Replace draft revision content (modules/lessons/material refs; DRAFT only) |
| POST | `/courses/:courseId/revisions/:revisionId/submit` | Instructor (owner) | Submit a DRAFT revision for admin review → PENDING |
| GET | `/admin/revisions` | Admin | Revisions for review (`?status=` default `PENDING`, `?page=`, `?limit=`) |
| PATCH | `/admin/revisions/:revisionId/review` | Admin | Approve or reject a PENDING revision with optional `reviewComment` |

#### Enrollments — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/courses/:courseId/enroll` | Student | Enroll (201) or reactivate a cancelled enrollment (200); 409 if already active |
| DELETE | `/courses/:courseId/enroll` | Student | Cancel active enrollment |
| GET | `/enrollments/my-courses` | Student | My enrollments (`?status=ACTIVE\|CANCELLED`, `?page=`, `?limit=`) |
| GET | `/courses/:courseId/enrollment` | Student | My enrollment status for a course (404 if none) |
| GET | `/admin/enrollments` | Admin | All platform enrollments (`?status=`, `?page=`, `?limit=`) |

#### Learning — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/lessons/:lessonId` | Authenticated | Lesson details + `video` + `materials` with file URLs (students need ACTIVE enrollment; instructors must own the course; admins allowed) |
| GET | `/lessons/:lessonId/progress` | Student | My progress for a lesson (requires ACTIVE enrollment) |
| PATCH | `/lessons/:lessonId/progress` | Student | Mark complete/incomplete (`{ "isCompleted": boolean }`) |
| GET | `/courses/:courseId/progress` | Student | Aggregated progress for an enrolled course (`totalLessons`, `completedLessons`, `progressPercentage`) |

#### Uploads — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| POST | `/uploads/videos` | Instructor | Upload video (mp4/webm/mov/avi/mkv, max 500 MB) |
| POST | `/uploads/materials` | Instructor | Upload PDF material (requires `title` field, max 20 MB) |
| POST | `/uploads/thumbnails` | Authenticated | Upload thumbnail/profile image (jpg/png/webp/gif, max 5 MB) |

Files are validated by content (magic bytes), stored in `Backend/uploads/<type>/`, and recorded in the `Asset` table. Upload response contains the asset `id` and `fileUrl`; course revisions reference asset IDs, while profile pictures reference a `THUMBNAIL` asset ID.

#### Profile — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/profile/me` | Authenticated | Current profile (role-specific fields) |
| PATCH | `/profile/me` | Authenticated | Update role-allowed fields (admin: `name`; student: `name`, `bio`, `learningInterests`, `profilePictureAssetId`; instructor: `name`, `bio`, `expertise`, `experience`, `profilePictureAssetId`) |

`profilePictureAssetId` must refer to an uploaded `THUMBNAIL` asset.

#### Dashboards & Misc — `/api/v1`

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/student/dashboard` | Student | Active enrolled count, completed courses, 5 most recent courses with progress |
| GET | `/instructor/dashboard` | Instructor | Course counts (total/published/pending), active learner count, 5 most recent courses |
| GET | `/instructor/students` | Instructor | Unique students with active enrollments in owned courses (`?page=`, `?limit=`) |
| GET | `/admin/dashboard` | Admin | Platform-wide stats (users, students, instructors, courses, published courses, pending revisions, enrollments) |
| GET | `/health` | Public | Health check |

---

## Core Workflows

### 1. Authentication & Authorization
1. Student registers (`POST /auth/register`) → bcrypt hash (12 rounds) + `StudentProfile` created.
2. Login (`POST /auth/login`) → checks password + `isActive`, signs JWT `{ sub: userId, role }` (expires in `1d`). Deactivated accounts receive `403`.
3. Frontend stores token + user in `localStorage`, attaches `Authorization: Bearer` on every request via `api.js`.
4. On any protected route, `authenticate` verifies the JWT, then loads the user through a 30-second in-memory cache (with in-flight lookup deduplication) that is cleared after every successful mutation. Missing or deactivated accounts are rejected, and active users are attached as `req.user`.
5. `authorize(...roles)` enforces role access per route. A missing/invalid/expired token returns `401`; on protected pages `api.js` clears the stored session and returns to `../login.html`.

### 2. Course Publication (Revision Workflow)
```mermaid
stateDiagram-v2
    state "Course: DRAFT" as CourseDraft
    state "Revision: DRAFT" as RevDraft
    state "Revision: PENDING" as RevPending
    state "Revision: APPROVED" as RevApproved
    state "Revision: REJECTED" as RevRejected
    state "Course: PUBLISHED" as Published

    [*] --> CourseDraft: Instructor creates course
    CourseDraft --> CourseDraft: Edit metadata / build curriculum
    CourseDraft --> RevDraft: Create revision
    RevDraft --> RevDraft: Update snapshot
    RevDraft --> RevPending: Submit for review
    RevPending --> RevApproved: Admin approves (snapshot applied)
    RevPending --> RevRejected: Admin rejects with comment
    RevRejected --> RevDraft: Create replacement revision
    RevApproved --> RevDraft: Create replacement revision
    Published --> RevDraft: Create revision for live update
    CourseDraft --> Published: Admin publishes (latest revision APPROVED)
    Published --> Published: Revision approved (snapshot applied live)

    classDef draft fill:#e0e7ff,stroke:#4f46e5,color:#312e81,stroke-width:2px
    classDef pending fill:#fef3c7,stroke:#d97706,color:#78350f,stroke-width:2px
    classDef approved fill:#d1fae5,stroke:#059669,color:#064e3b,stroke-width:2px
    classDef rejected fill:#ffe4e6,stroke:#e11d48,color:#881337,stroke-width:2px

    class CourseDraft,RevDraft draft
    class RevPending pending
    class RevApproved,Published approved
    class RevRejected rejected
```

Course status (`DRAFT` / `PUBLISHED`) and revision status (`DRAFT` / `PENDING` / `APPROVED` / `REJECTED`) are separate fields; the diagram overlays the revision lifecycle on the course lifecycle. Revisions approved while the course is already `PUBLISHED` apply their snapshot live, so the course stays `PUBLISHED`.

- Each course can have at most one editable (`DRAFT`) or awaiting-review (`PENDING`) revision at a time; creating another returns `409`.
- Draft courses can be edited directly with `PATCH /courses/:id`; published (and archived) courses must be changed through revisions and admin re-approval.
- Approving a revision validates its snapshot and applies it to the live course/curriculum in a transaction (`title`, `description`, category, difficulty, thumbnail, modules, lessons, materials). Rejecting records `reviewComment` without changing the course.
- `PATCH /admin/courses/:id/publish` only succeeds while the course is still `DRAFT`, its **latest submitted revision** is `APPROVED`, and it has not already been published. It sets status `PUBLISHED` and `publishedAt`.
- In the admin dashboard, approving a revision for a `DRAFT` course triggers publishing as the next step; for an already `PUBLISHED` course, only the revision review is performed.

### 3. Enrollment & Reactivation
- Only `PUBLISHED` courses can be enrolled in.
- `POST /courses/:courseId/enroll`:
  - returns `409` if the enrollment is already `ACTIVE`,
  - if a `CANCELLED` enrollment exists, reactivates it (`200`) and keeps lesson progress,
  - otherwise creates a new `ACTIVE` enrollment (`201`).
- Cancelling (`DELETE /courses/:courseId/enroll`) sets `status = CANCELLED` and `cancelledAt`; the record remains so progress can be restored on re-enrollment.

### 4. Learning & Progress
- Opening an enrolled course loads its curriculum structure from the public course details endpoint, then fetches each lesson's protected video URL and PDF materials through authenticated `GET /lessons/:id` alongside `GET /lessons/:id/progress`.
- Public course endpoints expose curriculum metadata (module/lesson titles, descriptions, positions, durations) but never video URLs or material file URLs.
- For students, lesson content is only available while the enrollment is `ACTIVE`: cancelling makes `GET /lessons/:id` and progress routes return `403`; re-enrolling restores access to preserved progress.
- Toggling completion calls `PATCH /lessons/:id/progress` → upserts `LessonProgress` for the student's active enrollment.
- Course progress is `completedLessons / totalLessons * 100` (0 when there are no lessons). `GET /student/dashboard` returns the 5 most recent active courses with progress; the student UI falls back to `GET /courses/:courseId/progress` for older active enrollments.

### 5. File Uploads
- Multer writes the incoming file to `Backend/uploads/<folder>/` with a temporary UUID filename; `file-type` then inspects the actual bytes and maps them to an allowed MIME/extension.
- Valid files are renamed with the detected extension and recorded in `Asset` (`assetType`, `fileUrl`, `originalFilename`, `mimeType`, `fileSize`). The public URL (`/uploads/<folder>/<uuid>.<ext>`) is returned in the response.
- PDF uploads also require a `title` (1–150 characters) in the multipart body.
- Invalid files (wrong type, missing PDF title, validation failure) are removed from disk and rejected with `400`; oversized files return `413`.
- Limits: videos 500 MB, PDF materials 20 MB, thumbnails/profile images 5 MB.

---

## Frontend Architecture

- **Config** (`js/config.js`): single source of truth for `API_BASE_URL`, `UPLOADS_BASE_URL`, `DEFAULT_PAGE_SIZE`, and `localStorage` keys:
  - Active keys: `elearning_token`, `elearning_user`, `elearning_notes_<lessonId>`.
  - Reserve keys defined in config: `elearning_active_tab`, `elearning_active_course_id`, `elearning_active_lesson_id`.
- **Auth** (`js/auth.js`): token/user helpers plus `requireAuth(role, loginPath)` route guard — redirects unauthenticated users to login (saving the intended URL in `sessionStorage.redirect_after_login`, consumed by `login.js`) and wrong-role users to their own portal.
- **API client** (`js/api.js`): `ApiService.request()` wraps `fetch`, injects `Content-Type: application/json` (skipped for `FormData`), adds the Bearer token, normalizes errors (`err.status`, `err.data`), and on `401` clears the session and redirects to `../login.html` from protected pages. GET responses are cached in browser memory per token/endpoint (`cacheTtl`) with in-flight deduplication; caches clear after successful mutations or authentication changes. Domain groups: `api.auth`, `api.categories`, `api.courses`, `api.enrollments`, `api.learning`, `api.dashboard`, `api.admin`, `api.instructor`, `api.profile`, `api.uploads`.
- **Pages:**
  - `login.html` + `js/login.js` — redirects already-authenticated users to their role portal.
  - `register.html` + `js/register.js` — auto-logs in after registration.
  - `student/index.html` + `js/student.js` — tabbed SPA: Enrolled Courses, All Courses, Learning Progress, Profile, plus a Learning Player view with Overview/Materials/Notes sub-tabs and a PDF reader modal. Notes are stored per lesson in `localStorage`.
  - `instructor/dashboard.html` — tabs: Studio Overview, My Courses & Curriculum, Enrolled Learners, Profile & Credentials.
  - `admin/dashboard.html` — tabs: Dashboard Overview, Course Revisions, User Management, Categories, Platform Enrollments.
- **No runtime bundler:** pages are plain HTML with `<script type="module">`; Tailwind is served as prebuilt `css/tailwind.css`, Lucide from `vendor/lucide.min.js`, and Inter from self-hosted files in `vendor/fonts/` via `css/fonts.css`.

---

## Security

### Implemented Controls

- Passwords are hashed with bcrypt (12 rounds) and never returned by the API.
- JWTs expire after `1d`; protected requests reload the user through a 30-second in-memory cache (cleared after every successful mutation) so deactivated, deleted, or role-changed accounts are handled immediately.
- Role-based authorization (`ADMIN`, `INSTRUCTOR`, `STUDENT`) is enforced on every sensitive route.
- Instructors can only access and modify resources they own (courses, revisions, curriculum, lesson content).
- Lesson videos and PDF materials are only returned by `GET /lessons/:id` to an actively enrolled student (or the owning instructor / an admin); public course endpoints omit protected URLs. Uploaded files are served as static assets from `/uploads/...` with UUID filenames rather than signed, expiring URLs.
- Uploads are validated by content (magic bytes) and size limits; stored filenames are replaced with UUIDs. Invalid files are removed from disk.
- Secrets (`DATABASE_URL`, `JWT_SECRET`, `ADMIN_PASSWORD`) live only in gitignored `Backend/.env`; `.env.example` contains placeholders.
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
| Prisma schema errors or missing tables/columns | Apply migrations with `npx prisma migrate deploy` (or `npx prisma db push` for a scratch database), then restart the backend. |
| Upload returns `413` | File exceeds the route limit (videos 500 MB, PDF materials 20 MB, thumbnails 5 MB). |
| Upload returns `400` | File content failed magic-byte validation, or a PDF upload is missing its `title` field. |
| Frontend logs CORS errors / blank data | Ensure backend is running on the URL configured in `Frontend/js/config.js` (`http://localhost:5000/api/v1`) and that you opened the frontend via `http://`, not `file://`. |
| Browser shows old JS/CSS after changes | Hard refresh (`Ctrl+Shift+R`). |
| First load/tab switch is slow | The default database is remote (Neon); queries can take a few seconds. |
| PDF link returns 404 | The `Material.fileUrl` record points to a file missing from `Backend/uploads/materials/`. Re-upload the material; `uploads/` is gitignored and not synced with DB backups. |
| Login says invalid credentials for admin | Confirm `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `Backend/.env`, then run `node prisma/seed.js` in `Backend/` (it creates the admin only if that email does not exist yet). |
| Login says account is deactivated (`403`) | An admin must reactivate the user from User Management (`PATCH /users/:id/status`). |

---

## License

This project is provided for educational purposes. See the repository owner for licensing terms.
