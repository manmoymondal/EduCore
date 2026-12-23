import express from "express";
import cors from "cors";
import fs from "fs";
import path from "path";
import yaml from "yaml";
import swaggerUi from "swagger-ui-express";
import { fileURLToPath } from "url";

import authRoutes from "./routes/auth.routes.js";
import categoryRoutes from "./routes/category.routes.js";
import courseRoutes from "./routes/course.routes.js";
import enrollmentRoutes from "./routes/enrollment.routes.js";
import learningRoutes from "./routes/learning.routes.js";
import userRoutes from "./routes/user.routes.js";
import profileRoutes from "./routes/profile.routes.js";
import uploadRoutes from "./routes/upload.routes.js";
import dashboardRoutes from "./routes/dashboard.routes.js";
import { UPLOAD_ROOT } from "./config/uploads.js";
import { responseCache } from "./utils/cache.js";
import { clearAuthUserCache } from "./middlewares/authenticate.js";

const app = express();

// Resolve project directory
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const frontendRoot = path.resolve(projectRoot, "..", "Frontend");

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Clear response and authenticated-user caches before a successful mutating
// request finishes, so subsequent reads see fresh data immediately.
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
app.use((req, res, next) => {
    if (!MUTATING_METHODS.has(req.method)) {
        return next();
    }

    let invalidated = false;
    const invalidate = () => {
        if (invalidated) return;
        invalidated = true;
        responseCache.clear();
        clearAuthUserCache();
    };

    const originalJson = res.json.bind(res);
    res.json = (body) => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
            invalidate();
        }
        return originalJson(body);
    };

    res.on("finish", () => {
        if (res.statusCode >= 200 && res.statusCode < 400) {
            invalidate();
        }
    });

    return next();
});

// Serve uploaded files
app.use(
    "/uploads",
    express.static(UPLOAD_ROOT)
);

// API routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/categories", categoryRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1", profileRoutes);
app.use("/api/v1", courseRoutes);
app.use("/api/v1", enrollmentRoutes);
app.use("/api/v1", learningRoutes);
app.use("/api/v1", uploadRoutes);
app.use("/api/v1", dashboardRoutes);

// Load OpenAPI documentation
const openApiPath = path.join(
    projectRoot,
    "docs",
    "openapi.yaml"
);

if (!fs.existsSync(openApiPath)) {
    throw new Error("OpenAPI file not found: " + openApiPath);
}

const openApiDocument = yaml.parse(
    fs.readFileSync(openApiPath, "utf8")
);

// Swagger UI
app.use(
    "/api-docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiDocument)
);

// Health check
app.get("/api/v1/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "EduCore API is running"
    });
});

// Serve the static frontend from the same origin as the API.
// This allows local use via http://localhost:5000 and a single ngrok tunnel.
app.use(express.static(frontendRoot));

export default app;
