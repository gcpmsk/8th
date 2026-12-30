// Publish only browser assets. SQL, Functions, test fixtures and setup files stay out of Pages.
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { transform } from 'esbuild';

const options = {minify:true, legalComments:'none', target:'es2020'};
await rm('dist',{recursive:true,force:true});
await mkdir('dist');
// A cached pre-login app.js has no sgStart. Give every build asset its own
// content URL; keep plain filenames for tabs still running the old HTML.
const assets = new Map();
for (const file of ['sg-login.js','sg-sync.js','sg-search.js','app.js','sbook.js','wheatfill.js','orderbook.js',
  'tally.js','setrate.js','wa-admin.js','call.js','emergency.js','sg-extra.css']) {
  const {code} = await transform(await readFile(file,'utf8'), {...options,loader:file.endsWith('.css')?'css':'js'});
  const hash = createHash('sha256').update(code).digest('hex').slice(0,16);
  const versioned = file.replace(/\.(js|css)$/, `.${hash}.$1`);
  assets.set(file, versioned);
  await writeFile('dist/'+versioned,code);
  await writeFile('dist/'+file,code);
}
for (const file of ['index.html','atta-receipt.html','wheat-slip.html']) {
  let html = await readFile(file,'utf8');
  html = html.replace(/(src|href)="([^"]+)"/g, (attr,key,url) =>
    assets.has(url) ? `${key}="${assets.get(url)}"` : attr);
  const inline = html.match(/<script>([\s\S]*?)<\/script>/);
  if (inline) {
    const {code} = await transform(inline[1],options);
    html = html.replace(inline[0],()=>`<script>${code}</script>`);
  }
  await writeFile('dist/'+file, html);
}
// Revalidate page manifests (including Cloudflare Pages extensionless routes).
const pages = ['/', '/index.html', '/atta-receipt', '/atta-receipt.html', '/wheat-slip', '/wheat-slip.html'];
await writeFile('dist/_headers',pages.map(path=>`${path}\n  Cache-Control: no-cache, must-revalidate\n`).join(''));
