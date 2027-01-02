# 示範程式：直接引用

全部是能跑的程式，放在同一個資料夾就能互相引用。`paint.mjs` 在 [怎麼畫](draw.md)，`stand.mjs` 在 [怎麼立](build.md)。用到哪一件再看哪一件。

**直接引用，不用重寫，也不用整份讀完。** 每個檔最上面寫了怎麼用。要換的只有傳進去的資料：色盤、尺寸、位置、字圖。缺什麼功能，另外寫一個檔，不要把這些檔抄一遍再改。

**你的鎮長什麼樣，由這三樣決定**：色盤和地面的顏色、每棟房子用什麼料蓋和哪裡敞開、誰站在哪裡做什麼。下面的例子用木架灰泥牆，只是其中一種：整面石牆用 `masonry`，木板屋用 `planks`，土屋用 `plaster`，草頂用 `thatch`。

`dots` 是一格幾點，畫圖和立起來要用同一個數：房子、道具、樹 24，人 36，地面 48。一格大約一個成人高，所以先想這樣東西到人的哪裡，再換成點：水罐到膝蓋下面，約 .3 格，用 24 就畫 7 點高。太小畫不清楚，就把 `dots` 調高（44、48 都可以），點數跟著加，立起來還是一樣大。

最短的用法：

```text
const C = colours({stone: '六個色', wall: '…', wood: '…', roof: '…', frame: '…', glass: '…', metal: '…', leaf: '…'})
const front = new Pic(4.5 * 24, 3 * 24)                       // 一格 24 點
masonry(front, C, 0, 60, 108, 12)                             // 石腳
timber(front, C, 0, 30, 108, 30, [0, .36, .68, 1])            // 一樓，三格
timber(front, C, 0, 0, 108, 30, [0, .36, .68, 1], {seed: 5})  // 二樓
win(front, C, 12, 38, 14, 13); door(front, C, 47, 40, 17, 32)

daylight(T, scene, [0, 0, 0])
scene.add(lay(T, 地面網格, texture(T, street(40, 24, walk)), {from: [-20, -14], size: [40, 24]}))
scene.add(house(T, C, {w: 4.5, d: 3, h: 3, rise: 1.5, front, side, cover}))
const hero = stand(T, human({...}), {dots: 36, foot: [15, 40], bounce: .6}); scene.add(hero)
const camera = gameCamera(T, [0, 0, 0], w / h)
const draw = finish(T, renderer, scene, camera, {people: [hero], ...lens(T, camera, [hero])})
draw(); console.log(JSON.stringify(measure(renderer.domElement)))
```

色盤從暗到亮，暗的偏冷、亮的偏暖。三種大面積的顏色先選好，其他往它們靠。

## pic.mjs

畫圖的底：色盤 `colours`、一張圖 `Pic`、固定亂數 `dice`、平滑雜訊 `noise`。其他檔都用它。數字一律 0 最暗。

程式：`code/pic.mjs`

## spread.mjs

把一疊圖放大、攤在一張上看。**每畫完一批就看一次，再放進場景。**

用法：`return spread(T, renderer, [牆, 門, 人], {zoom: 4})`，直接當成場景交出去拍照。

程式：`code/spread.mjs`

## wall.mjs

六種材質：石牆、灰泥、木料、木板、瓦、草頂。

用法：`masonry(圖, C, x, y, 寬, 高, {c: ['stone', 'wall'], wet: 2})`。

程式：`code/wall.mjs`

## front.mjs

房子正面的零件：窗、門、一層樓的木架牆。

用法：先 `masonry` 畫石腳，再 `timber` 一層層往上，最後放 `win` 和 `door`。

程式：`code/front.mjs`

## house.mjs

把正面圖立成有屋頂、側牆、屋簷的房子。兩種屋頂：朝前的斜面、朝前的山牆。

用法：`house(T, C, {w: 4.5, d: 3, h: 3, rise: 1.5, front: 正面圖, side: p => plaster(p, C, 0, 0, p.w, p.h), cover: p => shingles(p, C, 0, 0, p.w, p.h)})`。煙囪、棚布、招牌另外用 `stand` 加。

- `side` 和 `cover` 給的是函式，不是圖：它會拿一張空白的圖給你畫滿。
- **敞開的鋪面或工坊**：正面圖用 `front.hole(x, y, 寬, 高)` 挖開，`inside` 給一張一樣大的圖，畫架子、爐子、正在做的東西。看得到裡面在忙什麼，比招牌清楚。
- **棚**：正面只畫柱子和橫梁，`side` 不給。

程式：`code/house.mjs`

## people.mjs

人：正面、背面、側面、坐著。髮、衣、帽、手的位置、手上的東西都用資料給。

