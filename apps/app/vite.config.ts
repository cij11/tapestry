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
      includeAssets: ["icon.svg"],
      manifest: {
        name: "tapestry",
        short_name: "tapestry",
        description: "Author small roguelike/IF games on your phone.",
        theme_color: "#12100e",
        background_color: "#12100e",
        display: "standalone",
        orientation: "portrait",
        icons: [
          { src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any maskable" },
        ],
      },
    }),
  ],
});
