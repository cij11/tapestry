import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// base is the GitHub Pages project subpath; overridable for local/other hosts.
const base = process.env.TAPESTRY_BASE ?? "/tapestry/";

export default defineConfig({
  base,
  server: { host: true },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icon.svg", "icon-180.png", "icon-192.png", "icon-512.png"],
      manifest: {
        name: "tapestry",
        short_name: "tapestry",
        description: "Author small roguelike/IF games on your phone.",
        theme_color: "#12100e",
        background_color: "#12100e",
        display: "standalone",
        orientation: "portrait",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
});
