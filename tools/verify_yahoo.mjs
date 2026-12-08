import { chromium } from 'playwright';
const b = await chromium.launch({ executablePath:'/opt/pw-browsers/chromium', args:['--no-sandbox'] });
const p = await (await b.newContext({viewport:{width:390,height:900}})).newPage();
await p.goto('http://localhost:8123/local-auth.html',{waitUntil:'load'}); await p.waitForTimeout(1800);
const r = await p.evaluate(()=>{
  const id={}; for(const s of DEFAULT_STATIONS) id[s.name]=s.id;
  const P=[["新宿","吉祥寺",15],["東京","横浜",26],["新宿","高尾",45],["さいたま新都心","与野",2],
           ["新宿","調布",16],["新宿","京王八王子",41],["渋谷","調布",19],["大宮(埼玉)","千葉",93],
           // 京急。横浜→金沢文庫は Yahoo が到着順に並べるため先頭は20分だが、
           // 実際に一番速く乗れるのは2番目の 14:12→14:28 の16分。
           ["品川","横浜",17],["品川","上大岡",27],["品川","横須賀中央",47],["横浜","金沢文庫",16]];
  const c={}; return P.map(([a,bb,real])=>{
    if(!c[a]) c[a]=shortestTimes(id[a]);
    return [a,bb,real,c[a].dist[id[bb]],c[a].tr[id[bb]]];
  });
});
let e=0;
console.log('区間                    Yahoo  アプリ  差   乗換');
for(const [a,bb,real,d,tr] of r){ const diff=d-real; e+=Math.abs(diff);
  console.log(`${(a+'→'+bb).padEnd(22)}${String(real).padStart(4)}分${String(d).padStart(6)}分${(diff>=0?'+':'')+diff}`.padEnd(44)+` ${tr}回`); }
console.log('平均誤差:', (e/r.length).toFixed(1), '分');
await b.close();
