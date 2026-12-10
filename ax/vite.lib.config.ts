import { defineConfig } from "vite";

const modules = ["core", "frame", "type", "meters", "table", "plots", "controls", "log", "dense", "space", "motion", "layout", "tip", "dev", "hub", "card", "issues", "links", "split", "scale", "fonts"];

// the library build: one ES module per toolkit module plus the index, with the font packages left to the
// consumer's bundler
export default defineConfig({
  build: {
    outDir: "lib",
    emptyOutDir: true,
    copyPublicDir: false,
    minify: false,
    cssCodeSplit: false,
    lib: {
      entry: { index: "src/ax/index.ts", ...Object.fromEntries(modules.map((m) => [m, `src/ax/${m}.ts`])) },
      formats: ["es"],
      cssFileName: "ax",
    },
    rollupOptions: { external: [/^@fontsource\//] },
  },
});
