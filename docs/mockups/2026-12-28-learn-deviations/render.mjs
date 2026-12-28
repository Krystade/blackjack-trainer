import { pathToFileURL } from 'node:url';
import path from 'node:path';
const { openPhone } = await import(pathToFileURL('C:/Users/jackp/.claude/skills/phone-sim/phone.mjs').href);
const out = path.resolve('docs/mockups/2026-12-28-learn-deviations');
const m = '−';
const css = `
.lm{padding:14px 14px 96px;display:flex;flex-direction:column;gap:12px}
.lm h3{margin:6px 0 0;font-size:.75rem;letter-spacing:.11em;text-transform:uppercase;color:var(--ink-faint)}
.lm p{margin:0;color:var(--ink-dim);font-size:.85rem;line-height:1.4}
.ls{border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
.ls.on{border-color:var(--accent)} .ls.off{opacity:.62}
.ls-top{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.ls-name{font-weight:650;font-size:1rem}.ls-n{font-size:.8rem;color:var(--ink-faint);white-space:nowrap}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{font-size:.78rem;padding:4px 7px;border-radius:7px;background:var(--bg-sunken);color:var(--ink-dim);white-space:nowrap}
.chip b{color:var(--accent);margin-left:4px;font-variant-numeric:tabular-nums}.chip.q b{color:var(--ink-faint)}
.steps{display:flex;gap:5px}.steps i{flex:1;height:4px;border-radius:2px;background:var(--line)}.steps i.d{background:var(--good)}.steps i.c{background:var(--accent)}
.go{min-height:52px;border-radius:12px;border:0;background:var(--accent);color:var(--accent-ink);font-weight:700;font-size:1rem}
.rail{display:grid;grid-template-columns:repeat(10,1fr);gap:3px;padding:0 12px}
.rail div{display:flex;flex-direction:column;align-items:center;justify-content:center;height:52px;border-radius:7px;background:var(--surface);border:1px solid var(--line);font-size:.9rem;font-variant-numeric:tabular-nums;font-weight:650}
.rail small{font-size:.6rem;font-weight:500;color:var(--ink-faint)}
.rail .lo{background:var(--bg-sunken)}.rail .hi{background:var(--accent-wash);border-color:var(--accent)}.rail .hi small{color:var(--accent)}
.rail .now{outline:2px solid var(--ink);outline-offset:1px}
.note{margin:0 12px;padding:11px 12px;border-radius:10px;background:var(--bg-sunken);border:1px solid var(--line);font-size:.88rem;line-height:1.4;color:var(--ink-dim)}
.note b{color:var(--ink)}
.stephead{display:flex;justify-content:space-between;padding:12px 14px 0;font-size:.8rem;color:var(--ink-faint)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:10px 12px 26px;margin-top:auto;background:var(--bg-sunken);border-top:1px solid var(--raised)}
.two button{min-height:60px;border-radius:12px;border:1px solid var(--line);background:var(--surface);font-weight:700;font-size:1.05rem}
.grid{display:grid;grid-template-columns:2.5rem repeat(10,1fr);gap:3px;font-variant-numeric:tabular-nums}
.grid span{height:38px;display:flex;align-items:center;justify-content:center;border-radius:5px;font-size:.78rem;color:var(--ink-faint)}
.grid .c{background:var(--bg-sunken)}.grid .l{background:var(--accent-wash);color:var(--accent);font-weight:700}.grid .u{background:var(--raised);color:var(--ink);border:1px dashed var(--ink-faint)}.grid .s{outline:2px solid var(--ink)}
.pad{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}.pad button{min-height:46px;border-radius:9px;border:1px solid var(--line);background:var(--surface);font-weight:650;font-size:1rem}
.ups .card{background:var(--card-face)!important;color:var(--card-ink)}.ups{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.ups div{border:1px solid var(--line);background:var(--surface);border-radius:10px;padding:9px 4px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:6px;font-size:.72rem;color:var(--ink-faint)}
.ups div.off{opacity:.4}.ups div.on{border-color:var(--accent)}
.row{display:flex;justify-content:space-between;align-items:center;padding:12px;border:1px solid var(--line);background:var(--surface);border-radius:10px;font-size:1rem}
.row b{font-size:1.15rem;color:var(--accent);font-variant-numeric:tabular-nums}.row.ask{border-color:var(--accent)}.row.ask b{color:var(--ink)}.row small{color:var(--ink-faint);margin-left:8px;font-size:.8rem}
`;
const card=(r,s,red,c)=>`<div class="card ${red?'card-red':'card-black'}${c?' card-compact':''}" style="animation:none"><span class="card-rank">${r}</span><span class="card-suit">${s}</span></div>`;
const top=(t)=>`<div class="drill-topbar"><button class="drill-back-btn">Back</button><div class="drill-heading">${t}</div><span style="width:62px"></span></div>`;
const chip=(h,n)=>`<span class="chip${n==='?'?' q':''}">${h}<b>${n}</b></span>`;
const steps=(d,c)=>`<div class="steps">${[0,1,2,3].map(i=>`<i class="${i<d?'d':i===c?'c':''}"></i>`).join('')}</div>`;
const rail=(from,now,upto,play,below)=>`<div class="rail">${[-3,-2,-1,0,1,2,3,4,5,6].map(v=>{const shown=v<=upto;const hi=shown&&v>=from;return `<div class="${hi?'hi':shown?'lo':''}${v===now?' now':''}">${v>0?'+'+v:v<0?m+(-v):0}<small>${shown?(hi?play:below):'&nbsp;'}</small></div>`}).join('')}</div>`;
const hand=(up,a,b)=>`<div class="dealer-area">${up}</div><div class="hands-row"><div class="player-hand"><div class="hand-cards">${a}${b}</div></div></div>`;
const screens={
'a-hub':`<div class="drill-screen">${top('Learn deviations')}<div class="lm">
<button class="go">Continue: Doubles, step 2</button>
<div class="ls"><div class="ls-top"><span class="ls-name">1 · First five</span><span class="ls-n">5 of 5 · review tomorrow</span></div><div class="chips">${chip('Insurance','+3')}${chip('16 v 10','0')}${chip('15 v 10','+4')}${chip('12 v 3','+2')}${chip('12 v 2','+3')}</div>${steps(4)}</div>
<div class="ls on"><div class="ls-top"><span class="ls-name">2 · Doubles</span><span class="ls-n">1 of 4</span></div><div class="chips">${chip('9 v 2','+1')}${chip('9 v 7','?')}${chip('10 v A','?')}${chip('10 v 10','?')}</div>${steps(1,1)}</div>
<div class="ls off"><div class="ls-top"><span class="ls-name">3 · 12 and 13, low counts</span><span class="ls-n">0 of 5</span></div><div class="chips">${chip('12 v 4','?')}${chip('13 v 2','?')}${chip('12 v 5','?')}${chip('13 v 3','?')}${chip('12 v 6','?')}</div>${steps(0)}</div>
<div class="ls off"><div class="ls-top"><span class="ls-name">4 · High counts</span><span class="ls-n">0 of 3</span></div><div class="chips">${chip('16 v 9','?')}${chip('10,10 v 6','?')}${chip('10,10 v 5','?')}</div>${steps(0)}</div>
</div></div>`,
'a-step':`<div class="drill-screen">${top('Doubles')}<div class="stephead"><span>Step 2 of 4 · Walk the count up</span><span>9 v 2</span></div><div style="padding:8px 14px 0">${steps(1,1)}</div>
<div class="quiz-tc">TC +2</div>${hand(card('2','♠'),card('5','♦',1),card('4','♣'))}
<div style="height:10px"></div>${rail(1,2,1,'dbl','hit')}<div style="height:12px"></div>
<div class="note"><b>9 v 2 doubles at +1.</b> More tens left: your 9 makes 19 more often, and the dealer’s 2 busts more.</div>
<div class="two"><button>Hit</button><button>Double</button></div></div>`,
'b-hub':`<div class="drill-screen">${top('Learn deviations')}<div class="lm"><p>7 of 17 known. Tap a blank to learn it; the chart fills in as you go.</p>${(()=>{const ups=['2','3','4','5','6','7','8','9','10','A'];const g={Ins:{A:'+3'},'16':{9:'?',10:'0'},'15':{10:'+4'},'13':{2:m+'1',3:'?'},'12':{2:'+3',3:'+2',4:'?',5:'?',6:'?'},'10':{10:'?',A:'?'},'9':{2:'+1',7:'?'},'T,T':{5:'?',6:'?s'}};let h='<span></span>'+ups.map(u=>`<span>${u}</span>`).join('');for(const k of Object.keys(g)){h+=`<span style="color:var(--ink);font-weight:650">${k}</span>`;for(const u of ups){const v=g[k][u];h+=`<span class="${!v?'c':v[0]==='?'?'u':'l'}">${v?v[0]==='?'?'?':v:''}</span>`}}return `<div class="grid">${h}</div>`})()}
<p>Read across a row: the number falls as the dealer card rises from 2 to 6.</p><button class="go">Fill the next blank: 12 v 4</button></div></div>`,
'b-step':`<div class="drill-screen">${top('Fill the chart')}<div class="stephead"><span>Row 12</span><span>3 blanks left</span></div>${hand(card('4','♠'),card('10','♦',1),card('2','♣'))}<div class="lm" style="padding-bottom:20px"><div class="grid" style="grid-template-columns:2.5rem repeat(5,1fr)"><span></span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span style="color:var(--ink);font-weight:650">12</span><span class="l">+3</span><span class="l">+2</span><span class="u s">?</span><span class="u">?</span><span class="u">?</span></div><div style="font-weight:650;text-align:center">Stand on 12 v 4 from which count?</div><div class="pad">${[-3,-2,-1,0,1,2,3,4,5,6].map(v=>`<button>${v>0?'+'+v:v<0?m+(-v):0}</button>`).join('')}</div></div></div>`,
'c-hub':`<div class="drill-screen">${top('Learn deviations')}<div class="lm"><p>Pick the dealer’s card and learn everything that changes against it.</p><div class="ups">${[['2','3 of 3'],['3','1 of 2'],['4','0 of 1'],['5','0 of 2'],['6','0 of 2'],['7','0 of 1'],['8','none'],['9','0 of 1'],['10','2 of 3'],['A','1 of 2']].map(([u,t])=>`<div class="${u==='8'?'off':u==='10'?'on':''}">${card(u,'♠',0,1)}${t}</div>`).join('')}</div><h3>Dealer shows 10</h3><div class="row"><span>16<small>stand from</small></span><b>0</b></div><div class="row"><span>15<small>stand from</small></span><b>+4</b></div><div class="row"><span>10<small>double from</small></span><b>?</b></div><button class="go">Quiz me on the 10</button></div></div>`,
'c-step':`<div class="drill-screen">${top('Dealer shows 10')}<div class="dealer-area" style="padding-top:18px">${card('10','♠')}</div><div class="lm" style="padding-bottom:20px"><div style="font-weight:650;text-align:center">What changes, and at what count?</div><div class="row"><span>16<small>stand from</small></span><b>0</b></div><div class="row"><span>15<small>stand from</small></span><b>+4</b></div><div class="row ask"><span>10<small>double from</small></span><b>?</b></div><div class="pad">${[-3,-2,-1,0,1,2,3,4,5,6].map(v=>`<button>${v>0?'+'+v:v<0?m+(-v):0}</button>`).join('')}</div></div></div>`,
'menu':`LEARN`,
};
const { page, shot, close } = await openPhone(process.argv[2]+'?e2e=1', { out });
await page.waitForTimeout(1500);
await page.getByRole('button',{name:'Drills',exact:true}).first().click();
await page.waitForTimeout(500);
await page.addStyleTag({content:css});
const want=process.argv.slice(3);
for(const [n,html] of Object.entries(screens)){
  if(want.length&&!want.includes(n)) continue;
  await page.evaluate(({n,html})=>{
    const p=document.querySelector('.drills-picker'); window.scrollTo(0,0);
    document.querySelector('#mock')?.remove();
    if(n==='menu'){ p.style.display=''; const nav=p.querySelector('.drills-nav');
      const mk=(a,b)=>`<button class="drills-nav-btn"><span class="drills-nav-name">${a}</span><span class="drills-nav-desc">${b}</span></button>`;
      nav.insertAdjacentHTML('afterbegin','<h2 class="drills-group-title">Learn</h2>'+mk('Learn deviations','5 of 17 known. Next: Doubles.')+mk('Learn to count','Card values, then pairs, then a run. Next: pairs.')+mk('Learn the true count','Divide by whole decks first, then halves. Not started.'));
      return; }
    p.style.display='none'; const d=document.createElement('div'); d.id='mock'; d.innerHTML=html; p.after(d);
  },{n,html});
  await page.waitForTimeout(250);
  console.log(n, JSON.stringify(await page.evaluate(()=>({sh:document.documentElement.scrollHeight,sw:document.documentElement.scrollWidth}))));
  await shot(n);
}
await close();
