import path from "node:path";
import { fileURLToPath } from "node:url";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

// Absolute path to Backend/uploads, independent of the current working directory.
export const UPLOAD_ROOT = path.resolve(currentDir, "..", "..", "uploads");
