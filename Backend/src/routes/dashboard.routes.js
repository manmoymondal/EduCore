import express from "express";
import {
    getStudentDashboard,
    getInstructorDashboard,
    getInstructorStudents,
    getAdminDashboard
} from "../controllers/dashboard.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { cacheResponse } from "../middlewares/cacheResponse.js";

const router = express.Router();

router.get(
    "/student/dashboard",
    authenticate,
    authorize("STUDENT"),
    cacheResponse(20_000),
    getStudentDashboard
);

router.get(
    "/instructor/dashboard",
    authenticate,
    authorize("INSTRUCTOR"),
    cacheResponse(20_000),
    getInstructorDashboard
);

router.get(
    "/instructor/students",
    authenticate,
    authorize("INSTRUCTOR"),
    cacheResponse(20_000),
    getInstructorStudents
);

router.get(
    "/admin/dashboard",
    authenticate,
    authorize("ADMIN"),
    cacheResponse(20_000),
    getAdminDashboard
);

export default router;
