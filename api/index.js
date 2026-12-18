// Vercel Function entry point: mounts the existing Express app as a serverless function.
// The frontend is served from client/dist; /api/* is rewritten here by vercel.json.
import app from "../server/src/index.js";

export default app;
