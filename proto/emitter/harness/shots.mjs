import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
const OUT='/tmp/proto', FONTS='/home/claude/localkit/node_modules/@fontsource';
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const srv=createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);let p=u.startsWith('/fonts/')?join(FONTS,u.slice(7)):join(OUT,u);if(existsSync(p)&&statSync(p).isDirectory())p=join(p,'index.html');if(!existsSync(p)){r.writeHead(404);return r.end();}
 let b=readFileSync(p); if(/\.(html|css|js)$/.test(p)) b=Buffer.from(b.toString().replaceAll('file://'+FONTS+'/','/fonts/'));
 r.writeHead(200,{'content-type':T[extname(p)]||'application/octet-stream'});r.end(b);}).listen(0);
const base=`http://127.0.0.1:${srv.address().port}`, br=await chromium.launch();
const cell=[]; 
for (const [id,w] of [['clinic-01',1280],['cafe-06',1280],['evil-01',1280],['clinic-05',390]]) for (const k of ['html','react','vue']) {
  const pg=await (await br.newContext({viewport:{width:w,height:w>500?820:1300},reducedMotion:'reduce'})).newPage();
  await pg.goto(k==='html'?`${base}/${id}/export.html`:`${base}/${id}/${k}/dist/`); await pg.waitForSelector('.pg'); await pg.evaluate(()=>document.fonts.ready); await pg.waitForTimeout(300);
  cell.push({id,k,w,src:'data:image/png;base64,'+(await pg.screenshot()).toString('base64')});
}
const lab={html:'HTML export (today)',react:'React build (new)',vue:'Vue build (new)'};
const row=id=>`<h2>${id}</h2><div class=r>${cell.filter(c=>c.id===id).map(c=>`<figure><figcaption>${lab[c.k]}</figcaption><img src="${c.src}" style="width:${c.w>500?560:260}px"></figure>`).join('')}</div>`;
const pg=await (await br.newContext({viewport:{width:1760,height:800},deviceScaleFactor:1})).newPage();
await pg.setContent(`<style>body{font:15px system-ui;margin:16px;background:#eee}.r{display:flex;gap:12px}figure{margin:0;background:#fff;padding:8px}img{display:block;border:1px solid #ccc}h2{font-size:16px;margin:14px 0 6px}</style><h1 style="font-size:20px">Same page, three outputs: HTML export vs React build vs Vue build (top of page)</h1>${['clinic-01','cafe-06','evil-01','clinic-05'].map(row).join('')}`);
await pg.screenshot({path:'/tmp/claude-0/s/480092115098/scratchpad/mapper-compare.png',fullPage:true}); await br.close(); srv.close();
