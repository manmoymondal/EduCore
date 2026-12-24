import express from "express";
import {
    getMyProfile,
    updateMyProfile
} from "../controllers/profile.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { cacheResponse } from "../middlewares/cacheResponse.js";

const router = express.Router();

router.get("/profile/me", authenticate, cacheResponse(30_000), getMyProfile);
router.patch("/profile/me", authenticate, updateMyProfile);

export default router;