用法：`human({face: 'e', hair: '五個色', top: '五個色', skirt: '五個色', hat: 'scarf', right: [20, 22, 25, 22]})`，再 `stand(T, 圖, {dots: 36, foot: [15, 40], bounce: .6})`。坐著的人底下要放椅子。

程式：`code/people.mjs`

## street.mjs

地面：鋪石、泥、草和它們的交界。它問四件事：多常有人走（`walk`）、有沒有人鋪和修（`pave`）、草木搶回去多少（`wild`）、水常不常到（`wet`）。四件都慢慢變，交界就不會一刀切。

`walk`、`wild`、`wet` 可以從 `ground.mjs` 來，不用自己畫路。石頭、泥、草的顏色用 `rock`、`soil`、`grass` 換成你那裡的。

程式：`code/street.mjs`

## ground.mjs

**說誰常去哪裡，路自己走出來。** 人會繞過陡坡和水，會跟著舊路走，也會抄近道；沒人走的地方，草自己長回去。它也回答哪裡濕、哪裡荒，讓草木長在有理由的地方。

```text
const g = ground({from: [-24, -16], size: [48, 27], height, water, blocked, trips: [
  {from: 家門口, to: 水邊, often: 4}, {from: 倉庫, to: 山口, often: 3, cart: true}, {from: 街尾, to: 林子裡, often: 1}]})
const pic = street(48, 27, g.forStreet.walk, {pave, wild: g.forStreet.wild, wet: g.forStreet.wet})
for (const p of g.spots(20, p => p.wild > .4 && p.walk < .05)) …        // 灌木、小樹長在沒人走的地方
```

程式：`code/ground.mjs`

## slope.mjs

緩坡、土路上坡、伸進水裡的泥灘。沒有人整過的地多半是這樣。

程式：`code/slope.mjs`

## stair.mjs

石階：踏面、前緣、立面。`stairPicture` 畫圖，`stair` 立成網格。

程式：`code/stair.mjs`

## bank.mjs

陡的那一面，沿一條折線立起來，上緣垂著草。有人花力氣砌的（碼頭、擋土牆）貼 `masonry`；沒人砌過的土坎貼 `earthPicture`。緩坡和泥灘用 `slope.mjs`。

圖從坎頂往下貼，一格 24 點。所以圖要畫多高，看坎頂到水面差幾格：差 1.5 格就是 36 點，再多畫幾點泡進水裡。濕的那幾排在圖的最下面，這樣才會剛好露在水面上。

程式：`code/bank.mjs`

## tree.mjs

樹：枝幹加一團團的葉子。換四個葉色和大小就是另一種樹，也是另一個年紀。

`bush` 是灌木和矮樹叢，圖的最下面一排踩地：`stand(T, b, {dots: 24, foot: [b.w / 2, b.h - 1]})`。

程式：`code/tree.mjs`

## stage.mjs

白天的光、遊戲鏡頭，和把地面圖鋪上去的 `lay`。

程式：`code/stage.mjs`

## layers.mjs

拍「一步加一層」的圖：每樣東西記第幾步出現、第幾步消失，新加的自動變橘色。什麼時候用、每步放什麼，見[這個鎮是怎麼長出來的](origin.md)。

程式：`code/layers.mjs`

## lake.mjs

一大片平靜的水，有倒影。湖、港、大池塘用它。

用法：`const water = lake(T, renderer, scene, camera, time, {shore, from, size, level: -.6}); scene.add(water.mesh)`，每次畫之前先 `water.reflect()`。

程式：`code/lake.mjs`

## water.mjs

會流的水：溪、河、跌水。每幀把 `time.value` 往前推就會流。

程式：`code/water.mjs`

## hours.mjs

一天裡的光：給幾點，就放好那時候的太陽、天光和空氣的顏色，也告訴你水的顏色和燈該亮多少。天黑後用 `hush` 把樹和草自己的亮一起降下來。

用法：`const now = atHour(T, scene, 16.25, [0, 0, 0])`，代替 `daylight`。

程式：`code/hours.mjs`

## lens.mjs

哪裡清楚、哪裡糊：不糊、輕、強、移軸四種，加強度和鏡頭遠近。清楚的範圍照人和動物站的地方算。

用法：`finish(T, renderer, scene, camera, {people, ...lens(T, camera, people)})`。

程式：`code/lens.mjs`

## finish.mjs

最後一步。遠處模糊、輕光暈、轉成螢幕顏色，人在模糊之後單獨畫。**不要再往裡面加曲線、飽和或對比**，原因見 [整張怎麼收](finish.md)。

程式：`code/finish.mjs`

## measure.mjs

把整張畫面量一次，印出飽和、死黑、大片的暗、遠近亮度。怎麼讀見 [整張怎麼收](finish.md)。

程式：`code/measure.mjs`
