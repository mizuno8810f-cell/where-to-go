// UIをランダムに操作して、実行時エラー・行き止まり・操作できない状態を探す。
//
// 前提: Supabase の代わりにニセAPIを差した検証用ページを http で配信しておく
//       （このリポジトリには含めていない。scratchpad に置いて使う）
//       python3 -m http.server 8123 したディレクトリに
//       app.js / style.css / sfx.js / data/ と local-auth.html を置く。
//
// 使い方: node uifuzz.mjs [セッション数]
import { chromium } from 'playwright';

const N = parseInt(process.argv[2] || '120', 10);
const U = 'http://localhost:8123/local-auth.html';
const HOMES = ['新宿','横浜','千葉','大宮','八王子','町田','柏','川越','木更津','熊谷',
               '藤沢','所沢','上野','北千住','立川','海浜幕張','本厚木','青葉台','浦和','松戸'];
const MOODS = ['飲みに行きたい','ご飯を楽しみたい','カフェに行きたい','買い物したい','何かして遊びたい',
               '自然に行きたい','ぶらぶらしたい','景色を見たい','夜景を見たい','まったりしたい',
               'アクティブに','デートっぽく','ちょっと変わった','雨でも楽しみたい','屋内がいい',
               '外で遊びたい','深夜から遊びたい','一日遊びたい','少しだけ'];
const TIERS = ['有名な所だけ','あまり知られてない所も','どんな駅でもOK'];

import { writeFileSync } from 'node:fs';

const OUT = process.env.FUZZ_OUT || 'fuzz_findings.txt';
const findings = [];
// 見つけたそばからファイルに書く。途中で止めても結果が残るように。
const flush = () => {
  const lines = [`==== UIランダム操作（途中経過を随時更新） ====`];
  [...findings].sort((a,b)=>b.count-a.count)
    .forEach(f => lines.push(`[${f.kind}] ${f.detail}\n    ${f.count}回 (seed: ${f.seeds.join(',')})`));
  if (findings.length === 0) lines.push('ここまで問題は見つかっていません。');
  writeFileSync(OUT, lines.join('\n') + '\n');
};
const add = (kind, detail, seed) => {
  const key = kind + '|' + detail;
  let f = findings.find(x => x.key === key);
  if (!f) { f = { key, kind, detail, count: 0, seeds: [] }; findings.push(f); }
  f.count++; if (f.seeds.length < 3) f.seeds.push(seed);
  flush();
};

