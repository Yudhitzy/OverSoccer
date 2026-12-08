import { chromium } from 'playwright';
import fs from 'node:fs/promises';

const shots = [
  { name: '1-kickoff.jpg', query: '?shot=kickoff&seed=1' },
  { name: '2-action.jpg', query: '?shot=action&seed=2' },
  { name: '3-goal.jpg', query: '?shot=goal&seed=3' },
  { name: '4-result.jpg', query: '?shot=result&seed=4' },
];

async function main() {
  await fs.mkdir('screenshots', { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

  page.on('console', msg => {
    if (msg.type() === 'error') console.error('CONSOLE ERROR:', msg.text());
  });
  page.on('pageerror', err => console.error('PAGE ERROR:', err.message));

  for (const shot of shots) {
    console.log(`Capturing ${shot.name}...`);
    await page.goto(`http://127.0.0.1:8091/${shot.query}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__shotReady === true, { timeout: 15000 });
    await page.waitForTimeout(200);
    const buf = await page.screenshot({ type: 'jpeg', quality: 88 });
    await fs.writeFile(`screenshots/${shot.name}`, buf);
    console.log(`  Saved screenshots/${shot.name} (${buf.length} bytes)`);
  }
  await browser.close();
  console.log('All screenshots captured successfully!');
}

main().catch(e => { console.error(e); process.exit(1); });
