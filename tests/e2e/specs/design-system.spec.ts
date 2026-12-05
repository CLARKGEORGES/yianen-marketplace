import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Storybook statique servi (CI : `pnpm --filter @yianen/ui build-storybook` puis serveur HTTP).
const SB = process.env.STORYBOOK_URL ?? 'http://localhost:6006';

test.describe('Design system — chaque story (axe WCAG 2.1 AA, contraste compris)', () => {
  test('toutes les stories sont accessibles et sans erreur console', async ({ page, request }) => {
    test.setTimeout(240_000);
    const index = (await (await request.get(`${SB}/index.json`)).json()) as { entries: Record<string, { id: string; type: string; title: string; name: string }> };
    const stories = Object.values(index.entries).filter((e) => e.type === 'story');
    expect(stories.length).toBeGreaterThan(15);
    const failures: string[] = [];
    for (const s of stories) {
      const errors: string[] = [];
      page.removeAllListeners('pageerror');
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${SB}/iframe.html?id=${s.id}&viewMode=story`);
      await page.locator('#storybook-root > *').first().waitFor();
      await page.waitForTimeout(150);
      const r = await new AxeBuilder({ page }).include('#storybook-root').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      for (const v of r.violations) failures.push(`${s.title} › ${s.name} : ${v.id} (${v.nodes.length}) — ${v.nodes[0]?.target.join(' ')}`);
      for (const e of errors) failures.push(`${s.title} › ${s.name} : erreur JS — ${e}`);
    }
    expect(failures, failures.join('\n')).toEqual([]);
  });
});