function mulberry(a){return function(){a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

const b = await chromium.launch({ executablePath:'/opt/pw-browsers/chromium', args:['--no-sandbox'] });

const START = parseInt(process.env.FUZZ_START || '0', 10);
for (let run = START; run < START + N; run++) {
  const seed = 1000 + run;
  const rnd = mulberry(seed);
  const pick = (a) => a[Math.floor(rnd()*a.length)];
  const ctx = await b.newContext({ viewport:{width: rnd()<0.2?320:390, height:844},
                                   reducedMotion: rnd()<0.3?'reduce':'no-preference' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type()==='error' && !/favicon|404/.test(m.text())) errs.push('console: '+m.text()); });
  const T = () => p.evaluate(() => document.body.innerText);
  const tapText = async (t, opt={}) => {
    const l = p.getByText(t, { exact: !!opt.exact }).first();
    if (await l.count() === 0) return false;
    try { await l.click({ timeout: 3000 }); await p.waitForTimeout(opt.wait || 250); return true; }
    catch (e) { add('クリックできない', `「${t}」が押せない: ${String(e.message).split('\n')[0].slice(0,70)}`, seed); return false; }
  };
  const tapBtn = async (re, opt={}) => {
    const l = p.getByRole('button', { name: re }).first();
    if (await l.count() === 0) return false;
    // disabled なボタンが押せないのは仕様。押せなかったことだけ返し、
    // それが問題かどうかは呼び出し側で判断する。
    if (await l.isDisabled().catch(() => false)) return false;
    try { await l.click({ timeout: 3000 }); await p.waitForTimeout(opt.wait || 250); return true; }
    catch (e) { add('クリックできない', `${re} が押せない: ${String(e.message).split('\n')[0].slice(0,70)}`, seed); return false; }
  };

  try {
    await p.goto(U, { waitUntil: 'load' });
    await p.waitForTimeout(900);

    // 設定をときどきいじる
    if (rnd() < 0.25) {
      await p.locator('button[aria-label="メニュー"]').click().catch(()=>{});
      await p.waitForTimeout(250);
      await tapText('設定');
      if (rnd() < 0.5) await tapBtn(/演出オン|演出オフ/);
      if (rnd() < 0.5) await tapBtn(/音オン|音オフ/);
      if (rnd() < 0.5) await tapBtn(/Appleマップ|Googleマップ/);
      await tapText('とじる');
    }

    await tapBtn(/はじめる/, { wait: 400 });

    // 初回は出発駅を聞かれる
    if (/最寄り駅を教えてください/.test(await T())) {
      if (rnd() < 0.8) {
        const inp = p.locator('input[placeholder*="出発駅をさがす"]').first();
        await inp.fill(pick(HOMES)); await p.waitForTimeout(500);
        const rows = p.locator('button').filter({ hasText: /東京|神奈川|埼玉|千葉/ });
        if (await rows.count()) await rows.first().click().catch(()=>{});
        await p.waitForTimeout(500);
      } else {
        await tapBtn(/あとで決める/, { wait: 400 });
      }
      if (!/STEP 01/.test(await T())) add('行き止まり', '出発駅を選んでも条件画面に進まない', seed);
    }

    // 出発駅を変える
    if (rnd() < 0.7) {
      await tapBtn(/変更/);
      const inp = p.locator('input[placeholder*="さがす"]').first();
      if (await inp.count()) {
        await inp.fill(pick(HOMES)); await p.waitForTimeout(500);
        const rows = p.locator('button').filter({ hasText: /東京|神奈川|埼玉|千葉/ });
        if (await rows.count()) await rows.first().click().catch(()=>{});
        await p.waitForTimeout(400);
      }
    }
    // 出発駅を追加
    if (rnd() < 0.25) {
      await tapText('＋ 出発駅を追加', { wait: 400 });
      const inp = p.locator('input[placeholder*="さがす"]').first();
      if (await inp.count()) {
        await inp.fill(pick(HOMES)); await p.waitForTimeout(500);
        const rows = p.locator('button').filter({ hasText: /東京|神奈川|埼玉|千葉/ });
        if (await rows.count()) await rows.first().click().catch(()=>{});
        await p.waitForTimeout(400);
      }
    }
    // 時間・種別
    if (rnd() < 0.4) await tapText('おまかせ');
    if (rnd() < 0.8) await tapText(pick(TIERS));
    // 気分（長押しも）
    if (rnd() < 0.6) {
      await tapText('その他の絶対条件', { wait: 400 });
      const k = 1 + Math.floor(rnd()*3);
      for (let i = 0; i < k; i++) {
        const m = pick(MOODS);
        const el = p.getByText(m, { exact: false }).first();
        if (await el.count()) {
          if (rnd() < 0.3) {   // 長押し
            const box = await el.boundingBox().catch(()=>null);
            if (box) { await p.mouse.move(box.x+box.width/2, box.y+box.height/2);
                       await p.mouse.down(); await p.waitForTimeout(700); await p.mouse.up(); }
          } else { await el.click({timeout:2500}).catch(()=>{}); }
          await p.waitForTimeout(250);
        }
      }
    }

    const t1 = await T();
    const cnt = (t1.match(/CANDIDATES ・ 候補\s*(\d+)/) || [])[1];
    // 緩和ヒントに従うことがある
    if (cnt === '0' && rnd() < 0.5) {
      const hint = p.locator('button').filter({ hasText: /件 →/ }).first();
      if (await hint.count()) { await hint.click().catch(()=>{}); await p.waitForTimeout(400); }
    }

    // 3回に1回は「全件を見て自分で絞る」ルートを通す
    let viaList = false;
    if (rnd() < 0.33 && await tapBtn(/件を全部見て、自分で絞る/, { wait: 800 })) {
      viaList = true;
      for (const s of [/^近い順$/, /^遠い順$/, /王道順/, /メインの強さ順/, /駅名順/]) {
        if (rnd() < 0.5) await tapBtn(s, { wait: 300 });
      }
      for (const a of [/^東京$/, /^神奈川$/, /^埼玉$/, /^千葉$/]) {
        if (rnd() < 0.3) await tapBtn(a, { wait: 300 });
      }
      if (rnd() < 0.5) await tapBtn(/この絞りに合う分だけ残す/, { wait: 500 });
      if (rnd() < 0.5) {
        const cuts = p.getByRole('button', { name: /ここから下を捨てる/ });
        const n = await cuts.count();
        if (n) await cuts.nth(Math.floor(rnd() * n)).click({ timeout: 3000 }).catch(() => {});
        await p.waitForTimeout(500);
      }
      const t0 = await T();
      if (!/条件に合う全件/.test(t0)) add('行き止まり', '全件一覧から勝手に抜けた', seed);
      if (/のこり\s*0\s*件/.test(t0) && !/絞り込みを戻す/.test(t0)) {
        add('行き止まり', '全部捨てたのに戻す手段が無い', seed);
      }
      // 「決める」が無効になるのは (a) 全部捨てた (b) 絞りに1件も合わない の2つ。
      // どちらも画面に戻る手段があるので仕様。それ以外なら行き止まり。
      const advanced = await tapBtn(/件から決める/, { wait: 800 });
      if (!advanced) {
        const t1 = await T();
        const ok = /のこり\s*0\s*件/.test(t1)
          || /この絞りに合う駅がありません/.test(t1)
          || /全部捨ててしまいました/.test(t1)
          || /条件に合う駅がありません/.test(t1);
        if (!ok) add('行き止まり', '一覧に駅が残っているのに「決める」が押せない', seed);
        viaList = 'stuck';   // 一覧に留まった。ランダム抽選の判定は走らせない。
      }
    }
    // 一覧ルートを通ったら、ランダム抽選の判定は走らせない（画面が違う）
    const okSearch = viaList === true ? true
      : viaList === 'stuck' ? null
        : await tapBtn(/ランダムに10件/, { wait: 600 });
    if (okSearch === null) {
      // 一覧に留まったまま。すぐ上で判定済みなので、ここでは何もしない。
    } else if (!okSearch) {
      const t = await T();
      const m = t.match(/候補\s*([0-9]+)\s*件/);
      // 候補0件でボタンが無効なのは仕様。ゆるめる案内が出ているかだけ見る。
      // ("00" のように桁が重なって取れることがあるので数値で判定する)
      const c = m ? parseInt(m[1], 10) : NaN;
      if (c === 0) {
        if (!/条件に合う場所がありません/.test(t)) add('行き止まり', '候補0件なのに案内が無い', seed);
      } else {
        add('行き止まり', `候補が${m ? m[1] : '?'}件あるのに「候補を出す」が押せない`, seed);
      }
    } else {
      await p.waitForFunction(() => /から引いた|自分で絞った|自分でえらんだ|候補がありません/.test(document.body.innerText),
                              { timeout: 12000 }).catch(() => add('固まる','抽選演出から候補一覧に進まない', seed));
      const t2 = await T();
      if (/候補がありません/.test(t2)) {
        if (!/条件を見直す/.test(t2)) add('行き止まり', '候補0件なのに戻る手段の案内が無い', seed);
      } else {
        // 「ここは嫌だ」を何件か押す
        const ng = p.getByRole('button', { name: 'ここは嫌だ' });
        const ngN = await ng.count();
        const toHide = rnd() < 0.12 ? ngN : Math.floor(rnd()*4);
        for (let i = 0; i < Math.min(toHide, ngN); i++) await ng.nth(i).click().catch(()=>{});
        await p.waitForTimeout(300);
        // 引き直しはランダム抽選のときだけ出る。無い画面では空待ちしない。
        if (rnd() < 0.3 && await tapBtn(/引き直す/, { wait: 500 })) {
          await p.waitForFunction(() => /から引いた/.test(document.body.innerText), { timeout: 12000 }).catch(()=>{}); }

        const t3 = await T();
        const allHidden = /全部外しています/.test(t3);
        const decided = await tapBtn(/決める/, { wait: 600 });
        if (!decided && !allHidden) {
          const left = (await T()).match(/のこり\s*([0-9]+)\s*件/);
          add('行き止まり', `のこり${left ? left[1] : '?'}件あるのに「決める」が押せない`, seed);
        }
        if (decided) {
          await p.waitForFunction(() => /今日はここへ/.test(document.body.innerText), { timeout: 16000 })
                 .catch(() => add('固まる','ルーレットから結果画面に進まない', seed));
          const t4 = await T();
          if (/今日はここへ/.test(t4)) {
            // 結果画面でひと通り触る
            if (rnd() < 0.4) await tapBtn(/ミッションを生成/, { wait: 400 });
            if (rnd() < 0.3) await tapBtn(/同じ10件からもう一度決める/, { wait: 600 });
            if (rnd() < 0.5) {
              const okGo = await tapBtn(/ここへ行く（ココイク）/, { wait: 700 });
              if (okGo) {
                const t5 = await T();
                if (/パスワードは再発行できません/.test(t5)) {
                  if (rnd() < 0.5) {
                    await p.locator('input[autocomplete="username"]').fill('u'+seed);
                    await p.locator('input[type="password"]').fill('password123');
                    await tapBtn(/登録して記録する/, { wait: 900 });
                  } else { await tapBtn(/あとで/, { wait: 600 }); }
                  const t6 = await T();
                  if (!/記録しました|ココイク済み|この端末内にのみ/.test(t6))
                    add('反映されない', 'ログイン/あとでの後に記録された表示にならない', seed);
                }
              }
            }
            // 地図リンク
            const map = p.locator('a').filter({ hasText: '地図でこの駅を見る' }).first();
            if (await map.count()) {
              const href = await map.getAttribute('href');
              if (!href || !/^https:\/\/(www\.google\.com|maps\.apple\.com)/.test(href))
                add('リンク不正', `地図リンクが壊れている: ${href}`, seed);
              if (/undefined|null|%20%20/.test(href || '')) add('リンク不正', `地図リンクに空の値: ${href}`, seed);
            }
          }
        }
      }
    }

    // 抽選中は数秒で自然に終わる。終わるのを待ってから戻れるかを見る。
    await p.waitForFunction(() => !/抽選中/.test(document.body.innerText), { timeout: 15000 })
           .catch(() => add('固まる', '抽選中のまま15秒たっても終わらない', seed));

    // 戻れるか（どの画面からでもホームに帰れること）
    for (let i = 0; i < 8; i++) {
      const t = await T();
      if (/WHERE TO GO/.test(t)) break;
      const moved = await p.evaluate(() => {
        const bar = [...document.querySelectorAll('div')].find(el =>
          getComputedStyle(el).position === 'fixed' && el.getBoundingClientRect().bottom >= innerHeight - 2);
        const btn = bar && bar.querySelector('button');
        if (btn) { btn.click(); return 'bar'; }
        const home = document.querySelector('button[aria-label="ホームへ"]');
        if (home) { home.click(); return 'header'; }
        return false;
      });
      if (!moved) { add('行き止まり', 'この画面に戻る手段が無い: ' + (await T()).slice(0,40).replace(/\s+/g,' '), seed); break; }
      await p.waitForTimeout(600);
    }
    if (!/WHERE TO GO/.test(await T())) add('行き止まり', '8回戻ってもホームに帰れない: ' + (await T()).slice(0,40).replace(/\s+/g,' '), seed);

    // 横スクロールが出ていないか
    const ov = await p.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    if (ov) add('レイアウト', '横スクロールが発生している', seed);

  } catch (e) {
    add('例外', String(e.message).split('\n')[0].slice(0, 110), seed);
  }
  for (const e of errs) add('実行時エラー', e.slice(0, 110), seed);
  await ctx.close();
  flush();
  console.error(`  ... ${run+1}/${N} (見つかった問題 ${findings.length}種)`);
}
await b.close();

console.log(`\n==== UIランダム操作 ${N} セッション ====`);
if (!findings.length) { console.log('問題は見つかりませんでした。'); }
else {
  findings.sort((a,b)=>b.count-a.count);
  for (const f of findings) console.log(`[${f.kind}] ${f.detail}\n    ${f.count}回 (seed: ${f.seeds.join(',')})`);
}
