export default {
    build: {
        emptyOutDir: false,
        // human.js is ~1.6MB; the warning is expected
        chunkSizeWarningLimit: 2500,
        minify: false,
        rollupOptions: {
            input: "src/content-compat.js",
            output: {
                format: "iife",
                name: "contentCompat",
                dir: "dist",
                entryFileNames: "content-compat.js",
            },
        },
    },
};
