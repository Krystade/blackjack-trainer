import re,sys,pathlib
d=pathlib.Path(sys.argv[1]); t=pathlib.Path(sys.argv[2]).read_text(encoding='utf8')
style=t[t.index('<style>'):t.index('</style>')+8].replace('.phone { width: 62%; }','.phone { width: 78%; }')
def shot(n,l): return f'<div class="lbl">{l}</div><a class="shot phone" href="{n}.png"><img src="{n}.png" alt="{l}"></a>'
def opt(k,n,p,tr,s): return f'<div class="opt"><h2><em>{k}</em>{n}</h2><p class="pitch">{p}</p><p class="trade">{tr}</p>'+''.join(shot(*x) for x in s)+'</div>'
b=opt('A','Lessons (my pick)','Small groups in a set order. Each lesson: see the group, walk the count up one hand, recall the number, then mix it with what you know.','Most guided. You go in order, though any lesson can be opened.',[('a-hub','Lessons'),('a-step','Step 2: walk the count up')])
b+=opt('B','Fill the chart','One chart of all your deviations. Learned numbers appear; blanks are what is left.','Best for seeing patterns along a row. Weaker at teaching the play itself.',[('b-hub','Chart'),('b-step','Filling a blank')])
b+=opt('C','By dealer card','Pick the dealer card and recall every hand that changes against it.','Closest to how you decide at the table. Mixes easy and hard numbers from day one.',[('c-hub','Pick a card'),('c-step','Recall')])
h='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Learn deviations</title>'+style+'</head><body><div class="doc"><h1>Learn deviations</h1><p class="lede">Sample progress. Numbers are the app’s 6-deck H17 set.</p><div class="grid">'+b+'</div><div class="grid" style="margin-top:28px"><div class="opt"><h2>Same in all three</h2><p class="pitch">A Learn group at the top of Drills. The drills below it stay.</p>'+shot('menu','Drills tab')+'</div></div></div></body></html>'
(d/'index.html').write_text(h,encoding='utf8')
