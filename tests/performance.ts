import { chromium } from 'playwright-core';
import { DESKTOP, LAUNCH, SERVER } from './support/config.ts';

const START = `${SERVER}/src/objects/map.h`;

const browser = await chromium.launch(LAUNCH);
const page = await browser.newPage({ viewport: DESKTOP });

await page.goto(START);
await page.waitForFunction(() => app.set.size > 0 && view.file);

const timings = await page.evaluate(async () => {
  const LARGE_FILE = 'src/codegen/code-stub-assembler.cc';
  const FRAMES = 90;

  const time = async (action: () => unknown) => {
    const start = performance.now();
    await action();
    void document.body.offsetHeight;
    return performance.now() - start;
  };

  const coldOpen = await time(() => go(LARGE_FILE, 9000));
  await go('src/objects/map.h');
  const cachedOpen = await time(() => go(LARGE_FILE, 4000));

  const frames = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    frames.push(
      await time(() => {
        scrollTo(0, frame * 3000);
        draw();
      }),
    );
    await new Promise(requestAnimationFrame);
  }
  frames.sort((a, b) => a - b);

  return {
    coldOpen,
    cachedOpen,
    scrollMedian: frames[FRAMES / 2],
    scrollWorst: frames[FRAMES - 1],
    home: await time(() => home()),
    symbol: await time(() => symbol('GetNamedProperty', {})),
    heavySymbol: await time(() => symbol('Isolate', {})),
  };
});

await page.goto(START);
const firstPaint = await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime).then(handle => handle.jsonValue());

for (const [name, milliseconds] of Object.entries({ ...timings, firstPaint })) {
  console.log(name.padEnd(14), milliseconds.toFixed(1).padStart(6), 'ms');
}

await browser.close();
