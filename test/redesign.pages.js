// Скриншоты остальных страниц: node test/redesign.pages.js
const fs = require('fs'); let src = fs.readFileSync(__dirname + '/redesign.shots.js', 'utf8');
src = src.replace(/\(async \(\) => \{[\s\S]*$/, `(async () => {
  const b = await chromium.launch();
  for (const h of ['journal','rating','cards','olymp','mat','ai','profile','admin']) {
    await shot(b, 'pg-phone-' + h, devices['iPhone 13'], '#' + h, 'light');
    await shot(b, 'pg-ipad-' + h, devices['iPad (gen 7) landscape'], '#' + h, 'dark');
  }
  await b.close();
})();`).replace("require('playwright')", "require('playwright')");
eval(src.replace(/__dirname/g, JSON.stringify(__dirname)));
