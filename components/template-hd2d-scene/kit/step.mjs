// node step.mjs              列出每一步
// node step.mjs 1            這一步要想的、用得到的做法
// node step.mjs 做法 屋頂    某樣東西怎麼畫、怎麼立
import {existsSync, readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'
const file = f => fileURLToPath(new URL(f, import.meta.url))
const pages = JSON.parse(gunzipSync(readFileSync(file('step.pack'))))
const parts = Object.entries(pages).filter(([page]) => page !== 'walk').flatMap(([page, t]) => t.split(/\n(?=#{2,3} )/).slice(1).map(s => ({page, title: s.match(/^#+ (.*)/)[1], deep: s.startsWith('###'), body: s.replace(/^.*\n/, '').trim()})).concat(page === 'samples' ? [{page, title: '怎麼引用', body: t.split(/\n## /)[0].replace(/^.*\n/, '').trim()}] : []))
const plain = t => t.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
const part = (page, title) => { const i = parts.findIndex(p => p.page === page && p.title.startsWith(title)); if (i < 0) throw Error(`沒有這一段：${page} ${title}`); const out = [parts[i].body]; if (!parts[i].deep) for (let j = i + 1; parts[j]?.page === page && parts[j].deep; j++) out.push(`【${parts[j].title}】\n${parts[j].body}`); return plain(out.filter(Boolean).join('\n\n')) }
const kit = (...names) => names.map(n => `【${n}.mjs】\n${part('samples', `${n}.mjs`)}`).join('\n\n')
const {end, first} = pages.walk // 怎麼收尾：派人做，或自己一路做到底
const step = (ask, make, enough, ...rest) => [`【想一想】\n${rest[0]}`, `【問自己】\n${ask}`, `【這一步】\n${make}\n\n**看到這樣就可以交了：**${enough}\n\n${end}`, ...rest.slice(1)]
const steps = {
  來歷: () => [part('from-the-ground', '我們相信什麼'), `【會碰到這些】\n${part('from-the-ground', '想的時候')}`, `【有一條界線】\n${part('from-the-ground', '有一條界線')}`, `【好的樣子】\n${part('origin', '好的樣子')}`, '【問自己】\n這塊地為什麼是這個形狀，水從哪來？人從哪裡來，為什麼在這裡停下來，靠什麼過日子？有哪些人家，家裡有誰、養了什麼？現在是幾月、幾點？\n\n再順著這種日子往人身上想。這樣的活，一個人做得完嗎，做不完，誰離不開誰，誰欠著誰？最好的那一份在誰手上，別人要怎麼向他開口？天天做這種活、過這種天氣，身上穿什麼，料子從哪裡來，為什麼是這個樣子？出過什麼事，讓大家從此多守一條規矩，現在誰還記得原因，誰不想守了？有沒有哪件事，兩邊都有道理，到今天還沒完？\n\n題目裡已經定好的人、事、名字，是作者的，照原樣留著。從它往回想：要有什麼樣的地、什麼樣的過去，才會有這個人、這件事？和你推的對不上，就改你推的。', '【這一步】\n把這個世界寫成 `world.md`，給作者看。他會拿去寫故事、做遊戲，不會看程式。用平常話講給他聽，從地開始，講到今天；順序和長短照這個地方自己來，有意思的多講一點，想到的不必全寫。作者給過的設定，先把原話抄在最前面。座標、檔名和做法寫在 story.md。寫完從頭讀一遍，把每個人的年紀和每件事隔了多久對一次。\n\n住在哪裡、常去哪裡、哪裡沒人去，現在還說不準，因為地還沒長出來。這些留給地圖那一步，看著真的山坡再決定。\n\n**看到這樣就可以了：**從 world.md 隨便挑一件衣服、一條規矩、兩個人之間的一件事，都說得出是前面哪一樣逼出來的；把那一樣拿掉，它也跟著不成立。沒看過題目的人讀完，說得出誰現在最為難、為什麼，也想知道後來怎麼了。'],
  地形: () => step('從這頭走到那頭，再從最低的地方一直走到最高的地方。腳下的土和石頭、水、風、冷暖，在哪裡開始不一樣？哪裡陡、哪裡緩，是什麼把它弄成這樣？高低是水和石頭決定的，這一段和下一段，怎麼會剛好一樣高？它是怎麼一層層堆起來的，哪一層硬、哪一層軟？水切了這麼久，切下來的東西堆在哪裡，哪裡因此留下站得住的地方？水從哪來，平常到哪，雨大的時候淹到哪？要是這裡本來就平，它為什麼會平？', '先做整片地，只有地和水，只用素色。從這頭到那頭、從最低到最高，都在裡面，比一個畫面大得多。還沒有草木，還沒有路，還沒有人。用 `guide/code/survey.mjs` 拍一張從側面看的、一張從正上方看的。看過整片地，再決定玩家會走動的是哪一塊，用遊戲的鏡頭看它：那一塊往上、往下、往左、往右，地都還接得下去。從低到高，哪些地方站得住、各是怎麼來的，寫進 story.md，下一步的人要從那裡找地方落腳。', '只看側面那張，就說得出哪裡陡、哪裡緩、水往哪裡走，是什麼造成的。沿著每一條水往下走，都走得到湖、走得到海，或走出這片地。', part('from-the-ground', '推得好'), `【鏡頭】\n${part('light', '鏡頭')}`, `【怎麼引用】\n${part('samples', '怎麼引用')}`, kit('stage', 'slope', 'bank', 'lake')),
  地圖: () => step("先數這些人一年要用的東西：燒的、蓋房的、吃的、牲口要的，還有死去的人要去的地方。每一樣，最早從哪裡拿？近的那一處用了幾十年，不夠了，接著往哪裡去？去得久了，那裡是搭個棚過夜，還是乾脆有人住下來？\n\n再帶著人，把整片地走一遍，從這頭到那頭，也從最低到最高，走到看不見人為止。人到哪裡就不再往上了，是什麼讓他停下來，還是根本用不到？站在最低的地方抬頭，看得到最高處嗎？看不到，怎麼讓人知道上面有東西？\n\n每一條路，最早是誰走出來的，走去做什麼？走到哪裡想歇，哪裡太陡要繞，車到得了嗎？把彎拉直，會損失什麼？大家真的會走這條嗎，還是會從旁邊踩出一條？\n\n玩家一開始站在哪裡？站到那裡，用遊戲的鏡頭看一圈：眼前這幾間各是誰的，這個時候誰會經過，停下來做什麼？想得出是誰家，再蓋那一間。\n\n路走久了，人在哪裡停下來，停下來做什麼，久了那裡多出什麼？誰放的，為了什麼，是一次放好，還是一年多一件？哪件舊了，哪件是今年才有的？", "先把想到的寫進 story.md：他們要什麼、去哪裡拿、哪裡始終沒有人去和為什麼。再照著放到地上，寫到有人去的地方，地圖上都看得到他怎麼去。\n\n房子和別的東西都先用素色方塊佔位置。上坡的路用 grow 走出來，用 climb 鋪（畫地的網格一起交給它，它會讓地退開），過水用 bridge，坎邊用 rough，都在 ways.mjs；每天的去處寫進 ground 的 trips。height 是腳踩的高度，說得到的地方，要真的走得過去。\n\n路走得通了，才放路邊的東西：現在只用一個小方塊，在 story.md 寫一句誰放的、為什麼在這一點。說不出來的，就先不放。\n\n再走一趟：walk.mjs 會讓人從最低的地方走到最高的地方，再走回來，說出哪裡走不到、哪條路沒有人踩、腳有沒有踩在地上。它說「想一下」的地方是在問你，不是說你錯。\n\n用 survey 從側面和正上方各拍一張，再用遊戲的鏡頭看玩家會走動的那一塊。", '一個沒讀過故事的人，只看側面和正上方那兩張，說得出誰在哪裡、每天往哪裡去、為什麼。',
    part('from-the-ground', '它來了之後'), `【一樣留下一樣】
${"先有的東西，讓人做了某件事；做久了，留下下一樣東西；下一樣又改變人怎麼走、怎麼住。山、水、田、村子、路、路邊的東西，都用這一句往下推。\n\n- 礦鎮：礦要運下山，才鋪了軌道；礦停了，孩子沿著軌道走去上學。\n- 牧場：羊每天從同一個缺口出去，缺口越磨越寬，才裝了一道門；等羊的人要坐，門邊多了一塊石頭。\n- 驛站：馬跑到這裡要換，才有水槽；等馬的人要過夜，才有第二層樓。\n- 綠洲：只有一口井，大家排隊等水；等的地方太曬，才砌了一道遮陰的牆。\n\n路也是這樣長的。人先挑緩的地方，斜斜踩出一條。太陡了，就橫著切過坡，到寬的地方折回來。雨一沖就爛、一踩就滑的那幾段，才有人搬石頭墊成階。爬累的地方留下一塊平的，放下擔子，喝口水。車上不來，另外繞一條緩的。走的人多了，常走的那段才加寬、重修。\n\n直的路也有道理，只是要有人出錢、有人要它直。那旁邊多半還留著一條好走的。\n\n想查數字的話：連爬十五到十八級，多半會有一塊平的；推車走的路，每往前一格升超過 0.12 格就吃力。這些是參考，你那裡的人怎麼走，還是你來想。"}`,
    `【這個鏡頭下】
${part('map', '這個鏡頭下')}`, kit('ground', 'street'),
    `【walk.mjs】
照你的 height 和擋路的東西走一趟，拍下沿路。用法寫在 code/walk.mjs 最上面，拍：node shot.mjs walk map-walk.png`,
    `【ways.mjs】
自己走出來的路、照著路鋪的坡和階、橋、沒人砌過的坎邊。用法寫在 code/ways.mjs 每一段的最上面。`),
  草木: () => step('什麼先長在這裡，各自挑了哪裡，為什麼？這個月份，它們正好長成什麼樣子？誰來喝水、吃草、築巢？', '讓草木和動物待在有理由的地方，老的小的都有。還沒有人來過。', '遮住別的，只看草木，也猜得出哪裡濕、哪裡乾、哪裡風大。有老樹也有小樹，有密的地方也有空的地方。一兩種動物在做牠自己的事。再擺一塊和人一樣高的灰板在旁邊拍一張：走在中間的人，會覺得每一種都是平常的大小嗎？這裡的大小都跟人比，不跟公尺比。看完把灰板拿掉。', part('origin', '好的樣子'), `【畫】\n${part('draw', '方法')}`, `【樹】\n${part('draw', '樹')}`, kit('ground', 'tree')),
  一塊: () => step('誰常碰它，多久沒人管了？從圖上看得出來嗎？', '只做派給你的這一塊，旁邊的別動。素色的替代品換成畫好的。', '這一塊站得住：看得出誰在用、哪裡舊了、哪裡剛修過，和旁邊接得上。住在這裡的人站到它旁邊，拿得動該拿得動的、跨得過該跨得過的。光和人後面才調。', part('from-the-ground', '它來了之後'), `【畫】\n${part('draw', '方法')}\n\n${part('draw', '每種東西')}\n\n${part('draw', '所有東西')}`, '【要做法就問】\nnode step.mjs 做法 房子（或石頭、樹、地面、道具、屋頂……）'),
  連起來: () => step('從這一塊走到隔壁那一塊，是慢慢變的嗎？有沒有哪一條線，真的地方不會有？現在幾月、幾點，太陽在哪一邊，誰家點燈了？空氣裡有霧或煙的話，是從哪來的？水面上看得出哪裡深、風從哪來、岸上有什麼嗎？', '把交界做順，再把整張的光收一次。動手前先把現在的圖另存一份。', '從左走到右，沒有哪一條線讓你停下來。最亮和最暗的地方，都是你要人看的地方。和動手前那份並排：原本看得見的路、水、草，都還在。', part('build', '接縫'), `【光的順序】\n${part('light', '光的順序')}`, `【收尾】\n${part('finish', '五件事')}`, kit('hours', 'finish', 'measure')),
  這一刻: () => step('就在這一刻，剛剛發生了什麼，誰正做到一半？動物呢？他們的前面、後面各有什麼，看得出遠近嗎？', '把人、動物和他們正在用的東西放進去。誰穿什麼、誰和誰是什麼關係，看 world.md。一個一個想：他剛剛做完什麼，手上做到哪裡，地上和手邊因此留下了什麼？都站好以後，用 lens 把清楚的範圍收在他們身上。', '照來歷的名單數一遍：每個人、每隻動物，都有一個鏡頭看得到，沒被樹、房子擋住，也沒被糊掉；不用說明也看得出他正在做什麼、剛剛做完什麼。拿掉人，也還看得出有人在這裡忙過。', part('life', '誰在場'), `【怎麼讓人看得懂】\n${part('life', '怎麼讓人看得懂')}`, kit('people', 'lens')),
}
const names = [...Object.keys(steps), '第一眼'], [typed, ...rest] = process.argv.slice(2), verb = /^\d+$/.test(typed ?? '') ? names[+typed] : typed
const text = rest.join(' ').trim(); let out
if (verb === '做法') {
  const words = text.split(/\s+/).filter(Boolean), score = p => words.reduce((a, w) => a + (p.title.includes(w) ? 20 : 0) + Math.min(6, p.body.split(w).length - 1), 0)
  const hit = parts.filter(p => !['from-the-ground', 'origin', 'README'].includes(p.page)).map(p => [score(p), p]).filter(h => h[0] > 2).sort((a, b) => b[0] - a[0]).slice(0, 3)
  out = hit.length ? hit.map(([, p]) => `【${p.title}】\n${plain(p.body)}`) : [`沒有專門寫「${text}」，照你推出來的自己畫。`, `有寫的：${[...new Set(parts.filter(p => ['draw', 'build', 'light', 'life', 'samples'].includes(p.page)).map(p => p.title))].join('、')}`]
}
else if (steps[verb]) {
  const n = names.indexOf(verb), before = names[n - 1], story = existsSync(file('story.md')) ? readFileSync(file('story.md'), 'utf8') : ''
  const told = story.split(/\n(?=## )/).filter(t => new RegExp(`^## *(${n - 1}(?!\\d)|${before})`).test(t)).join('\n').trim()
  out = n && !told ? [`${n} ${verb}`, `這一步要從「${n - 1} ${before}」接下去，story.md 裡還沒有「## ${n - 1} ${before}」這一節。`, `先把那一步做完，把決定寫在那一節，再回來。這塊地用不到那一步，就在那一節寫一句為什麼。`]
    : [`${n} ${verb}`, n && `【上一步寫下的】\n${told}`, ...steps[verb](), `【寫給下一步】\n在 story.md 開一節「## ${n} ${verb}」，寫下這一步決定了什麼、為什麼。下一步一打開，先看到的就是這一節。`]
}
else if (verb === '第一眼') out = [first]
else out = [typed && `沒有「${typed}」這一步。`, `每一步：${names.map((n, i) => `${i} ${n}`).join('、')}`, '看其中一步：node step.mjs 1', '問做法：node step.mjs 做法 屋頂']
console.log(out.filter(Boolean).join('\n\n'))
