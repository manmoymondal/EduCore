
import express from "express";

import {
    getAllPublishedCourses,
    createCourse,
    getPublishedCourseById,
    updateCourse,
    deleteCourse,
    getMyCourses,
    getMyCourseDetails,
    getCourseCurriculum,
    getCourseStudents,
    getAllCoursesForAdmin,
    publishCourse
} from "../controllers/course.controller.js";

import {
    createCourseRevision,
    getCourseRevisions,
    getCourseRevisionById,
    updateCourseRevisionContent,
    submitCourseRevision,
    getRevisionsForAdmin,
    reviewCourseRevision
} from "../controllers/courseRevision.controller.js";

import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { cacheResponse } from "../middlewares/cacheResponse.js";

const router = express.Router();

// ==========================================
// PUBLIC COURSE ROUTES
// ==========================================

router.get("/courses", cacheResponse(60_000), getAllPublishedCourses);
router.get(
    "/courses/:courseId/modules",
    cacheResponse(60_000),
    getCourseCurriculum
);
router.get(
    "/courses/:courseId",
    cacheResponse(60_000),
    getPublishedCourseById
);

// ==========================================
// INSTRUCTOR COURSE ROUTES
// ==========================================

router.get(
    "/instructor/courses",
    authenticate,
    authorize("INSTRUCTOR"),
    cacheResponse(30_000),
    getMyCourses
);

router.get(
    "/instructor/courses/:courseId",
    authenticate,
    authorize("INSTRUCTOR"),
    cacheResponse(30_000),
    getMyCourseDetails
);

// ==========================================
// ADMIN COURSE ROUTES
// ==========================================

router.get(
    "/admin/courses",
    authenticate,
    authorize("ADMIN"),
    cacheResponse(30_000),
    getAllCoursesForAdmin
);

router.patch(
    "/admin/courses/:courseId/publish",
    authenticate,
    authorize("ADMIN"),
    publishCourse
);

// ==========================================
// COURSE CREATION AND MANAGEMENT
// ==========================================

router.post(
    "/courses",
    authenticate,
    authorize("INSTRUCTOR"),
    createCourse
);

router.patch(
    "/courses/:courseId",
    authenticate,
    authorize("INSTRUCTOR"),
    updateCourse
);

router.delete(
    "/courses/:courseId",
    authenticate,
    authorize("INSTRUCTOR", "ADMIN"),
    deleteCourse
);

router.get(
    "/courses/:courseId/students",
    authenticate,
    authorize("INSTRUCTOR", "ADMIN"),
    cacheResponse(30_000),
    getCourseStudents
);

// ==========================================
// COURSE REVISION ROUTES
// ==========================================

// Instructor: create revision
router.post(
    "/courses/:courseId/revisions",
    authenticate,
    authorize("INSTRUCTOR"),
    createCourseRevision
);

// Instructor or Admin: list revisions
router.get(
    "/courses/:courseId/revisions",
    authenticate,
    authorize("INSTRUCTOR", "ADMIN"),
    cacheResponse(30_000),
    getCourseRevisions
);

// Instructor or Admin: revision details
router.get(
    "/courses/:courseId/revisions/:revisionId",
    authenticate,
    authorize("INSTRUCTOR", "ADMIN"),
    cacheResponse(30_000),
    getCourseRevisionById
);

// Instructor: update draft content
router.put(
    "/courses/:courseId/revisions/:revisionId/content",
    authenticate,
    authorize("INSTRUCTOR"),
    updateCourseRevisionContent
);

// Instructor: submit revision
router.post(
    "/courses/:courseId/revisions/:revisionId/submit",
    authenticate,
    authorize("INSTRUCTOR"),
    submitCourseRevision
);

// Admin: list revisions for review
router.get(
    "/admin/revisions",
    authenticate,
    authorize("ADMIN"),
    cacheResponse(20_000),
    getRevisionsForAdmin
);

// Admin: approve or reject revision
router.patch(
    "/admin/revisions/:revisionId/review",
    authenticate,
    authorize("ADMIN"),
    reviewCourseRevision
);

export default router;
