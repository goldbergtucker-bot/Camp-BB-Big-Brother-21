// Rebuilds index.html with css/style.css embedded, so the site's layout never depends on the
// css folder being uploaded correctly. Run after editing css/style.css:  node tools/inline-css.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const css = readFileSync(new URL('../css/style.css', import.meta.url), 'utf8');
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Camp BB Simulator — Big Brother 21 format</title>
<!-- Styles are embedded so the layout works even if the css folder is missing.
     Edit css/style.css, then run: node tools/inline-css.mjs -->
<style>
${css}
</style>
</head>
<body>
<div id="app">
  <div id="left"></div>
  <div id="center"><p>Loading…</p></div>
  <div id="right"></div>
</div>
<noscript><p style="text-align:center">This simulator needs JavaScript enabled.</p></noscript>
<script type="module" src="js/main.js"></script>
</body>
</html>
`;
writeFileSync(new URL('../index.html', import.meta.url), html);
console.log('index.html rebuilt with embedded styles');
