import express from "express";
import {
    getLessonDetails,
    getLessonProgress,
    updateLessonProgress,
    getCourseProgress,
    getCourseLearningContent
} from "../controllers/learning.controller.js";

import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { cacheResponse } from "../middlewares/cacheResponse.js";

const router = express.Router();

router.get(
    "/lessons/:lessonId",
    authenticate,
    cacheResponse(30_000),
    getLessonDetails
);

router.get(
    "/lessons/:lessonId/progress",
    authenticate,
    authorize("STUDENT"),
    cacheResponse(30_000),
    getLessonProgress
);

router.patch(
    "/lessons/:lessonId/progress",
    authenticate,
    authorize("STUDENT"),
    updateLessonProgress
);

router.get(
    "/courses/:courseId/progress",
    authenticate,
    authorize("STUDENT"),
    cacheResponse(30_000),
    getCourseProgress
);

router.get(
    "/courses/:courseId/learning",
    authenticate,
    cacheResponse(30_000),
    getCourseLearningContent
);

export default router;
