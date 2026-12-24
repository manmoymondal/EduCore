/**
 * EduCore - Student Portal Controller
 * Full-featured controller driving the Student Dashboard, Catalog, Learning Player & Profile
 */
import { api } from './api.js';
import { auth } from './auth.js';
import { CONFIG } from './config.js';
import {
  formatSeconds,
  formatBytes,
  formatDate,
  getInitials,
  escapeHtml,
  parseYouTubeId,
  accentClasses,
  getCategoryAccent,
  showToast,
  triggerPdfDownload
} from './utils.js';

// Enforce student authentication
if (!auth.requireAuth('STUDENT', '../login.html')) {
  // Redirect initiated in requireAuth
}

// Bundled local sample video for fallback / demo lessons. It is served from
// the same origin as the app so playback never depends on third-party hosts.
const SAMPLE_VIDEO_URL = '/assets/videos/sample-lesson.mp4';
const SAMPLE_VIDEOS = {
  bunny: SAMPLE_VIDEO_URL,
  elephants: SAMPLE_VIDEO_URL,
  blazes: SAMPLE_VIDEO_URL,
  escapes: SAMPLE_VIDEO_URL,
  fun: SAMPLE_VIDEO_URL,
  steel: SAMPLE_VIDEO_URL,
  subaru: SAMPLE_VIDEO_URL
};

// Uploaded files are always served from the backend's /uploads path. Normalize
// stored URLs to the current origin so uploaded videos keep playing even if
// they were uploaded through a different hostname or tunnel URL.
function resolveMediaUrl(rawUrl) {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/')) {
    return `${CONFIG.UPLOADS_BASE_URL}${rawUrl}`;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.pathname.startsWith('/uploads/')) {
      return `${CONFIG.UPLOADS_BASE_URL}${parsed.pathname}${parsed.search}`;
    }
  } catch {
    // Not an absolute URL; fall through and return it unchanged.
  }
  return rawUrl;
}

// YouTube refuses embedded playback when the parent page is hosted on a
// loopback IP such as 127.0.0.1. Route those embeds through a same-server
// localhost wrapper page so the YouTube iframe sees a valid localhost referrer.
function getYouTubeEmbedUrl(videoId) {
  const hostname = window.location.hostname;
  const isLoopbackIp = /^(127(?:\.\d{1,3}){3}|\[::1\]|::1)$/.test(hostname);

  if (isLoopbackIp) {
    const backendUrl = new URL(CONFIG.UPLOADS_BASE_URL, window.location.origin);
    const wrapperUrl = new URL('/youtube-embed.html', backendUrl);
    if (/^(127(?:\.\d{1,3}){3}|\[::1\]|::1)$/.test(wrapperUrl.hostname)) {
      wrapperUrl.hostname = 'localhost';
    }
    wrapperUrl.searchParams.set('v', videoId);
    return wrapperUrl.toString();
  }

  const embedParams = new URLSearchParams({
    autoplay: '0',
    enablejsapi: '1',
    rel: '0',
    origin: window.location.origin
  });
  return `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${embedParams.toString()}`;
}

// Initial state
const state = {
  activeTab: 'enrolled', // 'enrolled' | 'all-courses' | 'progress' | 'profile' | 'learning'
  searchQuery: '',
  categoryFilter: 'All',
  activeCourseId: null,
  activeLessonId: null,
  overviewCourseId: null,
  learningSubTab: 'overview', // 'overview' | 'materials' | 'notes'
  playbackRate: 1,
  lessonNotes: {},
  activePdfModal: null,

  student: {
    name: 'Student',
    email: '',
    major: 'Computer Science',
    semester: 'Fall Semester',
    bio: '',
    learningInterests: [],
    profilePicture: null
  },

  weeklyHours: [
    { day: 'Mon', hours: 2.5 },
    { day: 'Tue', hours: 3.2 },
    { day: 'Wed', hours: 1.8 },
    { day: 'Thu', hours: 4.0 },
    { day: 'Fri', hours: 2.9 },
    { day: 'Sat', hours: 3.5 },
    { day: 'Sun', hours: 2.1 }
  ],

  courses: [],
  categories: ['All'],
  dashboardStats: {
    enrolledCourses: 0,
    completedCourses: 0,
    recentCourses: []
  },
  navInteracted: false,
  lessonProgress: {}, // { [lessonId]: boolean }
  courseProgress: {}, // { [courseId]: { totalLessons, completedLessons, progressPercentage } }
  isLoading: true
};

// =============================================================================
// INITIALIZATION
// =============================================================================
document.addEventListener('DOMContentLoaded', async () => {
  setupGlobalDOMEvents();
  updateHeaderDate();
  
  // Set student user from local storage initially
  const storedUser = auth.getUser();
  if (storedUser) {
    state.student.name = storedUser.name || 'Student';
    state.student.email = storedUser.email || '';
    updateHeaderStudentInfo();
  }

  // Load live data from backend APIs
  await loadInitialData();
});

function updateHeaderDate() {
  const dateEl = document.getElementById('header-date');
  if (!dateEl) return;
  const now = new Date();
  const options = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' };
  dateEl.textContent = `${now.toLocaleDateString('en-US', options)} • Fall Semester`;
}

function updateHeaderStudentInfo() {
  const fullName = state.student.name.trim() || 'Student';
  const firstName = fullName.split(' ')[0];
  const initials = getInitials(fullName);

  const greetingEl = document.getElementById('header-greeting');
  const shortNameEl = document.getElementById('header-short-name');
  const avatarEl = document.getElementById('header-avatar');

  if (greetingEl) greetingEl.textContent = `Good Afternoon, ${fullName}`;
  if (shortNameEl) shortNameEl.textContent = firstName;
  if (avatarEl) {
    if (state.student.profilePicture) {
      avatarEl.innerHTML = `<img src="${state.student.profilePicture}" alt="${fullName}" class="w-full h-full object-cover">`;
    } else {
      avatarEl.textContent = initials;
    }
  }

  // Update counts on desktop sidebar badges
  const enrolledCount = state.courses.filter(c => c.enrolled).length;
  const allBadge = document.getElementById('badge-all-count');
  const enrolledBadge = document.getElementById('badge-enrolled-count');
  if (allBadge) allBadge.textContent = state.courses.length;
  if (enrolledBadge) enrolledBadge.textContent = enrolledCount;
}

// =============================================================================
// DATA FETCHING & SYNCHRONIZATION
// =============================================================================
async function loadInitialData() {
  state.isLoading = true;

  try {
    // 1. Start every independent bootstrap request at once. Previously these
    //    ran sequentially, so the portal waited for the sum of all latencies.
    const [
      profileResult,
      categoriesResult,
      dashboardResult,
      myCoursesResult,
      coursesResult
    ] = await Promise.allSettled([
      api.profile.getProfile(),
      api.categories.getAll(),
      api.dashboard.getStudentDashboard(),
      api.enrollments.getMyCourses({ limit: 100 }),
      api.courses.getAll({ limit: 50 })
    ]);

    // 2. Profile
    if (profileResult.status === 'fulfilled') {
      const p = profileResult.value?.data;
      if (p) {
        state.student.name = p.user?.name || state.student.name;
        state.student.email = p.user?.email || state.student.email;
        state.student.bio = p.bio || '';
        state.student.learningInterests = p.learningInterests || [];
        state.student.profilePicture = p.profilePicture || null;
        updateHeaderStudentInfo();
      }
    } else {
      console.warn('Could not load profile from server:', profileResult.reason);
    }

    // 3. Categories
    if (categoriesResult.status === 'fulfilled') {
      const catRes = categoriesResult.value;
      if (catRes?.data?.categories) {
        const catNames = catRes.data.categories.map(c => c.name);
        state.categories = ['All', ...catNames];
      }
    } else {
      console.warn('Could not load categories:', categoriesResult.reason);
    }

    // 4. Dashboard metrics & enrollment IDs
    let enrolledCourseIds = new Set();
    const activeEnrollmentCourseIds = [];
    let dashboardRecentCourses = [];

    if (dashboardResult.status === 'fulfilled') {
      const dashRes = dashboardResult.value;
      if (dashRes?.data) {
        state.dashboardStats = dashRes.data;
        dashboardRecentCourses = Array.isArray(dashRes.data.recentCourses) ? dashRes.data.recentCourses : [];
      }
    } else {
      console.warn('Could not load dashboard from server:', dashboardResult.reason);
    }

    if (myCoursesResult.status === 'fulfilled') {
      const myCoursesRes = myCoursesResult.value;
      if (myCoursesRes?.data) {
        myCoursesRes.data.forEach(en => {
          if (en.status === 'ACTIVE') {
            const id = en.courseId || en.course?.id;
            if (id) {
              enrolledCourseIds.add(id);
              activeEnrollmentCourseIds.push(id);
            }
          }
        });
      }
    } else {
      console.warn('Could not load enrollments from server:', myCoursesResult.reason);
    }

    // 5. Published catalog
    try {
      if (coursesResult.status !== 'fulfilled') {
        throw coursesResult.reason;
      }

      const coursesRes = coursesResult.value;
      if (coursesRes?.data && Array.isArray(coursesRes.data) && coursesRes.data.length > 0) {
        state.courses = coursesRes.data.map(c => {
          const isEnrolled = enrolledCourseIds.has(c.id);
          const accent = getCategoryAccent(c.category?.name);
          return {
            id: c.id,
            title: c.title,
            instructor: c.instructor?.name || 'Faculty Lecturer',
            instructorRole: c.instructor?.instructorProfile?.expertise || 'Course Instructor',
            instructorBio: c.instructor?.instructorProfile?.bio || '',
            category: c.category?.name || 'General',
            rating: '4.9',
            studentsCount: c._count?.enrollments ? `${c._count.enrollments.toLocaleString()}` : '500+',
            duration: '12.0 hrs',
            level: c.difficulty ? c.difficulty.charAt(0) + c.difficulty.slice(1).toLowerCase() : 'Beginner',
            enrolled: isEnrolled,
            hoursCompleted: 0,
            accent,
            icon: accent === 'emerald' ? 'layout-template' : accent === 'amber' ? 'git-branch' : accent === 'violet' ? 'brain-circuit' : accent === 'sky' ? 'cloud' : 'code-2',
            lessonSummary: c.description || '',
            fullDescription: c.description || '',
            outcomes: [
              'Build practical, portfolio-ready fluency through guided lectures and materials.',
              'Master core architectural patterns and university standards.'
            ],
            lessons: [],
            progressSummary: null
          };
        });

        // Merge per-course progress from dashboard (recent enrolled courses)
        dashboardRecentCourses.forEach((recent) => {
          const courseId = recent.course?.id || recent.courseId;
          const target = state.courses.find(c => c.id === courseId);
          if (target && recent.progress) {
            target.progressSummary = recent.progress;
            if (!target.enrolled && recent.status === 'ACTIVE') {
              target.enrolled = true;
            }
          }
        });

        // The dashboard only includes the 5 most recent courses.
        // Fetch progress for any older active enrollments in parallel.
        const missingProgressIds = activeEnrollmentCourseIds.filter(id =>
          !id.startsWith('mock-') && !state.courses.find(c => c.id === id)?.progressSummary
        );
        await Promise.all(missingProgressIds.map(async (courseId) => {
          try {
            const progressRes = await api.learning.getCourseProgress(courseId);
            const target = state.courses.find(c => c.id === courseId);
            if (target && progressRes?.data) {
              target.progressSummary = {
                totalLessons: progressRes.data.totalLessons,
                completedLessons: progressRes.data.completedLessons,
                progressPercentage: progressRes.data.progressPercentage
              };
            }
          } catch {
            // Ignore individual progress failures; the course stays usable.
          }
        }));
      } else {
        // Fallback sample courses if database has no published courses yet
        loadFallbackSampleCourses(enrolledCourseIds);
      }
    } catch (err) {
      console.warn('Using fallback courses due to API error:', err);
      loadFallbackSampleCourses(enrolledCourseIds);
    }

  } catch (globalErr) {
    console.error('Initialization error:', globalErr);
  } finally {
    state.isLoading = false;
    updateHeaderStudentInfo();
    if (!state.navInteracted) {
      switchTab('enrolled');
    } else {
      renderCurrentView();
    }
  }
}

