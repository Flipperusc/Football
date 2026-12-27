import { expect, type Page } from "@playwright/test";

export async function signInAdmin(page: Page, home = "/") {
  await page.goto(home);
  await page.getByRole("button", { name: "后台", exact: true }).click();
  await page.getByLabel("管理员账号").fill(process.env.ADMIN_USERNAME!);
  await page.getByLabel("管理员密码").fill(process.env.ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "进入后台", exact: true }).click();
  await page.waitForURL("**/admin");
}

export async function choose(page: Page, label: string | RegExp, value: string) {
  const input = page.getByRole("combobox", { name: label, exact: true });
  await page.locator(".ant-select").filter({ has: input }).locator(".ant-select-selector").click();
  if (await input.isEditable()) await input.fill(value);
  const list = await input.getAttribute("aria-controls");
  const popup = page.locator(".ant-select-dropdown").filter({ has: page.locator(`[id="${list}"]`) });
  await popup.getByText(value, { exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
}

export async function toggleSeason(page: Page, seasonId: string, status: "已结束" | "进行中") {
  const row = page.locator('.seasons-list tr[data-row-key="' + seasonId + '"]');
  await row.getByRole("button", { name: "标记为" + status }).click();
  await expect(row.getByText(status, { exact: true })).toBeVisible();
}

// Run admin fixture edits in the signed-in browser, just like the management UI.
export async function saveAdminData<T = unknown>(
  page: Page, url: string, method: "POST" | "PATCH" | "DELETE", data?: Record<string, unknown>
): Promise<T> {
  return page.evaluate(async (input) => {
    const response = await fetch(input.url, {
      method: input.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(input.data)
    });
    if (!response.ok) throw new Error(input.method + " " + input.url + " failed with " + response.status);
    return response.json();
  }, { url, method, data });
}
