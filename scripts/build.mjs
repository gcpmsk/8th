// Publish only browser assets. SQL, Functions, test fixtures and setup files stay out of Pages.
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { transform } from 'esbuild';

const options = {minify:true, legalComments:'none', target:'es2020'};
await rm('dist',{recursive:true,force:true});
await mkdir('dist');
for (const file of ['sg-login.js','sg-sync.js','sg-search.js','app.js','sbook.js','orderbook.js',
  'tally.js','setrate.js','wa-admin.js','call.js','emergency.js','sg-extra.css']) {
  const {code} = await transform(await readFile(file,'utf8'), {...options,loader:file.endsWith('.css')?'css':'js'});
  await writeFile('dist/'+file,code);
}
for (const file of ['index.html','atta-receipt.html','wheat-slip.html']) {
  let html = await readFile(file,'utf8');
  const inline = html.match(/<script>([\s\S]*?)<\/script>/);
  if (inline) {
    const {code} = await transform(inline[1],options);
    html = html.replace(inline[0],()=>`<script>${code}</script>`);
  }
  await writeFile('dist/'+file, html);
}