function loadFallbackSampleCourses(enrolledCourseIds) {
  state.courses = [
    {
      id: 'mock-1',
      title: 'Full-Stack Web Development',
      instructor: 'Dr. Sarah Jenkins',
      instructorRole: 'Associate Professor of Software Engineering',
      instructorBio: 'Dr. Sarah Jenkins specializes in distributed web architectures, API security, and scalable cloud-native applications.',
      category: 'Development',
      rating: '4.9',
      studentsCount: '2,340',
      duration: '18.0 hrs',
      level: 'Intermediate',
      enrolled: true,
      hoursCompleted: 14.5,
      accent: 'indigo',
      icon: 'code-2',
      lessonSummary: 'Master modern component architecture, RESTful Express services, relational query tuning, JWT security, and containerized CI/CD.',
      fullDescription: 'Build production-grade web applications from database schema to responsive UI. You will architect modular frontends, secure REST APIs with refresh token rotation, optimize SQL queries, and automate Docker deployments.',
      outcomes: [
        'Design predictable frontend component state and unidirectional data flows.',
        'Build structured RESTful Express services with validation and error middleware.',
        'Normalize relational schemas and eliminate N+1 bottlenecks with composite indexes.',
        'Implement stateless JWT authentication, refresh rotation, and Docker CI/CD pipelines.'
      ],
      lessons: [
        {
          id: 'mock-1-101',
          module: 'Module 1: Modern Frontend & API Foundations',
          number: 1,
          title: 'Component Architecture & State Patterns',
          duration: '14:20',
          completed: true,
          videoUrl: SAMPLE_VIDEOS.blazes,
          summary: 'Explore scalable component composition, unidirectional data flow, and predictable state hydration in modern single-page web applications.',
          chapters: [
            { time: 0, label: '00:00 — Course Roadmap & Tooling Setup' },
            { time: 15, label: '00:15 — Atomic vs. Feature-Sliced Components' },
            { time: 35, label: '00:35 — Lifting State & Custom Hooks' }
          ],
          pdfs: [
            {
              id: 'pdf-101a',
              title: 'Module_01_Frontend_Architecture_Slides.pdf',
              size: '2.4 MB',
              pages: 18,
              highlights: [
                'Comparison of local component state, context providers, and atomic stores.',
                'Folder structure blueprint for medium-to-large production web apps.',
                'Checklist for preventing unnecessary re-renders.'
              ]
            }
          ]
        },
        {
          id: 'mock-1-102',
          module: 'Module 1: Modern Frontend & API Foundations',
          number: 2,
          title: 'Designing RESTful Express Services',
          duration: '18:45',
          completed: true,
          videoUrl: SAMPLE_VIDEOS.escapes,
          summary: 'Build clean, resource-oriented API routes with structured error middleware, request schema validation, and standardized HTTP status codes.',
          chapters: [
            { time: 0, label: '00:00 — REST Resource Naming Conventions' },
            { time: 20, label: '00:20 — Express Middleware Pipeline' },
            { time: 45, label: '00:45 — Centralized Error Handling' }
          ],
          pdfs: [
            {
              id: 'pdf-102a',
              title: 'REST_API_Design_Cheatsheet.pdf',
              size: '1.1 MB',
              pages: 6,
              highlights: [
                'HTTP status code matrix (200, 201, 204, 400, 401, 403, 404, 422, 500).',
                'Pagination, filtering, and sorting query parameter standards.'
              ]
            }
          ]
        },
        {
          id: 'mock-1-103',
          module: 'Module 1: Modern Frontend & API Foundations',
          number: 3,
          title: 'Database Modeling & Query Optimization',
          duration: '22:10',
          completed: true,
          videoUrl: SAMPLE_VIDEOS.fun,
          summary: 'Design normalized relational schemas, implement composite indexes, and eliminate N+1 query bottlenecks.',
          chapters: [
            { time: 0, label: '00:00 — Entity-Relationship Normalization' },
            { time: 25, label: '00:25 — B-Tree Indexes & EXPLAIN ANALYZE' }
          ],
          pdfs: [
            {
              id: 'pdf-103a',
              title: 'SQL_Indexing_and_Schema_Workbook.pdf',
              size: '3.2 MB',
              pages: 24,
              highlights: [
                '1NF, 2NF, and 3NF worked examples with e-learning database tables.',
                'Index selectivity rules and query execution plan walkthrough.'
              ]
            }
          ]
        },
        {
          id: 'mock-1-104',
          module: 'Module 2: Security & Production Deployment',
          number: 4,
          title: 'RESTful API Authentication & JWT',
          duration: '19:35',
          completed: false,
          videoUrl: SAMPLE_VIDEOS.bunny,
          summary: 'Learn how to secure Node & Express endpoints using JSON Web Tokens, short-lived access tokens, refresh token rotation, and HTTP-only cookies.',
          chapters: [
            { time: 0, label: '00:00 — Session Cookies vs. Stateless JWTs' },
            { time: 30, label: '00:30 — Signing & Verifying RS256 Payloads' },
            { time: 75, label: '01:15 — Refresh Token Rotation & Revocation' }
          ],
          pdfs: [
            {
              id: 'pdf-104a',
              title: 'JWT_Authentication_Security_Guide.pdf',
              size: '1.8 MB',
              pages: 14,
              highlights: [
                'Anatomy of a JWT: Header, Payload, and Cryptographic Signature.',
                'Mitigating XSS and CSRF attacks with HttpOnly + SameSite cookies.'
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'mock-2',
      title: 'UI/UX Design Systems & Figma',
      instructor: 'Prof. Marcus Vance',
      instructorRole: 'Principal Product Designer & Lecturer',
      instructorBio: 'Prof. Marcus Vance leads multi-platform design systems and teaches accessible interface architecture in Figma.',
      category: 'Design',
      rating: '4.9',
      studentsCount: '1,890',
      duration: '16.0 hrs',
      level: 'Beginner',
      enrolled: true,
      hoursCompleted: 8.0,
      accent: 'emerald',
      icon: 'layout-template',
      lessonSummary: 'Build scalable multi-brand design tokens, fluid grid constraints, and WCAG AAA accessible component libraries in Figma.',
      fullDescription: 'Learn to architect enterprise-ready design systems from first principles. You will define semantic color and spacing tokens, configure multi-theme Figma variables, build responsive Auto-Layout components, and deliver WCAG-compliant developer handoffs.',
      outcomes: [
        'Establish an 8pt spatial rhythm and semantic color/typography token hierarchies.',
        'Configure Figma local variables for light, dark, and multi-brand theme switching.'
      ],
      lessons: [
        {
          id: 'mock-2-201',
          module: 'Module 1: Foundations & Design Tokens',
          number: 1,
          title: 'Color Scales, Typography & Spacing Grids',
          duration: '15:10',
          completed: true,
          videoUrl: SAMPLE_VIDEOS.elephants,
          summary: 'Establish an 8pt spatial rhythm, fluid modular type hierarchy, and perceptual color ramps for light and dark interfaces.',
          chapters: [{ time: 0, label: '00:00 — The 8pt Spatial Grid System' }],
          pdfs: [
            {
              id: 'pdf-201a',
              title: 'Design_Tokens_Architecture_Handbook.pdf',
              size: '4.1 MB',
              pages: 22,
              highlights: ['Naming taxonomy: surface, border, text, and interactive intent tokens.']
            }
          ]
        },
        {
          id: 'mock-2-202',
          module: 'Module 1: Foundations & Design Tokens',
          number: 2,
          title: 'Figma Variables & Multi-Theme Modes',
          duration: '17:40',
          completed: false,
          videoUrl: SAMPLE_VIDEOS.subaru,
          summary: 'Bind Figma local variables to component properties so entire screens switch seamlessly between themes.',
          chapters: [{ time: 0, label: '00:00 — Creating Variable Collections' }],
          pdfs: [
            {
              id: 'pdf-202a',
              title: 'Figma_Variables_Workshop_Guide.pdf',
              size: '2.9 MB',
              pages: 15,
              highlights: ['Step-by-step variable scoping for corner radius, spacing, and fills.']
            }
          ]
        }
      ]
    },
    {
      id: 'mock-3',
      title: 'Data Structures & Algorithms',
      instructor: 'Dr. Priya Nair',
      instructorRole: 'Professor of Theoretical Computer Science',
      instructorBio: 'Dr. Priya Nair researches graph optimization, combinatorial algorithms, and high-performance data structures.',
      category: 'Computer Science',
      rating: '4.9',
      studentsCount: '3,110',
      duration: '23.0 hrs',
      level: 'Advanced',
      enrolled: false,
      hoursCompleted: 0,
      accent: 'amber',
      icon: 'git-branch',
      lessonSummary: 'Master algorithmic complexity, balanced trees, graph traversals, and dynamic programming optimization techniques.',
      fullDescription: 'Strengthen your algorithmic problem-solving foundations. You will analyze asymptotic recurrences, implement self-balancing trees and priority heaps, solve weighted shortest-path problems, and formulate dynamic programming reductions.',
      outcomes: [
        'Prove asymptotic bounds using Big-O notation and the Master Theorem.',
        'Implement binary heaps and AVL tree rotations with guaranteed O(log n) bounds.'
      ],
      lessons: [
        {
          id: 'mock-3-301',
          module: 'Module 1: Trees & Heaps',
          number: 1,
          title: 'Asymptotic Analysis & Recurrence Relations',
          duration: '16:00',
          completed: false,
          videoUrl: SAMPLE_VIDEOS.steel,
          summary: 'Analyze time and space complexity with Big-O, Theta, and the Master Theorem.',
          chapters: [{ time: 0, label: '00:00 — Amortized Complexity Intuition' }],
          pdfs: [
            {
              id: 'pdf-301a',
              title: 'Asymptotic_Complexity_Reference.pdf',
              size: '1.4 MB',
              pages: 11,
              highlights: ['Common recurrence solutions and space-time trade-off table.']
            }
          ]
        }
      ]
    }
  ];
}

// =============================================================================
// GLOBAL EVENT WIRING
// =============================================================================
function setupGlobalDOMEvents() {
  // Mobile drawer controls
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const mobileClose = document.getElementById('mobile-drawer-close');
  const mobileBackdrop = document.getElementById('mobile-drawer-backdrop');
  if (mobileBtn) mobileBtn.addEventListener('click', () => toggleMobileDrawer(true));
  if (mobileClose) mobileClose.addEventListener('click', () => toggleMobileDrawer(false));
  if (mobileBackdrop) mobileBackdrop.addEventListener('click', () => toggleMobileDrawer(false));

  // Top header buttons
  const homeBtn = document.getElementById('header-home-btn');
  const profilePill = document.getElementById('header-profile-pill');
  if (homeBtn) homeBtn.addEventListener('click', () => { state.navInteracted = true; switchTab('enrolled'); });
  if (profilePill) profilePill.addEventListener('click', () => { state.navInteracted = true; switchTab('profile'); });

  // Navigation tab buttons (desktop & mobile)
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const tab = btn.getAttribute('data-nav');
      if (tab) {
        state.navInteracted = true;
        switchTab(tab);
        toggleMobileDrawer(false);
      }
    });
  });

  // Logout modal events
  const logoutBtn = document.getElementById('logout-btn');
  const mobileLogoutBtn = document.getElementById('mobile-logout-btn');
  const logoutCancel = document.getElementById('logout-modal-cancel');
  const logoutConfirm = document.getElementById('logout-modal-confirm');
  const logoutBackdrop = document.getElementById('logout-modal-backdrop');

  if (logoutBtn) logoutBtn.addEventListener('click', openLogoutModal);
  if (mobileLogoutBtn) mobileLogoutBtn.addEventListener('click', openLogoutModal);
  if (logoutCancel) logoutCancel.addEventListener('click', closeLogoutModal);
  if (logoutBackdrop) logoutBackdrop.addEventListener('click', closeLogoutModal);
  if (logoutConfirm) logoutConfirm.addEventListener('click', handleLogout);

  // PDF modal close events
  const pdfCloseBtn = document.getElementById('pdf-modal-close-btn');
  const pdfBackdrop = document.getElementById('pdf-modal-backdrop');
  const pdfDownloadBtn = document.getElementById('pdf-modal-download-btn');
  if (pdfCloseBtn) pdfCloseBtn.addEventListener('click', closePdfModal);
  if (pdfBackdrop) pdfBackdrop.addEventListener('click', closePdfModal);
  if (pdfDownloadBtn) pdfDownloadBtn.addEventListener('click', downloadCurrentPdf);

  // Course overview modal close
  const courseOverviewBackdrop = document.getElementById('course-overview-modal-backdrop');
  if (courseOverviewBackdrop) courseOverviewBackdrop.addEventListener('click', closeCourseOverviewModal);
}

function toggleMobileDrawer(open) {
  const drawer = document.getElementById('mobile-drawer');
  if (!drawer) return;
  if (open) {
    drawer.classList.remove('hidden');
  } else {
    drawer.classList.add('hidden');
  }
}

function openLogoutModal() {
  const modal = document.getElementById('logout-modal');
  if (!modal) return;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
}

function closeLogoutModal() {
  const modal = document.getElementById('logout-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
}

function handleLogout() {
  closeLogoutModal();
  auth.logout();
  showToast('Signed out safely. Redirecting to login...');
  setTimeout(() => {
    window.location.replace('../login.html');
  }, 600);
}

// =============================================================================
// TAB SWITCHING & WORKSPACE RENDERING
// =============================================================================
export function switchTab(tabName) {
  state.navInteracted = true;

  // Pause video if leaving the dedicated learning view
  if (state.activeTab === 'learning' && tabName !== 'learning') {
    const vid = document.getElementById('course-video-player');
    if (vid) vid.pause();
  }

  state.activeTab = tabName;

  // In dedicated 'learning' mode, hide the global left sidebar for theater breathing room
  const desktopSidebar = document.getElementById('desktop-sidebar');
  if (desktopSidebar) {
    if (tabName === 'learning') {
      desktopSidebar.classList.remove('lg:flex');
      desktopSidebar.classList.add('lg:hidden');
    } else {
      desktopSidebar.classList.remove('lg:hidden');
      desktopSidebar.classList.add('lg:flex');
    }
  }

  // Update active states across nav buttons
  document.querySelectorAll('.nav-item').forEach(btn => {
    const isTarget = btn.getAttribute('data-nav') === tabName;
    if (isTarget) {
      btn.classList.add('bg-indigo-50', 'text-indigo-700', 'font-semibold', 'shadow-2xs');
      btn.classList.remove('text-slate-600', 'hover:bg-slate-100', 'hover:text-slate-900');
    } else {
      btn.classList.remove('bg-indigo-50', 'text-indigo-700', 'font-semibold', 'shadow-2xs');
      btn.classList.add('text-slate-600', 'hover:bg-slate-100', 'hover:text-slate-900');
    }
  });

  renderCurrentView();
}

function renderCurrentView() {
  const container = document.getElementById('main-content');
  if (!container) return;

  container.classList.remove('fade-in');
  void container.offsetWidth;
  container.classList.add('fade-in');

  if (state.activeTab === 'enrolled') {
    container.innerHTML = renderEnrolledView();
  } else if (state.activeTab === 'all-courses') {
    container.innerHTML = renderAllCoursesView();
  } else if (state.activeTab === 'progress') {
    container.innerHTML = renderProgressView();
  } else if (state.activeTab === 'profile') {
    container.innerHTML = renderProfileView();
  } else if (state.activeTab === 'learning') {
    container.innerHTML = renderLearningPlayerView();
    initVideoPlayerEvents();
  }

  if (window.lucide) window.lucide.createIcons();
}

// =============================================================================
// COURSE STATS COMPUTATION
// =============================================================================
function getCourseStats(course) {
  const lessons = course.lessons || [];
  const summary = !lessons.length ? course.progressSummary : null;
  const totalLessons = lessons.length || Number(summary?.totalLessons) || 0;
  const completedLessons = lessons.length
    ? lessons.filter(l => l.completed).length
    : Number(summary?.completedLessons) || 0;
  const progress = totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0;
  const nextLessonObj = lessons.find(l => !l.completed) || lessons[lessons.length - 1] || null;
  const nextLessonText = totalLessons === 0
    ? 'Curriculum coming soon'
    : completedLessons === totalLessons
    ? 'All lessons completed — Course finished!'
    : nextLessonObj
    ? `Lesson ${nextLessonObj.number}: ${nextLessonObj.title}`
    : 'Open course to continue';

  return {
    totalLessons,
    completedLessons,
    progress,
    nextLessonObj,
    nextLessonText
  };
}

// =============================================================================
// VIEW 1: ENROLLED COURSES ("Continue Learning")
// =============================================================================
function renderEnrolledView() {
  const enrolled = state.courses.filter(c => c.enrolled);

  if (enrolled.length === 0) {
    return `
      <div class="space-y-6">
        <div>
          <h2 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Continue Learning</h2>
          <p class="text-sm text-slate-500 mt-0.5">Pick up where you left off across your enrolled courses</p>
        </div>
        <div class="bg-white rounded-3xl border border-slate-200/90 p-12 text-center max-w-lg mx-auto shadow-sm">
          <div class="w-16 h-16 rounded-3xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-4">
            <i data-lucide="book-open" class="w-8 h-8"></i>
          </div>
          <h3 class="text-lg font-bold text-slate-900">No Enrolled Courses Yet</h3>
          <p class="text-sm text-slate-500 mt-1.5 leading-relaxed">
            Browse our university catalog and enroll in published courses to begin your curriculum.
          </p>
          <button
            onclick="window.studentApp.switchTab('all-courses')"
            class="mt-6 inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <i data-lucide="compass" class="w-4 h-4"></i>
            <span>Browse All Courses</span>
          </button>
        </div>
      </div>
    `;
  }

  return `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Continue Learning</h2>
        <p class="text-sm text-slate-500 mt-0.5">Click any course or "Resume Lesson" to launch the interactive video classroom</p>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
        ${enrolled.map(course => {
          const colors = accentClasses[course.accent] || accentClasses.indigo;
          const stats = getCourseStats(course);
          return `
            <article
              onclick="window.studentApp.openCourseLearningPage('${course.id}')"
              class="cursor-pointer bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs hover:shadow-md hover:border-indigo-300 transition-all flex flex-col justify-between gap-5 group"
            >
              <div>
                <!-- Top Row: Icon + Category Badge + Lesson Count -->
                <div class="flex items-start justify-between gap-3">
                  <div class="flex items-center gap-3">
                    <div class="w-11 h-11 rounded-xl ${colors.bg} ${colors.text} flex items-center justify-center shrink-0">
                      <i data-lucide="${course.icon || 'book-open'}" class="w-5 h-5"></i>
                    </div>
                    <div>
                      <span class="inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${colors.badge}">
                        ${escapeHtml(course.category)}
                      </span>
                      <p class="text-xs text-slate-500 mt-1">${escapeHtml(course.instructor)}</p>
                    </div>
                  </div>
                  <span class="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg shrink-0">
                    ${stats.completedLessons}/${stats.totalLessons} Lessons
                  </span>
                </div>

                <!-- Course Title -->
                <h3 class="text-lg font-bold text-slate-900 group-hover:text-indigo-600 transition-colors mt-4 leading-snug">
                  ${escapeHtml(course.title)}
                </h3>

                <!-- Up Next Box -->
                <div class="mt-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
                  <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">Up Next</span>
                  <p class="text-xs sm:text-sm font-medium text-slate-700 mt-0.5 truncate">
                    ${escapeHtml(stats.nextLessonText)}
                  </p>
                </div>
              </div>

              <!-- Bottom Progress Bar + Resume CTA -->
              <div class="space-y-3 pt-1">
                <div>
                  <div class="flex items-center justify-between text-xs font-semibold mb-1.5">
                    <span class="text-slate-500">Progress</span>
                    <span class="text-slate-900 font-bold">${stats.progress}%</span>
                  </div>
                  <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div class="h-full ${colors.bar} rounded-full transition-all duration-300" style="width: ${stats.progress}%"></div>
                  </div>
                </div>

                <button
                  type="button"
                  onclick="event.stopPropagation(); window.studentApp.openCourseLearningPage('${course.id}');"
                  class="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-2xs transition-colors"
                >
                  <i data-lucide="play" class="w-4 h-4 fill-white"></i>
                  <span>${stats.progress >= 100 ? 'Review Course' : 'Resume Lesson'}</span>
                </button>
              </div>
            </article>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// =============================================================================
// VIEW 2: ALL COURSES CATALOG
// =============================================================================
function renderAllCoursesView() {
  const filtered = state.courses.filter(course => {
    const matchesCat = state.categoryFilter === 'All' || course.category === state.categoryFilter;
    const q = state.searchQuery.toLowerCase();
    const matchesQuery =
      course.title.toLowerCase().includes(q) ||
      course.instructor.toLowerCase().includes(q) ||
      course.category.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">All Courses</h2>
          <p class="text-sm text-slate-500 mt-0.5">Browse available university courses and launch interactive video lessons</p>
        </div>

        <!-- Search Input -->
        <div class="relative w-full sm:w-72">
          <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"></i>
          <input
            type="text"
            value="${escapeHtml(state.searchQuery)}"
            oninput="window.studentApp.updateCourseSearch(this.value)"
            placeholder="Search courses or instructors..."
            class="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          />
        </div>
      </div>

      <!-- Category Filter Pills -->
      <div class="flex items-center gap-2 overflow-x-auto pb-1">
        ${state.categories.map(cat => {
          const active = state.categoryFilter === cat;
          return `
            <button
              onclick="window.studentApp.setCategoryFilter('${escapeHtml(cat)}')"
              class="px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-indigo-600 text-white shadow-2xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }"
            >
              ${escapeHtml(cat)}
            </button>
          `;
        }).join('')}
      </div>

      <!-- Courses Grid -->
      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        ${filtered.map(course => {
          const colors = accentClasses[course.accent] || accentClasses.indigo;
          const stats = getCourseStats(course);
          return `
            <div class="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex flex-col justify-between gap-5">
              <div>
                <div class="flex items-center justify-between gap-2">
                  <div class="w-10 h-10 rounded-xl ${colors.bg} ${colors.text} flex items-center justify-center">
                    <i data-lucide="${course.icon || 'book-open'}" class="w-5 h-5"></i>
                  </div>
                  <span class="text-[11px] font-semibold px-2.5 py-1 rounded-full ${colors.badge}">
                    ${escapeHtml(course.category)}
                  </span>
                </div>

                <h3 class="text-base font-bold text-slate-900 mt-4 leading-snug">${escapeHtml(course.title)}</h3>
                <p class="text-xs text-slate-500 mt-1">Instructor: ${escapeHtml(course.instructor)}</p>
                <p class="text-xs text-slate-600 mt-3 line-clamp-2 leading-relaxed">${escapeHtml(course.lessonSummary)}</p>
              </div>

              <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                <span class="text-xs font-medium text-slate-500 shrink-0">
                  ${stats.totalLessons > 0 ? `${stats.totalLessons} Video Lessons` : 'Full Curriculum'}
                </span>

                ${
                  course.enrolled
                    ? `<button
                        onclick="window.studentApp.openCourseLearningPage('${course.id}')"
                        class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-semibold transition-colors"
                      >
                        <i data-lucide="play-circle" class="w-3.5 h-3.5"></i>
                        <span>Open Player (${stats.progress}%)</span>
                      </button>`
                    : `<div class="flex items-center gap-2">
                        <button
                          onclick="window.studentApp.openCourseOverviewModal('${course.id}')"
                          class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
                        >
                          <i data-lucide="info" class="w-3.5 h-3.5 text-indigo-600"></i>
                          <span>Overview</span>
                        </button>
                        <button
                          onclick="window.studentApp.enrollInCourse('${course.id}')"
                          class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition-colors"
                        >
                          <i data-lucide="plus" class="w-3.5 h-3.5"></i>
                          <span>Enroll Now</span>
                        </button>
                      </div>`
                }
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

// =============================================================================
// VIEW 3: LEARNING PROGRESS
// =============================================================================
function renderProgressView() {
  const enrolled = state.courses.filter(c => c.enrolled);
  const totalEnrolled = enrolled.length;
  const totalHours = enrolled.reduce((acc, c) => acc + (c.hoursCompleted || 0), 0).toFixed(1);
  const avgCompletion = totalEnrolled
    ? Math.round(enrolled.reduce((acc, c) => acc + getCourseStats(c).progress, 0) / totalEnrolled)
    : 0;
  const maxWeeklyHours = Math.max(...state.weeklyHours.map(d => d.hours), 4);

  return `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Learning Progress</h2>
        <p class="text-sm text-slate-500 mt-0.5">Track your study hours, course completion metrics, and weekly consistency</p>
      </div>

      <!-- 3 Summary Metric Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex items-center gap-4">
          <div class="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <i data-lucide="book-marked" class="w-6 h-6"></i>
          </div>
          <div>
            <p class="text-xs font-medium text-slate-500">Enrolled Courses</p>
            <p class="text-2xl font-bold text-slate-900 mt-0.5">${totalEnrolled}</p>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex items-center gap-4">
          <div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <i data-lucide="clock" class="w-6 h-6"></i>
          </div>
          <div>
            <p class="text-xs font-medium text-slate-500">Hours Completed</p>
            <p class="text-2xl font-bold text-slate-900 mt-0.5">${totalHours} hrs</p>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs flex items-center gap-4">
          <div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <i data-lucide="award" class="w-6 h-6"></i>
          </div>
          <div>
            <p class="text-xs font-medium text-slate-500">Average Completion</p>
            <p class="text-2xl font-bold text-slate-900 mt-0.5">${avgCompletion}%</p>
          </div>
        </div>
      </div>

      <!-- Weekly Study Activity + Course Breakdown -->
      <div class="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <!-- Weekly Study Chart -->
        <div class="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs flex flex-col justify-between">
          <div>
            <h3 class="text-base font-bold text-slate-900">Weekly Study Activity</h3>
            <p class="text-xs text-slate-500 mt-0.5">Study hours logged across curriculum</p>
          </div>

          <div class="grid grid-cols-7 gap-2 items-end h-44 pt-6 pb-2">
            ${state.weeklyHours.map(item => {
              const heightPct = Math.round((item.hours / maxWeeklyHours) * 100);
              return `
                <div class="flex flex-col items-center gap-2 h-full justify-end">
                  <span class="text-[11px] font-semibold text-slate-600">${item.hours}h</span>
                  <div class="w-full max-w-[28px] bg-slate-100 rounded-lg h-28 flex items-end overflow-hidden">
                    <div class="w-full bg-indigo-600 rounded-lg transition-all duration-300" style="height: ${heightPct}%"></div>
                  </div>
                  <span class="text-xs font-medium text-slate-500">${item.day}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Course-by-Course Breakdown -->
        <div class="lg:col-span-3 bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-4">
          <div>
            <h3 class="text-base font-bold text-slate-900">Course Completion Breakdown</h3>
            <p class="text-xs text-slate-500 mt-0.5">Click any course to resume remaining lectures</p>
          </div>

          <div class="space-y-4 pt-1">
            ${enrolled.map(course => {
              const colors = accentClasses[course.accent] || accentClasses.indigo;
              const stats = getCourseStats(course);
              return `
                <div
                  onclick="window.studentApp.openCourseLearningPage('${course.id}')"
                  class="cursor-pointer p-3.5 rounded-xl bg-slate-50/80 hover:bg-indigo-50/50 border border-slate-100 hover:border-indigo-200 transition-colors space-y-2"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-sm font-semibold text-slate-800 truncate">${escapeHtml(course.title)}</span>
                    <span class="text-xs font-bold text-indigo-600 shrink-0">${stats.progress}%</span>
                  </div>
                  <div class="w-full h-2 bg-slate-200/70 rounded-full overflow-hidden">
                    <div class="h-full ${colors.bar} rounded-full" style="width: ${stats.progress}%"></div>
                  </div>
                  <div class="flex items-center justify-between text-[11px] text-slate-500">
                    <span>${stats.completedLessons} of ${stats.totalLessons} lessons completed</span>
                    <span>${course.hoursCompleted || 0} hrs logged</span>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    </div>
  `;
}

// =============================================================================
// VIEW 4: STUDENT PROFILE & SETTINGS
// =============================================================================
function renderProfileView() {
  const initials = getInitials(state.student.name);
  const interests = (state.student.learningInterests || []).join(', ');

  return `
    <div class="max-w-2xl space-y-6">
      <div>
        <h2 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Student Profile &amp; Settings</h2>
        <p class="text-sm text-slate-500 mt-0.5">Manage your personal information, interests, and account security</p>
      </div>

      <!-- Profile Update Form -->
      <form onsubmit="window.studentApp.handleSaveProfile(event)" class="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-5">
        <div class="flex items-center gap-4 pb-5 border-b border-slate-100">
          <div class="w-16 h-16 rounded-2xl bg-indigo-600 text-white text-xl font-bold flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
            ${
              state.student.profilePicture
                ? `<img src="${state.student.profilePicture}" alt="${escapeHtml(state.student.name)}" class="w-full h-full object-cover">`
                : initials
            }
          </div>
          <div>
            <h3 class="text-base font-bold text-slate-900">${escapeHtml(state.student.name)}</h3>
            <p class="text-xs text-slate-500">${escapeHtml(state.student.email)} &bull; ${escapeHtml(state.student.semester)}</p>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
            <input
              id="profile-name-input"
              type="text"
              required
              value="${escapeHtml(state.student.name)}"
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1.5">Email Address</label>
            <input
              id="profile-email-input"
              type="email"
              disabled
              value="${escapeHtml(state.student.email)}"
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500 cursor-not-allowed"
            />
          </div>
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1.5">Learning Interests (comma-separated)</label>
          <input
            id="profile-interests-input"
            type="text"
            value="${escapeHtml(interests)}"
            placeholder="e.g. Web Development, Algorithms, UI/UX"
            class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          />
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1.5">Bio</label>
          <textarea
            id="profile-bio-input"
            rows="3"
            placeholder="Tell us about your learning goals and background..."
            class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
          >${escapeHtml(state.student.bio)}</textarea>
        </div>

        <div class="flex justify-end pt-2">
          <button
            type="submit"
            id="profile-save-btn"
            class="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-2xs transition-colors"
          >
            Save Profile Changes
          </button>
        </div>
      </form>

      <!-- Change Password Form -->
      <form onsubmit="window.studentApp.handleChangePassword(event)" class="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-4">
        <div>
          <h3 class="text-base font-bold text-slate-900">Security &amp; Password</h3>
          <p class="text-xs text-slate-500 mt-0.5">Ensure your account is protected with a strong password (minimum 8 characters)</p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1.5">Current Password</label>
            <input
              id="current-password-input"
              type="password"
              required
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1.5">New Password</label>
            <input
              id="new-password-input"
              type="password"
              required
              minlength="8"
              class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
            />
          </div>
        </div>

        <div class="flex justify-end pt-2">
          <button
            type="submit"
            id="password-change-btn"
            class="px-5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors"
          >
            Update Password
          </button>
        </div>
      </form>
    </div>
  `;
}

// =============================================================================
// VIEW 5: DEDICATED LEARNING PLAYER
// =============================================================================
function renderLearningPlayerView() {
  const course = state.courses.find(c => c.id === state.activeCourseId) || state.courses[0];
  if (!course) {
    return `<div class="p-8 text-center text-slate-500">Course not found.</div>`;
  }

  const lessons = course.lessons || [];
  const lessonIndex = Math.max(0, lessons.findIndex(l => l.id === state.activeLessonId));
  const lesson = lessons[lessonIndex] || {
    id: 'placeholder',
    number: 1,
    title: course.title,
    duration: '15:00',
    summary: course.description,
    completed: false,
    chapters: [],
    pdfs: []
  };

  const prevLesson = lessonIndex > 0 ? lessons[lessonIndex - 1] : null;
  const nextLesson = lessonIndex < lessons.length - 1 ? lessons[lessonIndex + 1] : null;
  const stats = getCourseStats(course);
  const colors = accentClasses[course.accent] || accentClasses.indigo;

  // Group lessons by Module name
  const modulesMap = [];
  lessons.forEach(item => {
    const modName = item.module || 'Course Modules';
    let group = modulesMap.find(m => m.name === modName);
    if (!group) {
      group = { name: modName, lessons: [] };
      modulesMap.push(group);
    }
    group.lessons.push(item);
  });

  // Check if video is YouTube or uploaded video
  const parsedYoutubeId = parseYouTubeId(lesson.videoUrl);
  const isYoutube = lesson.videoType === 'YOUTUBE' || !!parsedYoutubeId;
  const youtubeId = parsedYoutubeId || (lesson.videoType === 'YOUTUBE' ? (lesson.videoUrl || '') : '');
  const youtubeEmbedUrl = isYoutube ? getYouTubeEmbedUrl(youtubeId) : '';
  const videoSrc = lesson.videoUrl || SAMPLE_VIDEOS.blazes;

  return `
    <div class="space-y-5">
      <!-- 1. TOP LEARNING BREADCRUMB & LIVE COURSE PROGRESS BAR -->
      <div class="bg-white rounded-2xl border border-slate-200/90 p-4 sm:px-6 sm:py-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div class="flex items-start sm:items-center gap-3.5 min-w-0">
          <button
            onclick="window.studentApp.switchTab('enrolled')"
            class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold shrink-0 transition-colors"
          >
            <i data-lucide="arrow-left" class="w-4 h-4"></i>
            <span>Back to Courses</span>
          </button>

          <div class="min-w-0">
            <div class="flex items-center gap-2 text-xs text-slate-500">
              <span class="font-semibold ${colors.text}">${escapeHtml(course.category)}</span>
              <span>&bull;</span>
              <span class="truncate">${escapeHtml(lesson.module || 'Curriculum')}</span>
            </div>
            <h2 class="text-base sm:text-lg font-bold text-slate-900 truncate mt-0.5">
              ${escapeHtml(course.title)}
            </h2>
          </div>
        </div>

        <!-- Live Course Progress Pill & Bar -->
        <div class="flex items-center gap-3.5 bg-slate-50 border border-slate-200/80 px-4 py-2.5 rounded-xl shrink-0">
          <div class="w-9 h-9 rounded-xl ${stats.progress === 100 ? 'bg-emerald-100 text-emerald-700' : 'bg-indigo-100 text-indigo-700'} flex items-center justify-center shrink-0">
            <i data-lucide="${stats.progress === 100 ? 'award' : 'trending-up'}" class="w-4 h-4"></i>
          </div>
          <div class="min-w-[140px] sm:min-w-[170px]">
            <div class="flex items-center justify-between text-xs font-semibold mb-1">
              <span class="text-slate-600">${stats.completedLessons}/${stats.totalLessons} Completed</span>
              <span class="${stats.progress === 100 ? 'text-emerald-600' : 'text-indigo-600'} font-bold">${stats.progress}%</span>
            </div>
            <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                class="h-full ${stats.progress === 100 ? 'bg-emerald-500' : 'bg-indigo-600'} rounded-full transition-all duration-300"
                style="width: ${stats.progress}%"
              ></div>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. TWO-COLUMN LEARNING WORKSPACE (Main Video + Lesson Sidebar) -->
      <div class="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">

        <!-- LEFT / MAIN COLUMN (8 cols): Video Player + Controls + Tabs -->
        <div class="xl:col-span-8 space-y-5">

          <!-- VIDEO PLAYER CARD -->
          <div class="bg-slate-950 rounded-2xl overflow-hidden shadow-lg border border-slate-800">
            <div id="video-theater-wrapper" class="relative aspect-video bg-black group select-none">
              ${
                isYoutube
                  ? `<iframe
                      src="${youtubeEmbedUrl}"
                      class="w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowfullscreen
                    ></iframe>`
                  : `
                    <video
                      id="course-video-player"
                      src="${videoSrc}"
                      class="w-full h-full object-contain bg-black cursor-pointer"
                      playsinline
                      preload="metadata"
                    ></video>

                    <!-- Top Floating Lesson Badge -->
                    <div class="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none opacity-95 group-hover:opacity-100 transition-opacity">
                      <span class="px-3 py-1 rounded-full bg-slate-900/80 backdrop-blur-md border border-white/10 text-white text-xs font-medium truncate max-w-[80%]">
                        Lesson ${lesson.number}: ${escapeHtml(lesson.title)}
                      </span>
                      <span id="video-speed-badge" class="px-2.5 py-1 rounded-full bg-indigo-600/90 text-white text-[11px] font-bold">
                        ${state.playbackRate}x
                      </span>
                    </div>

                    <!-- Center Big Play Overlay Button (shown when paused) -->
                    <button
                      id="center-play-btn"
                      onclick="window.studentApp.toggleVideoPlay()"
                      aria-label="Play Video"
                      class="absolute inset-0 m-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-indigo-600/95 hover:bg-indigo-500 text-white flex items-center justify-center shadow-2xl ring-4 ring-white/20 transition-all hover:scale-105"
                    >
                      <i data-lucide="play" class="w-8 h-8 fill-white ml-1"></i>
                    </button>

                    <!-- Custom Bottom Video Controls Bar -->
                    <div class="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent pt-8 pb-3 px-4 space-y-2">
                      <div class="flex items-center gap-3">
                        <input
                          id="video-scrubber"
                          type="range"
                          min="0"
                          max="100"
                          value="0"
                          step="0.1"
                          aria-label="Seek video timeline"
                          class="video-scrubber w-full h-1.5 rounded-full bg-white/25"
                          style="background: linear-gradient(to right, #6366f1 0%, rgba(255,255,255,0.25) 0%);"
                        />
                      </div>

                      <div class="flex items-center justify-between gap-2 text-white">
                        <div class="flex items-center gap-1.5 sm:gap-2.5">
                          <button
                            id="bar-play-btn"
                            onclick="window.studentApp.toggleVideoPlay()"
                            class="p-2 rounded-lg hover:bg-white/15 transition-colors"
                            title="Play / Pause (Space)"
                          >
                            <i id="bar-play-icon" data-lucide="play" class="w-4 h-4 fill-white"></i>
                          </button>

                          <button
                            onclick="window.studentApp.skipVideoSeconds(-10)"
                            class="p-2 rounded-lg hover:bg-white/15 transition-colors text-slate-200 hover:text-white"
                            title="Rewind 10 seconds"
                          >
                            <i data-lucide="rotate-ccw" class="w-4 h-4"></i>
                          </button>

                          <button
                            onclick="window.studentApp.skipVideoSeconds(10)"
                            class="p-2 rounded-lg hover:bg-white/15 transition-colors text-slate-200 hover:text-white"
                            title="Forward 10 seconds"
                          >
                            <i data-lucide="rotate-cw" class="w-4 h-4"></i>
                          </button>

                          <button
                            id="mute-btn"
                            onclick="window.studentApp.toggleVideoMute()"
                            class="p-2 rounded-lg hover:bg-white/15 transition-colors"
                            title="Mute / Unmute"
                          >
                            <i id="mute-icon" data-lucide="volume-2" class="w-4 h-4"></i>
                          </button>

                          <div class="text-xs font-mono text-slate-300 pl-1">
                            <span id="video-current-time">00:00</span>
                            <span class="text-slate-500 mx-1">/</span>
                            <span id="video-duration-time">${escapeHtml(lesson.duration)}</span>
                          </div>
                        </div>

                        <div class="flex items-center gap-1.5 sm:gap-2">
                          <button
                            onclick="window.studentApp.cyclePlaybackSpeed()"
                            class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold transition-colors"
                            title="Change Playback Speed"
                          >
                            <span id="speed-btn-label">${state.playbackRate}x</span>
                          </button>

                          <button
                            onclick="window.studentApp.toggleVideoFullscreen()"
                            class="p-2 rounded-lg hover:bg-white/15 transition-colors"
                            title="Fullscreen"
                          >
                            <i data-lucide="maximize" class="w-4 h-4"></i>
                          </button>
                        </div>
                      </div>
                    </div>
                  `
              }
            </div>
          </div>

          <!-- LESSON HEADER + PREV/NEXT + MARK COMPLETED ACTION BAR -->
          <div class="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-2xs space-y-5">
            <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-xs font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${colors.badge}">
                    Lesson ${lesson.number} of ${stats.totalLessons}
                  </span>
                  <span class="text-xs text-slate-500 flex items-center gap-1">
                    <i data-lucide="clock" class="w-3.5 h-3.5"></i>
                    ${escapeHtml(lesson.duration)}
                  </span>
                  ${
                    lesson.completed
                      ? `<span class="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                          <i data-lucide="check-circle-2" class="w-3.5 h-3.5"></i> Completed
                        </span>`
                      : ''
                  }
                </div>
                <h1 class="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  ${escapeHtml(lesson.title)}
                </h1>
              </div>

              <!-- Mark Lesson as Completed Primary Toggle -->
              <button
                ${lesson.id === 'placeholder' ? 'disabled' : `onclick="window.studentApp.toggleLessonCompleted('${lesson.id}')"` }
                class="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold shadow-2xs transition-all shrink-0 ${
                  lesson.id === 'placeholder'
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    : lesson.completed
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                }"
              >
                <i data-lucide="${lesson.completed ? 'check-circle-2' : 'circle-check'}" class="w-4 h-4"></i>
                <span>${lesson.completed ? 'Completed' : 'Mark Lesson as Completed'}</span>
              </button>
            </div>

            <!-- Previous & Next Lesson Navigation Strip -->
            <div class="pt-4 border-t border-slate-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <button
                ${prevLesson ? `onclick="window.studentApp.selectLessonInPlayer('${prevLesson.id}')"` : 'disabled'}
                class="flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors ${
                  prevLesson
                    ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                    : 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
                }"
              >
                <i data-lucide="chevron-left" class="w-4 h-4 shrink-0"></i>
                <div class="text-left min-w-0">
                  <span class="block text-[10px] uppercase tracking-wider text-slate-400">Previous Lesson</span>
                  <span class="block truncate max-w-[200px]">${prevLesson ? escapeHtml(prevLesson.title) : 'Start of Course'}</span>
                </div>
              </button>

              <button
                ${nextLesson ? `onclick="window.studentApp.selectLessonInPlayer('${nextLesson.id}')"` : 'disabled'}
                class="flex items-center justify-center sm:justify-end gap-2.5 px-4 py-2.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors ${
                  nextLesson
                    ? 'border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100/80 text-indigo-700'
                    : 'border-slate-100 bg-slate-50 text-slate-300 cursor-not-allowed'
                }"
              >
                <div class="text-right min-w-0">
                  <span class="block text-[10px] uppercase tracking-wider ${nextLesson ? 'text-indigo-400' : 'text-slate-400'}">Next Lesson</span>
                  <span class="block truncate max-w-[200px]">${nextLesson ? escapeHtml(nextLesson.title) : 'End of Course'}</span>
                </div>
                <i data-lucide="chevron-right" class="w-4 h-4 shrink-0"></i>
              </button>
            </div>
          </div>

          <!-- TABBED LESSON OVERVIEW, PDF MATERIALS & PERSONAL NOTES -->
          <div class="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
            <!-- Tab Header -->
            <div class="flex items-center gap-1 sm:gap-2 px-4 sm:px-6 border-b border-slate-200 bg-slate-50/60 overflow-x-auto">
              <button
                data-subtab="overview"
                onclick="window.studentApp.setLearningSubTab('overview')"
                class="learning-subtab-btn py-3.5 px-3 border-b-2 text-xs sm:text-sm whitespace-nowrap transition-colors flex items-center gap-2 ${
                  state.learningSubTab === 'overview'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }"
              >
                <i data-lucide="file-text" class="w-4 h-4"></i>
                <span>Overview &amp; Chapters</span>
              </button>

              <button
                data-subtab="materials"
                onclick="window.studentApp.setLearningSubTab('materials')"
                class="learning-subtab-btn py-3.5 px-3 border-b-2 text-xs sm:text-sm whitespace-nowrap transition-colors flex items-center gap-2 ${
                  state.learningSubTab === 'materials'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }"
              >
                <i data-lucide="file-down" class="w-4 h-4"></i>
                <span>PDF Learning Materials</span>
                <span class="px-1.5 py-0.5 text-[11px] rounded-full bg-rose-100 text-rose-700 font-bold">
                  ${(lesson.pdfs || []).length}
                </span>
              </button>

              <button
                data-subtab="notes"
                onclick="window.studentApp.setLearningSubTab('notes')"
                class="learning-subtab-btn py-3.5 px-3 border-b-2 text-xs sm:text-sm whitespace-nowrap transition-colors flex items-center gap-2 ${
                  state.learningSubTab === 'notes'
                    ? 'border-indigo-600 text-indigo-600 font-semibold'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }"
              >
                <i data-lucide="notebook-pen" class="w-4 h-4"></i>
                <span>My Study Notes</span>
              </button>
            </div>

            <!-- Tab Body -->
            <div id="learning-subtab-panel" class="p-5 sm:p-6">
              ${renderLearningSubTabContent(course, lesson)}
            </div>
          </div>
        </div>

        <!-- RIGHT COLUMN (4 cols): COURSE LESSON LIST SIDEBAR -->
        <aside class="xl:col-span-4 bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden xl:sticky xl:top-24">
          <div class="p-5 border-b border-slate-100 bg-slate-50/70 space-y-3">
            <div class="flex items-center justify-between">
              <h3 class="text-base font-bold text-slate-900">Course Content</h3>
              <span class="text-xs font-semibold text-slate-500">
                ${stats.completedLessons}/${stats.totalLessons} lessons
              </span>
            </div>

            <div>
              <div class="flex items-center justify-between text-xs font-semibold mb-1.5">
                <span class="text-slate-500">Course Progress</span>
                <span class="${stats.progress === 100 ? 'text-emerald-600' : 'text-indigo-600'} font-bold">
                  ${stats.progress}% Complete
                </span>
              </div>
              <div class="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                <div
                  class="h-full ${stats.progress === 100 ? 'bg-emerald-500' : 'bg-indigo-600'} rounded-full transition-all duration-300"
                  style="width: ${stats.progress}%"
                ></div>
              </div>
            </div>
          </div>

          <!-- Grouped Module & Lesson List -->
          <div class="max-h-[620px] overflow-y-auto divide-y divide-slate-100">
            ${modulesMap.map((mod, modIdx) => `
              <div class="p-4 space-y-2">
                <div class="flex items-center justify-between px-1">
                  <span class="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Section ${modIdx + 1}
                  </span>
                  <span class="text-[11px] font-medium text-slate-400">
                    ${mod.lessons.filter(l => l.completed).length}/${mod.lessons.length} done
                  </span>
                </div>
                <h4 class="text-xs font-bold text-slate-800 px-1 pb-1">${escapeHtml(mod.name)}</h4>

                <div class="space-y-1.5">
                  ${mod.lessons.map(item => {
                    const isCurrent = item.id === lesson.id;
                    return `
                      <button
                        onclick="window.studentApp.selectLessonInPlayer('${item.id}')"
                        class="w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 ${
                          isCurrent
                            ? 'bg-indigo-50/90 border-indigo-200 shadow-2xs'
                            : 'bg-white border-transparent hover:bg-slate-50 hover:border-slate-200/80'
                        }"
                      >
                        <div class="mt-0.5 shrink-0">
                          ${
                            item.completed
                              ? `<div class="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
                                  <i data-lucide="check" class="w-3.5 h-3.5 stroke-[2.5]"></i>
                                </div>`
                              : isCurrent
                              ? `<div class="w-5 h-5 rounded-full bg-indigo-600 text-white flex items-center justify-center">
                                  <i data-lucide="play" class="w-2.5 h-2.5 fill-white ml-0.5"></i>
                                </div>`
                              : `<div class="w-5 h-5 rounded-full border-2 border-slate-300 text-slate-400 flex items-center justify-center text-[10px] font-bold">
                                  ${item.number}
                                </div>`
                          }
                        </div>

                        <div class="min-w-0 flex-1">
                          <p class="text-xs sm:text-sm font-semibold leading-snug ${
                            isCurrent ? 'text-indigo-900' : item.completed ? 'text-slate-700' : 'text-slate-800'
                          }">
                            ${item.number}. ${escapeHtml(item.title)}
                          </p>
                          <div class="flex items-center flex-wrap gap-2 mt-1.5 text-[11px] text-slate-500">
                            <span class="inline-flex items-center gap-1">
                              <i data-lucide="video" class="w-3 h-3"></i>
                              ${escapeHtml(item.duration)}
                            </span>
                            ${
                              item.pdfs && item.pdfs.length > 0
                                ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-medium">
                                    <i data-lucide="file-text" class="w-3 h-3"></i>
                                    ${item.pdfs.length} PDF
                                  </span>`
                                : ''
                            }
                          </div>
                        </div>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            `).join('')}
          </div>

          <div class="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-xs text-slate-600">
              <i data-lucide="folder-down" class="w-4 h-4 text-rose-600"></i>
              <span class="font-medium">${(lesson.pdfs || []).length} PDF handout${(lesson.pdfs || []).length === 1 ? '' : 's'}</span>
            </div>
            <button
              onclick="window.studentApp.setLearningSubTab('materials')"
              class="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              View PDFs &rarr;
            </button>
          </div>
        </aside>
      </div>
    </div>
  `;
}

function renderLearningSubTabContent(course, lesson) {
  if (state.learningSubTab === 'materials') {
    const pdfs = lesson.pdfs || [];
    if (pdfs.length === 0) {
      return `
        <div class="p-8 text-center text-slate-500">
          <div class="w-12 h-12 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-2">
            <i data-lucide="file-text" class="w-6 h-6"></i>
          </div>
          <p class="text-sm font-semibold text-slate-700">No PDF Handouts Attached</p>
          <p class="text-xs text-slate-400 mt-1">This lesson is entirely covered through the video lecture.</p>
        </div>
      `;
    }

    return `
      <div class="space-y-4">
        <div>
          <h3 class="text-base font-bold text-slate-900">PDF Learning Materials</h3>
          <p class="text-xs text-slate-500 mt-0.5">Lecture slides, reference sheets, and handouts for Lesson ${lesson.number}</p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${pdfs.map(pdf => `
            <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-white hover:border-indigo-200 hover:shadow-sm transition-all flex flex-col justify-between gap-4">
              <div class="flex items-start gap-3.5">
                <div class="w-11 h-11 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <i data-lucide="file-text" class="w-5 h-5"></i>
                </div>
                <div class="min-w-0">
                  <span class="inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-rose-100/80 text-rose-700 mb-1">
                    PDF Document
                  </span>
                  <h4 class="text-sm font-bold text-slate-900 break-all leading-snug">${escapeHtml(pdf.title)}</h4>
                  <p class="text-xs text-slate-500 mt-1">${pdf.pages || 10} Pages &bull; ${escapeHtml(pdf.size || '1.5 MB')}</p>
                </div>
              </div>

              <div class="flex items-center gap-2 pt-2 border-t border-slate-200/70">
                <button
                  onclick="window.studentApp.openPdfReaderModal('${course.id}', '${lesson.id}', '${pdf.id}')"
                  class="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors"
                >
                  <i data-lucide="eye" class="w-3.5 h-3.5 text-indigo-600"></i>
                  <span>Preview PDF</span>
                </button>
                <button
                  onclick="window.studentApp.downloadPdfFile('${course.id}', '${lesson.id}', '${pdf.id}')"
                  class="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors"
                >
                  <i data-lucide="download" class="w-3.5 h-3.5"></i>
                  <span>Download</span>
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  if (state.learningSubTab === 'notes') {
    const noteKey = `${CONFIG.STORAGE_KEYS.NOTES_PREFIX}${lesson.id}`;
    const currentNote = localStorage.getItem(noteKey) || '';

    return `
      <div class="space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 class="text-base font-bold text-slate-900">Personal Study Notes</h3>
            <p class="text-xs text-slate-500 mt-0.5">Notes are saved automatically for "${escapeHtml(lesson.title)}"</p>
          </div>
          <button
            onclick="window.studentApp.insertVideoTimestampIntoNotes()"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold transition-colors self-start"
          >
            <i data-lucide="clock" class="w-3.5 h-3.5"></i>
            <span>Insert Current Timestamp</span>
          </button>
        </div>

        <textarea
          id="lesson-note-textarea"
          rows="5"
          oninput="window.studentApp.saveLessonNote('${lesson.id}', this.value)"
          placeholder="Write key concepts, formulas, or questions while watching the lecture..."
          class="w-full p-4 rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 leading-relaxed"
        >${escapeHtml(currentNote)}</textarea>
      </div>
    `;
  }

  // Default: Overview & Chapters
  const chapters = lesson.chapters || [];
  return `
    <div class="space-y-6">
      <div>
        <h3 class="text-base font-bold text-slate-900">About This Lesson</h3>
        <p class="text-sm text-slate-600 mt-1.5 leading-relaxed">
          ${escapeHtml(lesson.summary || 'In this lesson, you will explore core lecture concepts and applied principles.')}
        </p>
      </div>

      ${
        chapters.length > 0
          ? `<div>
              <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                Interactive Video Chapters (Click to Jump)
              </h4>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                ${chapters.map(ch => `
                  <button
                    onclick="window.studentApp.seekVideoTo(${ch.time})"
                    class="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200/80 bg-slate-50/70 hover:bg-indigo-50 hover:border-indigo-200 text-left transition-colors group"
                  >
                    <div class="w-7 h-7 rounded-lg bg-white border border-slate-200 group-hover:border-indigo-300 text-indigo-600 flex items-center justify-center shrink-0">
                      <i data-lucide="play" class="w-3.5 h-3.5 fill-indigo-600"></i>
                    </div>
                    <span class="text-xs font-semibold text-slate-700 group-hover:text-indigo-800 truncate">
                      ${escapeHtml(ch.label)}
                    </span>
                  </button>
                `).join('')}
              </div>
            </div>`
          : ''
      }

      <div class="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold text-xs shrink-0">
            ${getInitials(course.instructor)}
          </div>
          <div>
            <p class="text-sm font-bold text-slate-900">${escapeHtml(course.instructor)}</p>
            <p class="text-xs text-slate-500">${escapeHtml(course.instructorRole)}</p>
          </div>
        </div>

        ${
          (lesson.pdfs && lesson.pdfs.length > 0)
            ? `<button
                onclick="window.studentApp.openPdfReaderModal('${course.id}', '${lesson.id}', '${lesson.pdfs[0].id}')"
                class="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200/70 text-xs font-semibold transition-colors self-start sm:self-auto"
              >
                <i data-lucide="file-text" class="w-4 h-4"></i>
                <span>Open ${escapeHtml(lesson.pdfs[0].title)}</span>
              </button>`
            : ''
        }
      </div>
    </div>
  `;
}

// =============================================================================
// VIDEO CONTROLS
// =============================================================================
function initVideoPlayerEvents() {
  const video = document.getElementById('course-video-player');
  const scrubber = document.getElementById('video-scrubber');
  const currentTimeEl = document.getElementById('video-current-time');
  const durationTimeEl = document.getElementById('video-duration-time');

  if (!video) return;

  video.playbackRate = state.playbackRate;

  video.addEventListener('loadedmetadata', () => {
    if (durationTimeEl && isFinite(video.duration)) {
      durationTimeEl.textContent = formatSeconds(video.duration);
    }
  });

  video.addEventListener('timeupdate', () => {
    if (!video.duration) return;
    const pct = (video.currentTime / video.duration) * 100;
    if (scrubber) {
      scrubber.value = pct;
      scrubber.style.background = `linear-gradient(to right, #6366f1 ${pct}%, rgba(255,255,255,0.25) ${pct}%)`;
    }
    if (currentTimeEl) {
      currentTimeEl.textContent = formatSeconds(video.currentTime);
    }
  });

  video.addEventListener('play', () => updateVideoPlayIcons(true));
  video.addEventListener('pause', () => updateVideoPlayIcons(false));
  video.addEventListener('ended', () => {
    updateVideoPlayIcons(false);
    showToast('Lesson video finished! Mark as completed or continue to next lesson.');
  });

  video.addEventListener('click', () => toggleVideoPlay());

  if (scrubber) {
    scrubber.addEventListener('input', (e) => {
      if (!video.duration) return;
      const seekTo = (parseFloat(e.target.value) / 100) * video.duration;
      video.currentTime = seekTo;
    });
  }
}

function updateVideoPlayIcons(isPlaying) {
  const centerBtn = document.getElementById('center-play-btn');
  const barBtn = document.getElementById('bar-play-btn');

  if (centerBtn) {
    if (isPlaying) {
      centerBtn.classList.add('opacity-0', 'pointer-events-none', 'scale-90');
    } else {
      centerBtn.classList.remove('opacity-0', 'pointer-events-none', 'scale-90');
    }
  }

  if (barBtn) {
    barBtn.innerHTML = isPlaying
      ? `<i data-lucide="pause" class="w-4 h-4 fill-white"></i>`
      : `<i data-lucide="play" class="w-4 h-4 fill-white"></i>`;
    if (window.lucide) window.lucide.createIcons();
  }
}

export function toggleVideoPlay() {
  const video = document.getElementById('course-video-player');
  if (!video) return;
  if (video.paused) {
    video.play().catch(() => {
      showToast('Click play to resume video');
    });
  } else {
    video.pause();
  }
}

export function skipVideoSeconds(delta) {
  const video = document.getElementById('course-video-player');
  if (!video) return;
  video.currentTime = Math.max(0, Math.min(video.duration || 9999, video.currentTime + delta));
}

export function seekVideoTo(seconds) {
  const video = document.getElementById('course-video-player');
  if (!video) return;
  video.currentTime = seconds;
  video.play().catch(() => {});
  showToast(`Jumped to ${formatSeconds(seconds)}`);
}

export function toggleVideoMute() {
  const video = document.getElementById('course-video-player');
  const muteBtn = document.getElementById('mute-btn');
  if (!video || !muteBtn) return;

  video.muted = !video.muted;
  muteBtn.innerHTML = video.muted
    ? `<i data-lucide="volume-x" class="w-4 h-4 text-rose-400"></i>`
    : `<i data-lucide="volume-2" class="w-4 h-4"></i>`;
  if (window.lucide) window.lucide.createIcons();
}

export function cyclePlaybackSpeed() {
  const speeds = [1, 1.25, 1.5, 2];
  const nextIdx = (speeds.indexOf(state.playbackRate) + 1) % speeds.length;
  state.playbackRate = speeds[nextIdx];

  const video = document.getElementById('course-video-player');
  if (video) video.playbackRate = state.playbackRate;

  const label = document.getElementById('speed-btn-label');
  const badge = document.getElementById('video-speed-badge');
  if (label) label.textContent = `${state.playbackRate}x`;
  if (badge) badge.textContent = `${state.playbackRate}x`;
}

export function toggleVideoFullscreen() {
  const wrapper = document.getElementById('video-theater-wrapper');
  if (!wrapper) return;
  if (!document.fullscreenElement) {
    wrapper.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
}

// =============================================================================
// ACTIONS: ENROLLMENT, LESSON PROGRESS, NOTES, PDF MODAL
// =============================================================================
export async function enrollInCourse(courseId) {
  const course = state.courses.find(c => c.id === courseId);
  if (!course) return;

  try {
    // If it's a real backend UUID, call the real enroll API
    if (!courseId.startsWith('mock-')) {
      await api.enrollments.enroll(courseId);
    }
    course.enrolled = true;
    updateHeaderStudentInfo();
    showToast(`Enrolled in "${course.title}"! Launching classroom...`);
    await openCourseLearningPage(course.id);
  } catch (err) {
    if (err.status === 409) {
      course.enrolled = true;
      updateHeaderStudentInfo();
      await openCourseLearningPage(course.id);
    } else {
      showToast(err.message || 'Could not enroll in course', 'error');
    }
  }
}

export async function openCourseLearningPage(courseId, lessonId = null) {
  let course = state.courses.find(c => c.id === courseId);
  if (!course) return;

  // Mark navigation as user-driven so the tail end of initial page loading
  // cannot overwrite the learning view with the default dashboard tab.
  state.navInteracted = true;

  // Load curriculum + protected media + progress for the whole course in one
  // request instead of making a lesson detail and progress request per lesson.
  if (!courseId.startsWith('mock-') && (!course.lessons || course.lessons.length === 0)) {
    try {
      const contentRes = await api.learning.getCourseContent(courseId);
      const courseData = contentRes?.data?.course;
      if (courseData?.modules) {
        const mappedLessons = [];
        let lessonNumber = 0;

        for (const mod of courseData.modules) {
          for (const les of mod.lessons || []) {
            lessonNumber += 1;
            const video = les.video || null;
            const rawVideoUrl = video?.url || '';
            const resolvedVideoUrl = rawVideoUrl
              ? resolveMediaUrl(rawVideoUrl)
              : SAMPLE_VIDEOS.blazes;

            mappedLessons.push({
              id: les.id,
              module: mod.title,
              number: lessonNumber,
              title: les.title,
              duration: les.duration ? `${les.duration} mins` : '15:00',
              completed: les.progress?.isCompleted ?? false,
              videoType: video?.type || (parseYouTubeId(rawVideoUrl) ? 'YOUTUBE' : 'UPLOAD'),
              videoUrl: resolvedVideoUrl,
              summary: les.description || course.description,
              chapters: [
                { time: 0, label: '00:00 — Introduction & Core Objectives' },
                { time: 30, label: '00:30 — In-Depth Analysis' }
              ],
              pdfs: (les.materials || []).map(mat => ({
                id: mat.id,
                title: mat.title || `${les.title} Lecture Notes.pdf`,
                size: mat.fileSize ? formatBytes(mat.fileSize) : '1.5 MB',
                pages: 12,
                fileUrl: mat.fileUrl ? resolveMediaUrl(mat.fileUrl) : null,
                highlights: [
                  'Essential architectural patterns and key formulas.',
                  'Recommended practice questions and exam highlights.'
                ]
              }))
            });
          }
        }

        course.lessons = mappedLessons;
        if (contentRes?.data?.progress) {
          course.progressSummary = contentRes.data.progress;
        }
      }
    } catch (err) {
      console.warn('Could not load course curriculum from API:', err);
    }
  }

  const stats = getCourseStats(course);
  const targetLesson = lessonId
    ? course.lessons.find(l => l.id === lessonId)
    : stats.nextLessonObj || (course.lessons ? course.lessons[0] : null);

  state.activeCourseId = course.id;
  state.activeLessonId = targetLesson ? targetLesson.id : null;
  state.learningSubTab = 'overview';

  switchTab('learning');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export function selectLessonInPlayer(lessonId) {
  const course = state.courses.find(c => c.id === state.activeCourseId);
  if (!course || !Array.isArray(course.lessons)) return;
  const exists = course.lessons.some(l => l.id === lessonId);
  if (!exists) return;

  state.activeLessonId = lessonId;
  renderCurrentView();
}

export function setLearningSubTab(subTab) {
  state.learningSubTab = subTab;
  const panel = document.getElementById('learning-subtab-panel');
  if (!panel) {
    renderCurrentView();
    return;
  }

  document.querySelectorAll('.learning-subtab-btn').forEach(btn => {
    const isTarget = btn.getAttribute('data-subtab') === subTab;
    if (isTarget) {
      btn.classList.add('border-indigo-600', 'text-indigo-600', 'font-semibold');
      btn.classList.remove('border-transparent', 'text-slate-500', 'hover:text-slate-800');
    } else {
      btn.classList.remove('border-indigo-600', 'text-indigo-600', 'font-semibold');
      btn.classList.add('border-transparent', 'text-slate-500', 'hover:text-slate-800');
    }
  });

  const course = state.courses.find(c => c.id === state.activeCourseId);
  const lesson = course.lessons.find(l => l.id === state.activeLessonId) || course.lessons[0];
  panel.innerHTML = renderLearningSubTabContent(course, lesson);
  if (window.lucide) window.lucide.createIcons();
}

export async function toggleLessonCompleted(lessonId) {
  const course = state.courses.find(c => c.id === state.activeCourseId);
  if (!course) return;
  const lesson = course.lessons.find(l => l.id === lessonId);
  if (!lesson) return;

  const newStatus = !lesson.completed;

  // Real API call if real UUID
  if (!lessonId.startsWith('mock-')) {
    try {
      await api.learning.updateLessonProgress(lessonId, newStatus);
    } catch (err) {
      showToast(err.message || 'Could not update lesson progress', 'error');
      return;
    }
  }

  lesson.completed = newStatus;
  const stats = getCourseStats(course);

  if (newStatus) {
    showToast(`Lesson ${lesson.number} completed! Course progress: ${stats.progress}%`);
  } else {
    showToast(`Lesson ${lesson.number} marked as incomplete`);
  }

  renderCurrentView();
}

export function saveLessonNote(lessonId, value) {
  const key = `${CONFIG.STORAGE_KEYS.NOTES_PREFIX}${lessonId}`;
  localStorage.setItem(key, value);
}

export function insertVideoTimestampIntoNotes() {
  const video = document.getElementById('course-video-player');
  const textarea = document.getElementById('lesson-note-textarea');
  if (!textarea) return;
  const stamp = `[${formatSeconds(video ? video.currentTime : 0)}] `;
  textarea.value = textarea.value ? `${textarea.value}\n${stamp}` : stamp;
  textarea.focus();
  saveLessonNote(state.activeLessonId, textarea.value);
}

// =============================================================================
// PDF VIEWER MODAL & DOWNLOADS
// =============================================================================
export function openPdfReaderModal(courseId, lessonId, pdfId) {
  const course = state.courses.find(c => c.id === courseId);
  if (!course) return;
  const lesson = course.lessons.find(l => l.id === lessonId);
  if (!lesson) return;
  const pdf = (lesson.pdfs || []).find(p => p.id === pdfId);
  if (!pdf) return;

  state.activePdfModal = { course, lesson, pdf };

  document.getElementById('pdf-modal-title').textContent = pdf.title;
  document.getElementById('pdf-modal-meta').textContent = `${course.title} • ${pdf.pages || 10} Pages • ${pdf.size || '1.5 MB'}`;

  const highlights = pdf.highlights || [
    'Comprehensive lecture overview and essential study notes.',
    'Worked lab exercises and best-practice blueprints.'
  ];

  document.getElementById('pdf-modal-body').innerHTML = `
    <div class="border-b-2 border-indigo-600 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div>
        <span class="text-xs font-bold uppercase tracking-wider text-indigo-600">${escapeHtml(course.category)} &bull; Official Lecture Handout</span>
        <h2 class="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">${escapeHtml(lesson.title)}</h2>
        <p class="text-xs text-slate-500 mt-1">Instructor: ${escapeHtml(course.instructor)} (${escapeHtml(course.instructorRole)})</p>
      </div>
      <span class="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 text-xs font-mono font-semibold self-start">
        Page 1 of ${pdf.pages || 10}
      </span>
    </div>

    <div class="space-y-3">
      <h3 class="text-sm font-bold uppercase tracking-wider text-slate-500">Executive Lesson Summary</h3>
      <p class="text-sm text-slate-700 leading-relaxed">${escapeHtml(lesson.summary)}</p>
    </div>

    <div class="space-y-3">
      <h3 class="text-sm font-bold uppercase tracking-wider text-slate-500">Key Concepts &amp; Study Highlights</h3>
      <ul class="space-y-2.5">
        ${highlights.map((item, idx) => `
          <li class="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-sm text-slate-800">
            <span class="w-6 h-6 rounded-full bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
              ${idx + 1}
            </span>
            <span>${escapeHtml(item)}</span>
          </li>
        `).join('')}
      </ul>
    </div>

    <div class="p-4 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-900 space-y-1">
      <p class="font-bold">Exam &amp; Assessment Preparation Tip</p>
      <p>Review the timestamps in this lecture alongside this handout before completing the module assignment.</p>
    </div>
  `;

  const modal = document.getElementById('pdf-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
}

export function closePdfModal() {
  const modal = document.getElementById('pdf-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  state.activePdfModal = null;
}

export function downloadCurrentPdf() {
  if (!state.activePdfModal) return;
  const { course, lesson, pdf } = state.activePdfModal;
  if (pdf.fileUrl) {
    const link = document.createElement('a');
    link.href = pdf.fileUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    link.download = pdf.title?.endsWith('.pdf') ? pdf.title : `${pdf.title || 'material'}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Downloading "${pdf.title}"`);
    return;
  }
  triggerPdfDownload(
    pdf.title,
    `${course.title} - ${lesson.title}`,
    `Instructor: ${course.instructor}`,
    pdf.highlights || [lesson.summary]
  );
  showToast(`Downloaded "${pdf.title}"`);
}

export function downloadPdfFile(courseId, lessonId, pdfId) {
  const course = state.courses.find(c => c.id === courseId);
  const lesson = course?.lessons.find(l => l.id === lessonId);
  const pdf = (lesson?.pdfs || []).find(p => p.id === pdfId);
  if (!course || !lesson || !pdf) return;

  if (pdf.fileUrl) {
    const link = document.createElement('a');
    link.href = pdf.fileUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    link.download = pdf.title?.endsWith('.pdf') ? pdf.title : `${pdf.title || 'material'}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast(`Downloading "${pdf.title}"`);
    return;
  }

  triggerPdfDownload(
    pdf.title,
    `${course.title} - ${lesson.title}`,
    `Instructor: ${course.instructor}`,
    pdf.highlights || [lesson.summary]
  );
  showToast(`Downloaded "${pdf.title}"`);
}

// =============================================================================
// COURSE OVERVIEW MODAL (For Unenrolled Preview)
// =============================================================================
export function openCourseOverviewModal(courseId) {
  const course = state.courses.find(c => c.id === courseId);
  if (!course) return;

  state.overviewCourseId = course.id;
  const stats = getCourseStats(course);
  const colors = accentClasses[course.accent] || accentClasses.indigo;

  const outcomes = course.outcomes || [
    'Build practical, portfolio-ready fluency through guided lectures and materials.',
    'Master core architectural patterns and industry best practices.'
  ];

  const card = document.getElementById('course-overview-modal-card');
  card.innerHTML = `
    <!-- Top Course Banner Header -->
    <div class="px-5 sm:px-7 py-5 bg-slate-900 text-white flex items-start justify-between gap-4 shrink-0">
      <div class="flex items-start gap-4 min-w-0">
        <div class="w-12 h-12 rounded-2xl ${colors.bg} ${colors.text} flex items-center justify-center shrink-0 mt-0.5">
          <i data-lucide="${course.icon || 'book-open'}" class="w-6 h-6"></i>
        </div>
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2 mb-1.5">
            <span class="text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full ${colors.badge}">
              ${escapeHtml(course.category)}
            </span>
            <span class="inline-flex items-center gap-1 text-xs font-semibold text-amber-300">
              <i data-lucide="star" class="w-3.5 h-3.5 fill-amber-400 text-amber-400"></i>
              ${course.rating || '4.9'} (${course.studentsCount || '1,000+'} students)
            </span>
          </div>
          <h2 class="text-lg sm:text-2xl font-bold tracking-tight leading-snug">
            ${escapeHtml(course.title)}
          </h2>
          <p class="text-xs sm:text-sm text-slate-300 mt-1">
            Instructed by <span class="font-semibold text-white">${escapeHtml(course.instructor)}</span> &bull; ${escapeHtml(course.instructorRole)}
          </p>
        </div>
      </div>

      <button
        onclick="window.studentApp.closeCourseOverviewModal()"
        aria-label="Close Course Overview"
        class="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors shrink-0"
      >
        <i data-lucide="x" class="w-5 h-5"></i>
      </button>
    </div>

    <!-- Scrollable Course Overview Body -->
    <div class="flex-1 overflow-y-auto p-5 sm:p-7 space-y-6">
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">Duration</span>
          <div class="flex items-center gap-1.5 mt-1 text-sm font-bold text-slate-900">
            <i data-lucide="clock" class="w-4 h-4 text-indigo-600"></i>
            <span>${escapeHtml(course.duration)}</span>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">Curriculum</span>
          <div class="flex items-center gap-1.5 mt-1 text-sm font-bold text-slate-900">
            <i data-lucide="video" class="w-4 h-4 text-indigo-600"></i>
            <span>${stats.totalLessons > 0 ? `${stats.totalLessons} Lessons` : 'Full Modules'}</span>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">Skill Level</span>
          <div class="flex items-center gap-1.5 mt-1 text-sm font-bold text-slate-900">
            <i data-lucide="bar-chart-2" class="w-4 h-4 text-emerald-600"></i>
            <span>${escapeHtml(course.level || 'Intermediate')}</span>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80">
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400 block">Materials</span>
          <div class="flex items-center gap-1.5 mt-1 text-sm font-bold text-slate-900">
            <i data-lucide="file-text" class="w-4 h-4 text-rose-600"></i>
            <span>PDF Handouts</span>
          </div>
        </div>
      </div>

      <div class="space-y-2">
        <h3 class="text-base font-bold text-slate-900">About This Course</h3>
        <p class="text-sm text-slate-600 leading-relaxed">
          ${escapeHtml(course.fullDescription || course.lessonSummary)}
        </p>
      </div>

      <div class="p-5 rounded-2xl bg-indigo-50/60 border border-indigo-100 space-y-3">
        <h3 class="text-sm font-bold uppercase tracking-wider text-indigo-900 flex items-center gap-2">
          <i data-lucide="sparkles" class="w-4 h-4 text-indigo-600"></i>
          <span>What You Will Learn</span>
        </h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          ${outcomes.map(item => `
            <div class="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700">
              <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"></i>
              <span class="leading-snug">${escapeHtml(item)}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>

    <div class="px-5 sm:px-7 py-4 bg-white border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 shrink-0">
      <div class="text-xs text-slate-500 text-center sm:text-left">
        Full lifetime access to all video lectures &amp; downloadable materials.
      </div>

      <div class="flex items-center gap-2.5 w-full sm:w-auto">
        <button
          onclick="window.studentApp.closeCourseOverviewModal()"
          class="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl border border-slate-200 text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
        >
          Close
        </button>
        <button
          onclick="window.studentApp.enrollFromOverviewModal('${course.id}')"
          class="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors"
        >
          <i data-lucide="plus-circle" class="w-4 h-4"></i>
          <span>Enroll Now</span>
        </button>
      </div>
    </div>
  `;

  const modal = document.getElementById('course-overview-modal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  if (window.lucide) window.lucide.createIcons();
}

export function closeCourseOverviewModal() {
  const modal = document.getElementById('course-overview-modal');
  if (!modal) return;
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  state.overviewCourseId = null;
}

export function enrollFromOverviewModal(courseId) {
  closeCourseOverviewModal();
  enrollInCourse(courseId);
}

// =============================================================================
// SEARCH, FILTER & PROFILE UPDATE HANDLERS
// =============================================================================
export function updateCourseSearch(val) {
  state.searchQuery = val;
  renderCurrentView();
  const input = document.querySelector('input[placeholder*="Search courses"]');
  if (input) {
    input.focus();
    input.setSelectionRange(val.length, val.length);
  }
}

export function setCategoryFilter(category) {
  state.categoryFilter = category;
  renderCurrentView();
}

export async function handleSaveProfile(e) {
  e.preventDefault();
  const nameInput = document.getElementById('profile-name-input');
  const bioInput = document.getElementById('profile-bio-input');
  const interestsInput = document.getElementById('profile-interests-input');
  const saveBtn = document.getElementById('profile-save-btn');

  const name = nameInput.value.trim();
  const bio = bioInput.value.trim();
  const interests = interestsInput.value.split(',').map(s => s.trim()).filter(Boolean);

  if (!name) {
    showToast('Name cannot be empty', 'error');
    return;
  }

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
  }

  try {
    const res = await api.profile.updateProfile({
      name,
      bio,
      learningInterests: interests
    });

    state.student.name = name;
    state.student.bio = bio;
    state.student.learningInterests = interests;

    // Update stored user
    const user = auth.getUser();
    if (user) {
      user.name = name;
      auth.setUser(user);
    }

    updateHeaderStudentInfo();
    showToast('Profile updated successfully!');
  } catch (err) {
    showToast(err.message || 'Could not update profile', 'error');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Profile Changes';
    }
  }
}

export async function handleChangePassword(e) {
  e.preventDefault();
  const currentPasswordInput = document.getElementById('current-password-input');
  const newPasswordInput = document.getElementById('new-password-input');
  const btn = document.getElementById('password-change-btn');

  const currentPassword = currentPasswordInput.value;
  const newPassword = newPasswordInput.value;

  if (!currentPassword || !newPassword) {
    showToast('Please enter both current and new password', 'error');
    return;
  }

  if (newPassword.length < 8) {
    showToast('New password must be at least 8 characters long', 'error');
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Updating...';
  }

  try {
    await api.auth.changePassword({ currentPassword, newPassword });
    currentPasswordInput.value = '';
    newPasswordInput.value = '';
    showToast('Password changed successfully!');
  } catch (err) {
    showToast(err.message || 'Incorrect current password', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Update Password';
    }
  }
}

// Expose studentApp to window for inline HTML onclick callbacks
window.studentApp = {
  switchTab,
  openCourseLearningPage,
  selectLessonInPlayer,
  setLearningSubTab,
  toggleLessonCompleted,
  saveLessonNote,
  insertVideoTimestampIntoNotes,
  openPdfReaderModal,
  closePdfModal,
  downloadCurrentPdf,
  downloadPdfFile,
  openCourseOverviewModal,
  closeCourseOverviewModal,
  enrollFromOverviewModal,
  enrollInCourse,
  updateCourseSearch,
  setCategoryFilter,
  handleSaveProfile,
  handleChangePassword,
  toggleVideoPlay,
  skipVideoSeconds,
  seekVideoTo,
  toggleVideoMute,
  cyclePlaybackSpeed,
  toggleVideoFullscreen
};
