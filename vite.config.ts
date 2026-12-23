import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./": the built site works from any sub-path (https://<user>.github.io/<repo>/). The data are the static files of
// public/data, copied into dist/ by the build.
export default defineConfig({
  plugins: [react()],
  base: "./",
  // module worker: the semantics worker imports Pyodide from the CDN at run time
  worker: { format: "es" },
  build: { rollupOptions: { output: { manualChunks: { cytoscape: ["cytoscape"], react: ["react", "react-dom"] } } } },
});
