import { expect, test } from "@playwright/test";

test("play → restart → tabs stay usable; room editing works", async ({ page }, testInfo) => {
  const shot = (name: string) => `e2e/shots/${testInfo.project.name}/${name}.png`;
  await page.goto("/");
  await expect(page.locator("canvas.map")).toBeVisible();
  await page.screenshot({ path: shot("01-play") });

  // Restart from Project, then immediately navigate — the toast must NOT block tabs.
  await page.click('[data-tab="project"]');
  await page.click("#p-restart");
  await page.screenshot({ path: shot("02-after-restart") });
  await page.click('[data-tab="rooms"]', { timeout: 4000 });
  await expect(page.locator('.panel[data-panel="rooms"]')).toBeVisible();
  await page.screenshot({ path: shot("03-rooms-editor") });

  // Add a room, paint a wall, stamp an NPC.
  await page.click("text=＋ Room");
  await page.click("text=▓ Wall");
  const canvas = page.locator("canvas.edit-canvas");
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (box) {
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.click("text=K NPC");
    await page.mouse.click(box.x + box.width * 0.35, box.y + box.height * 0.35);
  }
  await page.click("text=⊙ Select");
  await page.screenshot({ path: shot("04-room-edited") });

  // New Note: creates a self-contained room and jumps straight into Play.
  await page.click("text=✨ Note");
  await expect(page.locator("canvas.map")).toBeVisible();
  await page.screenshot({ path: shot("04a-new-note") });

  // Script editor: open a dialogue script, confirm the Yarn editor + preview.
  await page.click('[data-tab="scripts"]');
  await page.click("text=? Yarn");
  await expect(page.locator(".preview-box")).toBeVisible();
  await page.click("text=? Yarn");
  await page.click('button.list-item:has-text("Mara")');
  await expect(page.locator(".blocklist").first()).toBeVisible(); // Blocks mode is default
  await page.screenshot({ path: shot("04b-script-blocks") });
  await page.click('button:has-text("</> Yarn")'); // toggle to raw Yarn
  await expect(page.locator("textarea.yarn-ta")).toBeVisible();
  await page.screenshot({ path: shot("04c-script-yarn") });

  // Back to Play — should rebuild from the edits without error.
  await page.click('[data-tab="play"]');
  await expect(page.locator("canvas.map")).toBeVisible();
  await page.screenshot({ path: shot("05-play-again") });
});
