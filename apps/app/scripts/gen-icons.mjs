// Rasterize public/icon.svg to the PNG sizes Android/iOS want for install +
// home screen. Uses the Chromium that Playwright already installed.
import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const svg = readFileSync(new URL("../public/icon.svg", import.meta.url), "utf8");
const browser = await chromium.launch();
for (const size of [180, 192, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<!doctype html><meta charset="utf8"><style>html,body{margin:0;padding:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  const out = new URL(`../public/icon-${size}.png`, import.meta.url).pathname;
  await page.screenshot({ path: out });
  await page.close();
  console.log("wrote", out);
}
await browser.close();
