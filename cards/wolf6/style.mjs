// The match page's styles. The page is laid out by the room it is given, never by the device: every
// size rule is a container query on the card itself (container "wf"), so a phone turned over, an
// unfolded phone and a narrow desktop window each get the layout that fits. One colour per role
// (--r-*), one per mark; night swaps the same variables.
export default `
.hr-card-wolf{position:relative;container:wf/size;min-height:0}
.hr-card-wolf [hidden]{display:none!important}
.hr-card-wolf:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-card-wolf:lang(ko){word-break:keep-all}
.hr-card-wolf *:where(:not(#wf-room *,#wf-strip *,#wf-hold *,#wf-again *)){box-sizing:border-box;margin:0}
.hr-card-wolf{--bg:#c9b08a;--paper:#f1e4cc;--raise:#f9efdb;--field:#fdf6e8;--ink:#231912;--sub:#523f2d;--line:#cbb58f;--hot:#a32413;--hotbg:#a82616;--go:#27488f;--goi:#fff;--pick:#38281c;--picki:#fbf1de;--soft:#e3d0ad;--me:#f7cdbf;--focus:#1f4fc0;--hl:#ffdc55;--hll:#a87400;--src:#cddaf0;--srcl:#3b62bd; --bar0:#140d09;--bar:#261b14;--bar2:#36271c;--bar3:#483626;--bart:#fbf2e2;--bars:#d6c5ab;--barl:#5b4532;--cream:#f8e9cc;--foot:#dcc69e; --font:"PingFang TC","Hiragino Sans TC","Noto Sans TC","Noto Sans CJK TC","Microsoft JhengHei",system-ui,sans-serif}
.hr-card-wolf.night{--bg:#090d1a;--paper:#11172c;--raise:#1a2240;--field:#0d1224;--ink:#eceaf0;--sub:#b1b6cc;--line:#37415f;--hot:#ff9a86;--go:#a9c3ff;--goi:#0d1630;--pick:#e6e4ee;--picki:#0d1222;--soft:#232c4c;--me:#54281f;--focus:#8db4ff;--src:#223763;--srcl:#7f9cf0;--bar0:#070a14;--bar:#101528;--bar2:#1a213c;--bar3:#28314f;--bart:#eef0f8;--bars:#b9c0d8;--barl:#37415f;--cream:#e6e4ee;--foot:#0c1122}
.hr-card-wolf{height:100%;overflow:hidden;background:var(--bg)}
.hr-card-wolf{font:15px/1.55 var(--font);color:var(--ink);-webkit-text-size-adjust:100%}
/* Not in the lobby and the lines of community/multiplayer-lobby: a card's own rules win over a component's. */
.hr-card-wolf :is(button,input,textarea,select):where(:not(#wf-room *,#wf-strip *,#wf-hold *,#wf-again *)){font:inherit;color:inherit}
.hr-card-wolf button:where(:not(#wf-room *,#wf-strip *,#wf-hold *,#wf-again *)){border:0;background:none;padding:0;cursor:pointer;touch-action:manipulation}
.hr-card-wolf :focus-visible{outline:3px solid var(--focus);outline-offset:-3px}
.hr-card-wolf svg.i{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none}
.hr-card-wolf b,.hr-card-wolf strong{font-weight:700}
.hr-card-wolf h1{font-size:22px;line-height:1.3;font-weight:800}
.hr-card-wolf h2{font-size:16px;line-height:1.4;font-weight:700}
.hr-card-wolf .sub{color:var(--sub);font-size:15px;line-height:1.45}
.hr-card-wolf .hot{color:var(--hot);font-weight:700}
.hr-card-wolf #wf-app{position:absolute;inset:0;display:grid;grid-template:44px minmax(0,1fr) auto auto auto auto/minmax(0,1fr);grid-template-areas:"top" "stage" "status" "pad" "actions" "dock";background:var(--paper)}
/* The strip that offers to restore a match from the chat (game-barrier): the calls of this card leave out the moves, as they would tell the seats' secrets, so without a save there is nothing to restore from. */
.hr-card-wolf>.hr-game-resume--hint{display:none}
/* Friends at the table: the lobby (community/multiplayer-lobby) lies over the page in the card's own colours. */
.hr-card-wolf #wf-room{position:absolute;inset:0;z-index:32}
.hr-card-wolf :is(#wf-room,#wf-hold,#wf-again){--hr-room-bg:var(--paper);--hr-room-face:var(--raise);--hr-room-soft:var(--soft);--hr-room-line:var(--line);--hr-room-ink:var(--ink);--hr-room-sub:var(--sub);--hr-room-go:var(--go);--hr-room-on:var(--goi);--hr-room-bar:var(--bar);--hr-room-bar-ink:var(--bart);--hr-room-r:4px;--hr-room-r-btn:4px}
.hr-card-wolf #wf-room>.room{height:100%}
/* On the page before a deal, where the platform has rooms. */
.hr-card-wolf .hero>.friends{margin-left:auto;flex:none;display:inline-flex;align-items:center;gap:6px;min-height:44px;color:var(--ink)}
/* The connection line takes a row of its own under the top bar: what is beside it moves down. */
.hr-card-wolf #wf-strip{grid-row:2;grid-column:1/-1;align-self:start;z-index:21;--hr-room-soft:var(--soft);--hr-room-ink:var(--ink)}
.hr-card-wolf #wf-strip .hr-room-strip>div{height:34px;white-space:nowrap;overflow:hidden}
.hr-card-wolf #wf-app:has(#wf-strip .hr-room-strip>div) :is(#wf-stage,#wf-scene,#wf-side,#wf-tbl,#wf-sheet){margin-top:34px}
/* It lies over the bar for trouble: where it has nothing to show, a tap goes to the bar's own buttons. */
.hr-card-wolf #wf-hold{grid-area:status;z-index:1;pointer-events:none}
.hr-card-wolf #wf-hold>*>*{pointer-events:auto}
/* What was done for the player while they were away. An open panel has the room for itself. */
.hr-card-wolf #wf-app:has(#wf-sheet:not([hidden])) #wf-hold,.hr-card-wolf #wf-app:has(#wf-status:not(:empty)) #wf-hold{display:none}
.hr-card-wolf.party #wf-status{z-index:2}
.hr-card-wolf #wf-hold .hr-room-recap>section{margin:6px 10px}
/* Under the result: another match, or out. */
.hr-card-wolf .bar:has(#wf-foot){padding:0}
.hr-card-wolf #wf-foot{flex:1;max-width:760px}
.hr-card-wolf #wf-again{--hr-room-bg:var(--foot)}
/* Players name themselves, as long as they like. */
.hr-card-wolf.party .band .num{overflow:hidden;text-overflow:ellipsis;line-height:1.25}
.hr-card-wolf.party .band .t{flex:1}
.hr-card-wolf.party .rolecard .seatcall{display:inline-block;padding:2px 10px;border-radius:4px;background:var(--go);color:var(--goi);font-size:15px;font-weight:700;line-height:1.45;margin-bottom:6px}
.hr-card-wolf #wf-top .people{display:flex;align-items:center;justify-content:center;gap:4px;padding:0 12px;font-weight:700;font-variant-numeric:tabular-nums;border-left:1px solid var(--barl)}
/* The panel that stands in for a match (game-barrier) covers the whole page, its close button at the top included. */
.hr-card-wolf>.hr-game-barrier{z-index:31}
.hr-card-wolf #wf-top{grid-area:top;display:flex;background:var(--bar);color:var(--bart);z-index:30;position:relative}
.hr-card-wolf #wf-top button{min-width:44px;height:100%;display:grid;place-items:center}
.hr-card-wolf #wf-top button.title{flex:1;min-width:0;display:block;text-align:left;padding:0 4px;line-height:1.2}
.hr-card-wolf #wf-top .title b{display:block;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf #wf-top .title>span{display:block;font-size:15px;color:var(--bars);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf #wf-top .lab,.hr-card-wolf #wf-top .lab2{display:none!important}
.hr-card-wolf #wf-top .outb{font-style:normal;font-weight:700;color:#ffd9a0}
.hr-card-wolf #wf-top .stop{width:80px;display:flex!important;align-items:center;justify-content:center;gap:4px;font-size:15px;font-weight:700;border-left:1px solid var(--barl);flex:none}
.hr-card-wolf #wf-top .stop svg{fill:#ff8d7a;stroke:#ff8d7a;width:18px}
.hr-card-wolf #wf-top .stop:disabled{color:var(--bars)}
.hr-card-wolf #wf-top .stop:disabled svg{fill:none;stroke:var(--bars)}
.hr-card-wolf .vsb{display:none}
.hr-card-wolf #wf-scene{display:none;grid-area:scene}
.hr-card-wolf #wf-tbl{display:none}
.hr-card-wolf #wf-side{display:none;grid-area:side;overflow:auto;background:var(--raise);overscroll-behavior:contain}
.hr-card-wolf #wf-stage{grid-area:stage;overflow:auto;overscroll-behavior:contain;position:relative}
.hr-card-wolf #wf-status{grid-area:status}
.hr-card-wolf #wf-actions{grid-area:actions}
.hr-card-wolf #wf-dock{grid-area:dock}
.hr-card-wolf .band{position:relative;height:84px;display:flex;overflow:hidden;background:var(--bar);color:#fff}
.hr-card-wolf .band .who{flex:1;min-width:0;display:flex;background:color-mix(in srgb,var(--c) 52%,#0c0d14)}
.hr-card-wolf .band .pic{width:96px;flex:none;background-size:cover;background-position:50% 17%;-webkit-mask-image:linear-gradient(90deg,#000 72%,transparent)}
.hr-card-wolf .band .t{min-width:0;padding:7px 10px 4px 0;align-self:center}
.hr-card-wolf .band .num{font-size:24px;font-weight:800;line-height:1.05;white-space:nowrap}
.hr-card-wolf .band .num small{font-size:15px;font-weight:600;margin-left:3px}
.hr-card-wolf .tags{display:flex;flex-wrap:wrap;gap:3px 4px;margin-top:5px}
.hr-card-wolf .band .tags{max-height:42px;overflow:hidden}
.hr-card-wolf .tag{font-size:15px;line-height:21px;padding:0 6px;border-radius:3px;background:#0009;color:#fff;white-space:nowrap}
.hr-card-wolf .tag.h{background:var(--cream);color:#9c1f10;font-weight:700}
.hr-card-wolf .band .who:not(:last-child) .t{padding-right:28px}
.hr-card-wolf .band .vs{width:118px;flex:none;margin-left:-22px;position:relative;background:#d8432f;clip-path:polygon(24px 0,100% 0,100% 100%,0 100%);text-align:left}
.hr-card-wolf .band .vs i{position:absolute;inset:0;background-size:cover;background-position:50% 17%;clip-path:polygon(28px 0,100% 0,100% 100%,4px 100%)}
.hr-card-wolf .band .vs span{position:absolute;right:0;bottom:0;left:0;padding:16px 6px 4px;text-align:right;font-size:15px;font-weight:700;line-height:1.2;color:#fff;background:linear-gradient(transparent,#000c 40%);z-index:1}
.hr-card-wolf .out .pic,.hr-card-wolf .gray,.hr-card-wolf .gone>i{filter:grayscale(1) brightness(.8)}
.hr-card-wolf .speech{padding:12px 16px 8px;font-size:17px;line-height:1.78;max-width:38em;margin:0 auto}
.hr-card-wolf .speech p{margin-bottom:.62em;text-wrap:pretty;overflow-wrap:anywhere}
.hr-card-wolf .ref{white-space:nowrap;font-weight:700;border-bottom:2px solid color-mix(in srgb,var(--ink) 35%,transparent);line-height:1.3;font-size:inherit}
.hr-card-wolf .src{text-align:left;display:inline;font-size:inherit;line-height:inherit;background:var(--src);border-bottom:2px solid var(--srcl)}
.hr-card-wolf .src svg{width:15px;height:15px;vertical-align:-2px;margin-left:2px}
.hr-card-wolf .ref .m{margin-left:2px;vertical-align:.08em;width:19px;height:19px;font-size:14px}
.hr-card-wolf .r-w{color:#9c1f10;border-color:#9c1f10}
.hr-card-wolf .r-s{color:#704a00;border-color:#704a00}
.hr-card-wolf .r-g{color:#0f5c44;border-color:#0f5c44}
.hr-card-wolf .r-k{color:#2b4fa8;border-color:#2b4fa8}
.hr-card-wolf.night .r-w{color:#ff9a86}
.hr-card-wolf.night .r-s{color:#f0c060}
.hr-card-wolf.night .r-g{color:#7fd6b6}
.hr-card-wolf.night .r-k{color:#9db8ff}
.hr-card-wolf .nb{white-space:nowrap}
.hr-card-wolf .s{cursor:pointer}
.hr-card-wolf .s.kb{outline:2px solid var(--focus)}
.hr-card-wolf .hl,.hr-card-wolf .s.hl{background:var(--hl);color:#231912;border-bottom:3px solid var(--hll);-webkit-box-decoration-break:clone;box-decoration-break:clone}
.hr-card-wolf .s.hl .ref{color:inherit}
.hr-card-wolf .speech:focus-visible{outline-offset:-3px}
.hr-card-wolf .atme{background:var(--me);-webkit-box-decoration-break:clone;box-decoration-break:clone}
.hr-card-wolf .meflag{font-size:15px;color:var(--hot);font-weight:700;min-height:44px;margin:-12px 0 -2px;display:flex;align-items:center;gap:4px;text-decoration:underline;text-underline-offset:3px;line-height:1.2;background:var(--paper)}
.hr-card-wolf .meflag svg{width:18px;height:18px}
.hr-card-wolf .meflag.on{position:sticky;top:0;z-index:2;width:100%}
.hr-card-wolf .atme.at{outline:3px solid var(--hot);outline-offset:1px}
.hr-card-wolf .after{border-top:1px solid var(--line);margin:4px auto 0;padding:12px 16px 18px;max-width:46em}
.hr-card-wolf .after h2{font-size:15px}
.hr-card-wolf .row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.hr-card-wolf .btn{min-height:44px;min-width:44px;padding:8px 14px;border-radius:6px;background:var(--soft);font-weight:600;line-height:1.25;display:inline-flex;align-items:center;justify-content:center;gap:6px;text-align:center}
.hr-card-wolf .btn.go{background:var(--go);color:var(--goi)}
.hr-card-wolf .btn.danger{background:var(--hotbg);color:#fff}
.hr-card-wolf.party .btn.stop{background:var(--bar);color:var(--bart);border:1px solid var(--barl);font-weight:700}
.hr-card-wolf.party .btn.stop svg{fill:#ff8d7a;stroke:#ff8d7a;width:18px;height:18px}
.hr-card-wolf .btn:disabled{opacity:1;background:var(--soft);color:var(--sub);cursor:not-allowed}
.hr-card-wolf .marks{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:8px 0}
.hr-card-wolf .mk{min-height:44px;border-radius:6px;background:var(--soft);font-weight:600;display:flex;align-items:center;justify-content:center;gap:5px;font-size:15px}
.hr-card-wolf .m{display:inline-grid;place-items:center;min-width:18px;height:18px;border-radius:3px;font-size:13px;font-weight:700;line-height:1;color:#fff;flex:none}
.hr-card-wolf .m.g{background:#14694f}
.hr-card-wolf .m.s{background:#7c5200}
.hr-card-wolf .m.w{background:#9c1f10}
.hr-card-wolf .m.k{background:#2b4fa8}
.hr-card-wolf .mk[aria-pressed=true]{outline:3px solid var(--ink);outline-offset:-3px}
.hr-card-wolf .says{list-style:none;padding:0}
.hr-card-wolf .says li{border-bottom:1px solid var(--line)}
.hr-card-wolf .says button{display:grid;grid-template-columns:40px 1fr;gap:10px;text-align:left;width:100%;padding:8px 0;min-height:44px;font-size:15px;line-height:1.55;align-items:start}
.hr-card-wolf .face{width:40px;height:40px;border-radius:4px;background-size:165%;background-position:50% 21%;background-color:#333;position:relative;display:block;flex:none}
.hr-card-wolf .face em{position:absolute;left:0;bottom:0;background:#0d0f1a;color:#fff;font:700 13px/16px var(--font);padding:0 4px;border-radius:0 3px 0 0}
.hr-card-wolf #wf-dock.sm{grid-template-columns:minmax(0,1fr) 46px 74px;grid-auto-rows:50px}
.hr-card-wolf #wf-dock.sm .next{grid-area:1/3}
.hr-card-wolf .strip{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));background:var(--bar);color:#fff;height:50px}
.hr-card-wolf .sn{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:5px;gap:1px;position:relative}
.hr-card-wolf .sn b{font-size:15px;line-height:20px;letter-spacing:-.04em}
.hr-card-wolf .sn .m,.hr-card-wolf .sn svg{width:16px;min-width:16px;height:17px;font-size:13px}
.hr-card-wolf .sn svg{fill:#ffd76a;stroke:#ffd76a}
.hr-card-wolf .sn.now{background:var(--cream);color:#1c140e}
.hr-card-wolf .sn.dead b{color:var(--bars);text-decoration:line-through;text-decoration-thickness:2px}
.hr-card-wolf .m.p{background:#6d1420;box-shadow:0 0 0 1.5px #fff}
.hr-card-wolf .m.p.pg{background:#14694f}
.hr-card-wolf .m.me{background:var(--cream);color:#1c140e}
.hr-card-wolf .sn.now .m.me{background:#14161f;color:#fff}
.hr-card-wolf .key{background:var(--bar2);color:#fff;font-size:15px;font-weight:600;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.1;gap:2px}
.hr-card-wolf .key svg{width:20px;height:20px}
.hr-card-wolf #wf-dock{display:grid;grid-template-columns:repeat(6,minmax(44px,1fr)) minmax(56px,1.15fr);grid-auto-rows:44px;gap:1px;background:var(--bar0);padding-top:1px}
.hr-card-wolf #wf-dock:empty{display:none}
.hr-card-wolf .seat{position:relative;overflow:hidden;background:#222;color:#fff}
.hr-card-wolf .seat .f{position:absolute;inset:0;background-size:135%;background-position:50% 24%}
.hr-card-wolf .seat .n{position:absolute;left:0;bottom:0;font-size:13px;font-weight:800;line-height:17px;padding:0 5px;background:#0c0d14ee;border-radius:0 4px 0 0;display:flex;align-items:center;gap:2px}
.hr-card-wolf .seat .n svg{width:12px;height:12px;fill:#ffd76a;stroke:#ffd76a}
.hr-card-wolf .seat .p{position:absolute;right:0;top:0;font-size:13px;font-weight:700;line-height:16px;padding:0 4px;background:#b02817;border-radius:0 0 0 4px}
.hr-card-wolf .seat .tl{position:absolute;left:0;top:0;display:flex}
.hr-card-wolf .seat .cl.pv,.hr-card-wolf .seat .lbl u.pv{background:#6d1420;color:#fff}
.hr-card-wolf .seat.dead .tl{z-index:1}
.hr-card-wolf .next.ff{background:var(--soft);color:var(--ink)}
.hr-card-wolf .seat .cl{font-size:13px;font-weight:700;line-height:16px;padding:0 3px;background:#fff;color:#1a1c28;border-radius:0 0 4px 0}
.hr-card-wolf .seat .m{position:absolute;right:0;bottom:0;border-radius:4px 0 0 0;height:17px}
.hr-card-wolf .seat .lbl{display:none}
.hr-card-wolf .seat.now{outline:3px solid var(--cream);outline-offset:-3px;z-index:1}
.hr-card-wolf .seat.now .n{background:var(--cream);color:#1a1c28;padding-left:7px}
.hr-card-wolf .seat.dead .f{filter:grayscale(1) brightness(.42)}
.hr-card-wolf .seat.dead::after{content:"";position:absolute;inset:0;background:linear-gradient(to top right,transparent 48.5%,#cfd2de 48.5% 51.5%,transparent 51.5%)}
.hr-card-wolf .seat.dead .n,.hr-card-wolf .seat.dead .m,.hr-card-wolf .seat.dead .lbl{z-index:1}
.hr-card-wolf .next{grid-column:7;grid-row:1/3;background:var(--go);color:var(--goi);font-size:15px;font-weight:700;line-height:1.2;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:3px 2px;text-align:center}
.hr-card-wolf .next svg{width:18px;height:18px}
.hr-card-wolf .next small{font-size:15px;font-weight:600}
.hr-card-wolf .next>span{text-wrap:balance}
.hr-card-wolf .next.wait{background:var(--bar3);color:var(--bart)}
.hr-card-wolf .next.fix,.hr-card-wolf .btn.fix{background:#ffc75a;color:#2a1c00}
.hr-card-wolf #wf-actions:empty,.hr-card-wolf #wf-status:empty{display:none}
.hr-card-wolf #wf-actions{display:flex;gap:8px;padding:6px 10px;background:var(--foot);border-top:1px solid var(--line)}
.hr-card-wolf #wf-actions .btn{flex:1}
.hr-card-wolf #wf-actions .btn.go,.hr-card-wolf #wf-actions .btn.danger{flex:2}
.hr-card-wolf #wf-actions .rd{display:none}
.hr-card-wolf #wf-status>div{background:#2a2316;color:#fff4dc;padding:4px 8px 5px 12px;border-top:3px solid #ffc75a;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 8px;align-items:center}
.hr-card-wolf #wf-status .info{background:#20273f;border-color:#7f9cf0;color:#eef1fb}
.hr-card-wolf #wf-status .msg{font-size:15px;line-height:20px}
.hr-card-wolf #wf-status .msg b{display:block}
.hr-card-wolf #wf-status .more1{position:relative;font-weight:700;text-decoration:underline;text-underline-offset:3px;padding:0 6px;font-size:15px}
.hr-card-wolf #wf-status .more1::after{content:"";position:absolute;inset:-16px -8px -10px}
.hr-card-wolf #wf-status .bs{display:flex;gap:6px}
.hr-card-wolf #wf-status .bs button{min-height:44px;min-width:44px;padding:0 10px;border-radius:5px;background:#ffffff26;font-weight:700;font-size:15px;line-height:1.2}
.hr-card-wolf #wf-status .bs button.p{background:#ffc75a;color:#2a1c00}
.hr-card-wolf #wf-status .info .bs button.p{background:#e8eaf4;color:#14161f}
.hr-card-wolf #wf-status .more{grid-column:1/-1;font-size:15px;line-height:1.5;border-top:1px solid #fff3;padding-top:6px;max-height:150px;overflow:auto}
.hr-card-wolf #wf-status .more .bs{margin-top:6px;flex-wrap:wrap}
.hr-card-wolf #wf-sheet{grid-area:stage;min-height:0;background:var(--raise);z-index:20;overflow:auto;overscroll-behavior:contain}
.hr-card-wolf #wf-sheet[hidden]{display:none}
.hr-card-wolf .ph{position:sticky;top:0;z-index:3;display:flex;align-items:center;gap:10px;background:var(--raise);border-bottom:1px solid var(--line);padding:4px 0 4px 12px;min-height:52px}
.hr-card-wolf .ph .tt{overflow:hidden}
.hr-card-wolf .nw{flex-wrap:nowrap!important}
.hr-card-wolf .full{font-size:17px;line-height:1.75}
.hr-card-wolf .cl1{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.hr-card-wolf .says .wx{display:flex}
.hr-card-wolf .says .wx>button:first-child{flex:1}
.hr-card-wolf .says .x{width:44px!important;display:grid!important;place-items:center;padding:0!important;grid-template-columns:none!important}
.hr-card-wolf .says .x svg{width:18px}
.hr-card-wolf .sg{position:sticky;top:0;z-index:4;display:flex;background:var(--bar2);color:var(--bars)}
.hr-card-wolf .sg button{flex:1;min-height:44px;font-weight:700;border-bottom:3px solid transparent}
.hr-card-wolf .sg button[aria-selected=true]{background:var(--raise);color:var(--ink)}
.hr-card-wolf #wf-side .ph{top:44px}
.hr-card-wolf .sb{justify-content:space-between!important}
.hr-card-wolf .quiet{color:var(--sub);justify-self:start}
.hr-card-wolf .note{padding:0 12px 6px;line-height:1.4}
.hr-card-wolf .wb{display:grid;gap:18px;padding-top:12px}
.hr-card-wolf .gg{display:grid;grid-template-columns:repeat(auto-fill,minmax(50px,1fr));gap:6px}
.hr-card-wolf .gc{display:grid;justify-items:center;gap:2px;padding:5px 2px 3px;border-radius:6px;background:var(--soft);min-height:68px;font-weight:700;line-height:1.3}
.hr-card-wolf .gc[aria-pressed=true]{background:var(--pick);color:var(--picki)}
.hr-card-wolf .gl{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:8px}
.hr-card-wolf .gr{display:grid;justify-items:center;font-size:15px}
.hr-card-wolf .gr small{font-size:15px}
.hr-card-wolf .ph .tt{flex:1;min-width:0;line-height:1.3}
.hr-card-wolf .ph .tt b{font-size:17px}
.hr-card-wolf .ph .tt .sub{display:block}
.hr-card-wolf .ph .x{width:48px;height:44px;display:grid;place-items:center}
.hr-card-wolf .pb{padding:10px 14px 24px}
.hr-card-wolf .cue{background:var(--me);padding:6px 14px;font-size:15px;font-weight:600}
.hr-card-wolf .tabs{display:flex;border-bottom:1px solid var(--line);margin:6px 0 4px}
.hr-card-wolf .tabs button{flex:1;min-height:44px;font-weight:600;color:var(--sub);border-bottom:3px solid transparent;padding:4px}
.hr-card-wolf .tabs button[aria-selected=true]{color:var(--ink);border-color:var(--ink)}
.hr-card-wolf .inp{width:100%;min-height:44px;border:1px solid color-mix(in srgb,var(--sub) 75%,transparent);border-radius:6px;background:var(--field);padding:8px 10px;font-size:16px}
.hr-card-wolf .ent{padding:9px 0;border-bottom:1px solid var(--line)}
.hr-card-wolf .ent .hd{font-size:15px;color:var(--sub);font-weight:600;margin-bottom:2px}
.hr-card-wolf .ent p{font-size:15px;line-height:1.65}
.hr-card-wolf .clip{display:-webkit-box;-webkit-line-clamp:4;-webkit-box-orient:vertical;overflow:hidden}
.hr-card-wolf .lk{min-height:44px;min-width:44px;font-weight:700;text-decoration:underline;text-underline-offset:3px;font-size:15px}
.hr-card-wolf .ent .tag,.hr-card-wolf .pb .tag,.hr-card-wolf .wrap .tag{background:var(--soft);color:var(--ink)}
.hr-card-wolf .ent .tag.h,.hr-card-wolf .pb .tag.h,.hr-card-wolf .wrap .tag.h{background:var(--hotbg);color:#fff}
.hr-card-wolf mark{background:var(--hl);color:#231912}
.hr-card-wolf .tw{overflow-x:auto;margin-top:8px}
.hr-card-wolf table{border-collapse:collapse;width:100%;font-size:15px}
.hr-card-wolf th{font-size:15px;color:var(--sub);font-weight:600;padding:3px 4px;text-align:center;line-height:1.2;white-space:nowrap}
.hr-card-wolf td{border-top:1px solid var(--line);height:48px;padding:2px 3px;text-align:center;line-height:1.25}
.hr-card-wolf .dl{border-left:1px solid var(--line)}
.hr-card-wolf td:first-child,.hr-card-wolf th:first-child{text-align:left;position:sticky;left:0;background:var(--raise);z-index:1}
.hr-card-wolf td:first-child button{display:flex;align-items:center;min-width:44px}
.hr-card-wolf td:nth-child(3){min-width:52px;border-right:1px solid var(--line)}
.hr-card-wolf td:nth-child(2){min-width:34px}
.hr-card-wolf q{quotes:'「' '」'}
.hr-card-wolf:lang(en) q{quotes:'“' '”'}
.hr-card-wolf .lgd{display:flex;flex-wrap:wrap;gap:2px 16px;color:var(--sub);padding-top:4px}
.hr-card-wolf .lgd b{color:var(--ink);margin-right:4px}
.hr-card-wolf tbody tr{cursor:pointer}
.hr-card-wolf tr.now td{background:var(--soft)}
.hr-card-wolf tr.dead .face{filter:grayscale(1) brightness(.8)}
.hr-card-wolf tr button{min-height:44px;min-width:44px;text-align:left}
.hr-card-wolf .cq{text-decoration:underline;text-underline-offset:3px;font-weight:600;text-align:center!important}
.hr-card-wolf .tn{display:inline-flex;align-items:center;gap:1px;font-weight:700;padding:0 2px}
.hr-card-wolf .tn i{font-style:normal;font-size:13px;border:1px solid;border-radius:3px;line-height:16px;width:17px;text-align:center}
.hr-card-wolf .tn+.tn{margin-top:2px}
.hr-card-wolf .list button{display:flex;width:100%;gap:12px;align-items:center;min-height:52px;border-bottom:1px solid var(--line);text-align:left;font-weight:600}
.hr-card-wolf .list button .sub{display:block;font-weight:400}
.hr-card-wolf .hero{height:112px;background-size:cover;background-position:50% 40%;color:#fff;display:flex;align-items:flex-end;padding:10px 16px;position:relative}
.hr-card-wolf .hero::before{content:"";position:absolute;inset:0;background:linear-gradient(#0a0c1622,#0a0c16d9)}
.hr-card-wolf .hero>*{position:relative;z-index:1}
/* A role card is upright: filling a wide strip with it leaves only a sliver. It is sized by the strip's height, so the face (195 to 345 of its 600) fits whole. */
.hr-card-wolf .hero.card{background:linear-gradient(#0a0c1666,#0a0c16b3),var(--n) 50% 40%/cover!important;overflow:hidden}
.hr-card-wolf .hero.card::before{content:"";display:block;z-index:0;inset:0 auto 0 42%;aspect-ratio:464/150;background:var(--b) 0 43.3%/auto 400% no-repeat;-webkit-mask:linear-gradient(90deg,#0000 17%,#000 27%,#000 48%,#0000 82%);mask:linear-gradient(90deg,#0000 17%,#000 27%,#000 48%,#0000 82%)}
.hr-card-wolf .wrap{padding:14px 16px 20px;max-width:46em;margin:0 auto;display:grid;gap:14px}
.hr-card-wolf .wrap>*{min-width:0}
.hr-card-wolf .nb{white-space:nowrap}
.hr-card-wolf .dots{display:inline-flex;gap:.18em;margin-left:.3em;vertical-align:.12em}
.hr-card-wolf .dots i{width:.24em;height:.24em;border-radius:50%;background:currentColor}
.hr-card-wolf.halted .dots{display:none}
@media(prefers-reduced-motion:no-preference){
.hr-card-wolf .dots i,.hr-card-wolf.still .dots i{animation:wf-dots 1.5s ease-in-out infinite!important}
.hr-card-wolf .dots i:nth-child(2){animation-delay:.2s!important}
.hr-card-wolf .dots i:nth-child(3){animation-delay:.4s!important}
}
.hr-card-wolf .nord{display:flex;flex-wrap:wrap;gap:6px;list-style:none;margin:0;padding:0;font-size:15px;line-height:1.3}
.hr-card-wolf .nord li{display:flex;align-items:center;padding:4px 10px;border:1.5px solid var(--line);border-radius:6px}
.hr-card-wolf .nord .did{opacity:.55}
.hr-card-wolf .nord .did b::after{content:" ✓"}
.hr-card-wolf .nord .on{border-color:var(--ink);background:var(--soft)}
.hr-card-wolf .nord .nxt{border-style:dashed;border-color:var(--sub)}
.hr-card-wolf .pips{display:flex;gap:4px;flex-wrap:wrap}
.hr-card-wolf .pips i{height:12px;flex:1;min-width:12px;border-radius:2px;border:1.5px solid var(--sub)}
.hr-card-wolf .pips i.on{background:var(--ink);border-color:var(--ink)}
.hr-card-wolf .prompt{padding:8px 12px 6px;display:flex;align-items:center;gap:8px;justify-content:space-between}
.hr-card-wolf .prompt h1{font-size:18px}
.hr-card-wolf .grid{display:grid;grid-template-columns:repeat(var(--gc),minmax(0,1fr));gap:5px;padding:0 10px}
.hr-card-wolf .cand{position:relative;height:clamp(76px,calc((100cqh - var(--u,246px))/var(--gr)),170px);border-radius:6px;overflow:hidden;background:#222;color:#fff;text-align:left}
.hr-card-wolf .cand .f{position:absolute;inset:0;background-size:cover;background-position:50% 18%}
.hr-card-wolf .cand .b{position:absolute;inset:auto 0 0;padding:16px 3px 4px 4px;background:linear-gradient(transparent,#0a0c16e8 38%);font-size:15px;line-height:1.25}
.hr-card-wolf .cand .b span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:-.05em}
.hr-card-wolf .cand .b b{font-size:15px;letter-spacing:-.02em;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf .cand .p{display:inline-block;font-style:normal;background:#b02817;font-size:15px;line-height:19px;font-weight:700;padding:0 4px;border-radius:3px;margin-top:1px;letter-spacing:-.03em;white-space:nowrap}
.hr-card-wolf .cand .m{position:absolute;left:4px;top:4px}
.hr-card-wolf .cand[aria-pressed=true]{outline:4px solid var(--ink);outline-offset:-1px}
.hr-card-wolf .cand[aria-pressed=true] .m{top:28px}
.hr-card-wolf .cand[aria-pressed=true]::after{content:attr(data-on);position:absolute;left:0;top:0;background:var(--cream);color:#14161f;font-weight:800;font-size:15px;line-height:22px;padding:0 8px;border-radius:0 0 6px 0}
.hr-card-wolf .cand:disabled{cursor:not-allowed}
.hr-card-wolf .cand:disabled .f{filter:grayscale(1) brightness(.4)}
.hr-card-wolf .cand .no{position:absolute;left:5px;top:5px;font-size:15px;font-weight:700}
.hr-card-wolf .sel{margin:8px 10px;padding:8px 10px;background:var(--soft);border-radius:6px;display:flex;gap:10px;align-items:center;font-size:15px;line-height:1.4}
.hr-card-wolf .sel .btn{background:var(--field)}
.hr-card-wolf .myhl{padding:2px 12px 10px}
.hr-card-wolf .myhl h2{font-size:15px}
.hr-card-wolf .sayw{padding:8px 10px;display:grid;gap:6px}
.hr-card-wolf .sayw .row{flex-wrap:nowrap}
.hr-card-wolf .sayw .btn{flex:1}
.hr-card-wolf .btn[aria-pressed=true]{outline:3px solid var(--ink);outline-offset:-3px}
.hr-card-wolf .sel>div{flex:1;min-width:0}
.hr-card-wolf .pack{margin:0 10px 6px;font-size:15px;line-height:1.4;display:grid;gap:3px}
.hr-card-wolf .pack div{display:flex;gap:6px;align-items:flex-start}
.hr-card-wolf .pack b{white-space:nowrap}
.hr-card-wolf .hs{position:relative;flex:none;min-width:0}
.hr-card-wolf .hr{position:absolute;right:0;top:0;bottom:0;width:44px;display:grid;place-items:center;color:var(--ink)}
.hr-card-wolf .hr.l{right:auto;left:0}
.hr-card-wolf .hr[hidden]{display:none}
.hr-card-wolf .hr svg{box-shadow:0 0 0 3px var(--raise);width:26px;height:26px;padding:3px;border-radius:50%;background:var(--ink);stroke:var(--paper);stroke-width:2.6}
.hr-card-wolf .qc b svg{width:16px;height:16px;vertical-align:-3px;margin-right:2px}
.hr-card-wolf .chips{display:flex;gap:6px;overflow-x:auto;flex:none;scrollbar-width:none}
.hr-card-wolf .chips .btn{flex:none;white-space:nowrap;font-size:15px;padding:6px 12px}
.hr-card-wolf .qc{flex:none;width:230px;height:50px;text-align:left;background:var(--hl);color:#231912;border-radius:6px;padding:3px 10px;line-height:21px;overflow:hidden}
.hr-card-wolf .qc b,.hr-card-wolf .qc span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf .tally{display:flex;gap:12px;padding:10px 0;border-bottom:1px solid var(--line);align-items:flex-start}
.hr-card-wolf .tally .big{width:84px;height:104px;border-radius:6px;background-size:cover;background-position:50% 18%;flex:none}
.hr-card-wolf .tally.sm .big{width:52px;height:56px}
.hr-card-wolf .faces{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.hr-card-wolf .faces .face{animation:wf-land .3s both;animation-delay:calc(var(--k)*70ms)}
@keyframes wf-dots{0%,60%,100%{opacity:.3}30%{opacity:1}}
@keyframes wf-land{from{transform:translateY(-14px);opacity:0}}
@keyframes wf-come{from{transform:translateX(-18px);opacity:0}}
.hr-card-wolf .band .pic,.hr-card-wolf #wf-scene .art{animation:wf-come .28s ease-out both}
.hr-card-wolf .depart{display:flex;gap:4px;height:min(46cqh,330px)}
.hr-card-wolf .depart div{flex:1;position:relative}
.hr-card-wolf .depart i{position:absolute;inset:0;background-size:cover;background-position:50% 15%}
.hr-card-wolf .depart span{position:absolute;inset:auto 0 0;color:#fff;padding:44px 14px 10px;background:linear-gradient(transparent,#0a0c16d9 45%,#0a0c16f0);font-weight:800;font-size:24px;line-height:1.25}
.hr-card-wolf .depart small{display:block;font-size:15px;font-weight:600}
.hr-card-wolf .chain{font-size:15px;padding:7px 16px;background:var(--soft);line-height:1.45}
.hr-card-wolf .chain b{color:var(--ink)}
.hr-card-wolf .seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:1px;background:var(--line);border-radius:6px;overflow:hidden}
.hr-card-wolf .seg button{min-height:44px;background:var(--field);font-weight:600;font-size:15px;padding:2px}
.hr-card-wolf .seg button[aria-pressed=true],.hr-card-wolf .btn.on{background:var(--pick);color:var(--picki)}
.hr-card-wolf .fld{display:grid;gap:6px}
.hr-card-wolf .fld>b{font-size:15px}
.hr-card-wolf .two>.fld+.fld{margin-top:14px}
.hr-card-wolf .toroles{align-self:flex-start}
.hr-card-wolf #wf-roles{outline:none;scroll-margin-top:12px;margin-top:18px}
.hr-card-wolf .rolecard{display:flex;gap:14px;align-items:flex-start}
.hr-card-wolf .rolecard>img{width:132px;border-radius:8px;flex:none}
.hr-card-wolf .mates{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px}
.hr-card-wolf .mates span{display:flex;align-items:center;gap:8px;min-width:0}
.hr-card-wolf .mates b{font-size:15px;font-weight:600;overflow-wrap:anywhere}
.hr-card-wolf .mates .face{flex:none}
.hr-card-wolf .wide #wf-stage{grid-row:2/7;display:flex;flex-direction:column}
.hr-card-wolf .wide #wf-stage>*{flex:none}
.hr-card-wolf .wide #wf-stage>.wrap{width:100%}
.hr-card-wolf .bar{margin-top:auto;position:sticky;bottom:0;display:flex;gap:8px;padding:8px 12px;background:var(--foot);border-top:1px solid var(--line);justify-content:center;z-index:2}
.hr-card-wolf .bar .btn{flex:1;max-width:340px}
.hr-card-wolf .locked{position:absolute;inset:44px 0 0;background:#10131fe8;color:#fff;z-index:25;display:grid;place-items:safe center;overflow:auto;padding:20px}
.hr-card-wolf .locked div{max-width:30em;display:grid;gap:12px;background:var(--raise);color:var(--ink);padding:22px;border-radius:8px}
.hr-card-wolf #wf-top .title.halt{display:flex;align-items:center;align-self:stretch;margin-left:12px;color:var(--bars)}
.hr-card-wolf .locked .btn{justify-self:start}
.hr-card-wolf .locked .code{font-size:13px;opacity:.75}
.hr-card-wolf #wf-say{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
@container wf (max-width:599px) and (max-height:620px){
.hr-card-wolf .band{height:54px}
.hr-card-wolf .band .pic{width:78px}
.hr-card-wolf .band .t{padding-block:1px}
.hr-card-wolf .band .num{font-size:21px;line-height:1.15}
.hr-card-wolf .band .tags{margin-top:2px;max-height:21px}
.hr-card-wolf .band .cap1{width:74px}
}
@container wf (max-width:380px){
.hr-card-wolf .ph{gap:8px}
.hr-card-wolf .prompt h1{font-size:17px}
}
@container wf (min-width:381px) and (min-height:700px) and (max-width:599px){
.hr-card-wolf .band{height:104px}
.hr-card-wolf .band .pic{width:124px}
.hr-card-wolf .band .num{font-size:28px}
}
@container wf (min-width:600px) and (max-height:449px){
.hr-card-wolf #wf-app{grid-template:44px minmax(0,1fr) auto auto auto/minmax(0,1fr) auto;grid-template-areas:"top top" "stage dock" "status dock" "pad dock" "actions dock"}
.hr-card-wolf .wide{grid-template-columns:minmax(0,1fr) 0!important}
.hr-card-wolf #wf-dock{grid-template-columns:repeat(2,52px) 76px;grid-template-rows:repeat(var(--lr),minmax(44px,1fr));width:182px;align-content:stretch}
.hr-card-wolf .next{grid-column:3;grid-row:1/-1}
.hr-card-wolf .dw .next{grid-row:1/4}
.hr-card-wolf .dw .next.ff{grid-row:4/-1}
.hr-card-wolf .band{height:62px}
.hr-card-wolf .band .pic{width:90px}
.hr-card-wolf .band .t{display:flex;gap:10px;align-items:center}
.hr-card-wolf .tags{margin:0}
.hr-card-wolf .grid{grid-template-columns:repeat(max(var(--gc),6),1fr)}
.hr-card-wolf .cand{height:76px}
.hr-card-wolf .cand .b span{display:none}
.hr-card-wolf .cand[aria-pressed=true] .m{display:none}
.hr-card-wolf .cand .b{padding-top:6px}
.hr-card-wolf .prompt{padding:3px 12px}
.hr-card-wolf .sel{margin:5px 10px;padding:4px 10px}
.hr-card-wolf .depart{height:190px}
.hr-card-wolf .hero{height:70px}
}
@container wf (min-width:600px) and (max-width:1099px) and (min-height:450px){
.hr-card-wolf #wf-app{grid-template:48px minmax(0,1fr) auto auto minmax(0,300px) auto auto/minmax(0,1fr);grid-template-areas:"top" "stage" "status" "pad" "side" "actions" "dock"}
.hr-card-wolf .wide{grid-template-rows:48px minmax(0,1fr) 0 0 0 0 0!important}
.hr-card-wolf #wf-side{display:block;border-top:2px solid var(--ink)}
.hr-card-wolf #wf-dock{grid-template-columns:repeat(var(--tc),minmax(0,1fr)) minmax(110px,1fr)!important}
.hr-card-wolf .next{grid-column:-2;grid-row:1/-1}
.hr-card-wolf #wf-dock{grid-template-rows:repeat(var(--tr,2),64px)}
.hr-card-wolf .dw .next{grid-row:1}
.hr-card-wolf .dw .next.ff{grid-row:2}
.hr-card-wolf.v-pick #wf-app{grid-template-rows:48px auto auto auto minmax(0,1fr) auto auto}
.hr-card-wolf .locked{top:48px}
.hr-card-wolf #wf-dock{grid-auto-rows:64px}
.hr-card-wolf .seat .f{background-size:100%;background-position:50% 22%}
.hr-card-wolf .seat .n{font-size:16px;line-height:22px}
.hr-card-wolf .seat .p,.hr-card-wolf .seat .cl{font-size:15px;line-height:19px}
.hr-card-wolf .band{height:150px}
.hr-card-wolf .band .pic{width:200px}
.hr-card-wolf .band .num{font-size:38px}
.hr-card-wolf .band .num small{font-size:20px}
.hr-card-wolf .band .vs{width:220px}
.hr-card-wolf .tag{font-size:16px;line-height:24px}
.hr-card-wolf .speech{font-size:19px;padding:18px 32px 8px;max-width:none}
.hr-card-wolf .after{padding-inline:32px;max-width:none}
.hr-card-wolf .cand{height:150px}
.hr-card-wolf .sel{display:none}
.hr-card-wolf.v-pick #wf-stage{padding-bottom:12px}
.hr-card-wolf .myhl{display:none}
.hr-card-wolf .grid{grid-template-columns:repeat(max(var(--gc),var(--gd)),1fr);padding-inline:20px}
.hr-card-wolf .next{font-size:17px}
.hr-card-wolf .next small{font-size:15px}
}
@container wf (min-width:1100px) and (min-height:450px){
.hr-card-wolf #wf-app{grid-template:52px minmax(0,1fr) auto auto auto 88px/clamp(230px,20cqw,380px) minmax(0,1fr) clamp(340px,28cqw,520px);grid-template-areas:"top top top" "scene stage side" "scene status side" "scene pad side" "scene actions side" "dock dock dock"}
.hr-card-wolf #wf-side{display:block;border-left:1px solid var(--line)}
.hr-card-wolf #wf-top{padding:0 8px}
.hr-card-wolf #wf-top button{padding:0 12px;display:flex;align-items:center;gap:7px;font-size:15px;font-weight:600}
.hr-card-wolf #wf-top button.title{display:flex;align-items:baseline;gap:14px;padding-top:14px}
.hr-card-wolf #wf-top .title b{font-size:17px}
.hr-card-wolf #wf-top .title>span{font-size:15px}
.hr-card-wolf #wf-top .lab2{display:inline!important;margin-left:12px}
.hr-card-wolf #wf-top .stop{width:96px}
.hr-card-wolf #wf-top button.lab{display:flex!important}
.hr-card-wolf #wf-top span.lab{display:inline!important}
.hr-card-wolf #wf-stage [data-a=prev]{display:none}
.hr-card-wolf .auto>.ph{display:none}
.hr-card-wolf .vsb{display:block;position:relative;width:100%;height:132px;overflow:hidden;background:#d8432f;color:#fff;text-align:left}
.hr-card-wolf .vsb i{position:absolute;inset:0;background-size:250px;background-position:100% 22%;background-repeat:no-repeat;background-color:#12131c;clip-path:polygon(40px 0,100% 0,100% 100%,10px 100%)}
.hr-card-wolf .vsb i::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#12131c 38%,transparent 72%)}
.hr-card-wolf .vsb>span{position:absolute;left:52px;top:50%;transform:translateY(-50%);font-size:15px;line-height:1.5;font-weight:600}
.hr-card-wolf .vsb b{display:block;font-size:34px;line-height:1.15;font-weight:800}
.hr-card-wolf .vsb b small{font-size:17px;margin-left:5px}
.hr-card-wolf .auto>.cue{display:none}
.hr-card-wolf .auto .vsb.calm{background:#5a6286}
.hr-card-wolf #wf-top .phone{display:none!important}
.hr-card-wolf #wf-stage .band{display:none}
.hr-card-wolf #wf-scene{display:block;position:relative;overflow:hidden;background:var(--bar);color:#fff}
.hr-card-wolf #wf-scene .art{position:absolute;inset:0;background-size:cover;background-position:50% 0}
.hr-card-wolf #wf-scene .cap{position:absolute;inset:auto 0 0;padding:90px 20px 20px;background:linear-gradient(transparent,#0a0c16f2 60%)}
.hr-card-wolf #wf-scene .num{font-size:56px;font-weight:800;line-height:1}
.hr-card-wolf #wf-scene .num small{font-size:22px;margin-left:6px}
.hr-card-wolf #wf-scene .tag{font-size:15px;line-height:24px;padding:0 9px}
.hr-card-wolf #wf-scene .tags{gap:6px;margin-top:12px}
.hr-card-wolf #wf-scene p{font-size:15px;margin-top:8px;color:#e1e4f0}
.hr-card-wolf #wf-scene.dead .art{filter:grayscale(1) brightness(.8)}
.hr-card-wolf .speech{font-size:20px;line-height:1.85;padding:26px 32px 10px;max-width:41em}
.hr-card-wolf .after{padding:16px 32px 22px;max-width:820px}
.hr-card-wolf #wf-actions{padding:8px 32px;justify-content:center}
.hr-card-wolf #wf-actions .btn{max-width:340px}
.hr-card-wolf #wf-actions .rd{display:inline-flex}
.hr-card-wolf #wf-dock{grid-template-columns:repeat(var(--dc),minmax(0,1fr))!important;grid-auto-rows:87px}
.hr-card-wolf #wf-dock .next{display:none}
.hr-card-wolf .seat .f{inset:0 auto 0 0;width:58%;background-size:cover;background-position:50% 18%;-webkit-mask-image:linear-gradient(90deg,#000 70%,transparent)}
.hr-card-wolf .seat{background:var(--bar2)}
.hr-card-wolf .seat .n{font-size:20px;line-height:26px;padding:0 7px}
.hr-card-wolf .seat .n svg{width:16px;height:16px}
.hr-card-wolf .seat .p,.hr-card-wolf .seat .tl{display:none}
.hr-card-wolf .seat .lbl{display:flex;flex-direction:column;align-items:flex-end;gap:3px;position:absolute;inset:6px 5px 0 20%;white-space:nowrap;font-size:15px;line-height:1.25;text-align:right;letter-spacing:-.03em}
.hr-card-wolf .seat .lbl i{font-style:normal;background:#b02817;padding:0 5px;border-radius:3px;font-weight:700}
.hr-card-wolf .seat .lbl u{text-decoration:none;background:#0c0d14;padding:0 3px}
.hr-card-wolf .seat .m{height:20px;min-width:20px;font-size:14px}
.hr-card-wolf .seat:hover{background:var(--bar3)}
.hr-card-wolf .wide{grid-template-columns:minmax(0,1fr)!important;grid-template-rows:52px minmax(0,1fr)!important;grid-template-areas:"top" "stage"!important}
.hr-card-wolf .wide #wf-scene,.hr-card-wolf .wide #wf-side{display:none}
.hr-card-wolf .wide #wf-stage{grid-row:2}
.hr-card-wolf .list{margin-top:4px}
.hr-card-wolf .wide .wrap{max-width:1080px;padding:28px 32px}
.hr-card-wolf .wide .two{display:grid;grid-template-columns:1fr 1fr;gap:18px 48px;align-items:start}
.hr-card-wolf .wide .two>.fld+.fld{margin-top:0}
.hr-card-wolf .wide .toroles{display:none}
.hr-card-wolf .wide #wf-roles{margin-top:0}
.hr-card-wolf.v-pick #wf-dock{display:none}
.hr-card-wolf.v-pick #wf-app{grid-template-rows:52px minmax(0,1fr) auto auto auto 0}
.hr-card-wolf .grid{padding:0 28px;gap:10px}
.hr-card-wolf .cand{height:clamp(84px,calc((100cqh - 240px - var(--k,0px))/var(--gdr)),300px)}
.hr-card-wolf .grid{grid-template-columns:repeat(var(--gd),minmax(0,1fr))}
.hr-card-wolf .myhl{display:none}
.hr-card-wolf .hero{background:none!important;color:var(--ink)}
.hr-card-wolf .hero::before{display:none}
.hr-card-wolf .wide .hero{background:var(--b) 50% 40%/cover!important;color:#fff}
.hr-card-wolf .wide .hero::before{display:block}
.hr-card-wolf #wf-app:not(.wide) .hero.card{background:none!important}
.hr-card-wolf #wf-app:not(.wide) .hero.card::before{display:none}
.hr-card-wolf .wide .hero.card{background:linear-gradient(#0a0c1666,#0a0c16b3),var(--n) 50% 40%/cover!important}
.hr-card-wolf .depart.one{display:none}
.hr-card-wolf .cand .b{font-size:15px;padding:26px 9px 7px}
.hr-card-wolf .cand .b b{font-size:19px}
.hr-card-wolf .cand .p{padding:1px 8px;margin-top:3px}
.hr-card-wolf .prompt{padding:18px 28px 12px}
.hr-card-wolf .prompt h1{font-size:24px}
.hr-card-wolf .sel{display:none}
.hr-card-wolf .pack{margin:0 28px 10px;font-size:15px}
.hr-card-wolf .hero{height:auto;padding:24px 32px 0}
.hr-card-wolf .wide .hero{height:150px;padding:18px 32px}
.hr-card-wolf .hero h1{font-size:28px}
.hr-card-wolf .wrap{padding:24px 32px;font-size:16px}
.hr-card-wolf .depart{height:min(52cqh,440px)}
.hr-card-wolf .rolecard>img{width:250px}
.hr-card-wolf #wf-status>div{padding:8px 32px}
.hr-card-wolf .chain{padding:9px 32px}
.hr-card-wolf .note{padding:0 28px 10px}
.hr-card-wolf .sayw{padding:10px 28px}
}
@container wf (min-width:1700px) and (min-height:450px){
.hr-card-wolf #wf-tbl{display:block;grid-area:tbl;overflow:auto;background:var(--raise);border-left:1px solid var(--line)}
.hr-card-wolf #wf-app{grid-template-columns:320px minmax(0,1fr) 420px 500px;grid-template-areas:"top top top top" "scene stage side tbl" "scene status side tbl" "scene pad side tbl" "scene actions side tbl" "dock dock dock dock"}
.hr-card-wolf .wide #wf-tbl{display:none}
}
@container wf (min-width:1700px) and (min-height:800px){
.hr-card-wolf .speech{font-size:22px}
}
@media(prefers-reduced-motion:reduce){
.hr-card-wolf *{animation:none!important;transition:none!important}
}
.hr-card-wolf.still *{animation:none!important}
.hr-card-wolf:lang(en) .cand .b b,.hr-card-wolf:lang(ja) .cand .b b{white-space:normal;letter-spacing:-.03em;line-height:1.1}
.hr-card-wolf:lang(en) .vsb b small,.hr-card-wolf:lang(en) #wf-scene .num small{display:block;margin-left:0}
.hr-card-wolf:lang(en) .band .num,.hr-card-wolf:lang(ja) .band .num{font-size:21px}
.hr-card-wolf:lang(en) .mk{gap:3px;letter-spacing:-.04em}
.hr-card-wolf .m.me{width:auto!important;font-size:12px!important;padding:0 2px}
.hr-card-wolf .seat .lbl .nm{white-space:normal;overflow-wrap:anywhere;line-height:1.15;max-width:100%;font-weight:700;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;background:#0c0d14;padding:0 3px}
.hr-card-wolf .seat .lbl:has(.nm){top:3px;gap:2px}
.hr-card-wolf .seat .lbl u{max-width:123%;overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf .seat .lbl.two .nm{-webkit-line-clamp:1;word-break:break-all}
@container wf (min-width:600px) and (min-height:450px){
.hr-card-wolf #wf-dock .next br,.hr-card-wolf #wf-nx2 br,.hr-card-wolf .bar [data-a=ff] br{display:none}
}
.hr-card-wolf .row{min-height:44px}
.hr-card-wolf .cap1{position:absolute;left:0;bottom:0;width:88px;padding:14px 0 3px 8px;font-size:15px;line-height:1.2;font-weight:700;background:linear-gradient(transparent,#000c 45%);-webkit-mask-image:linear-gradient(90deg,#000 80%,transparent)}
.hr-card-wolf .cap2{display:inline-block;font-size:15px;font-weight:700;margin-bottom:6px;color:#e1e4f0}
.hr-card-wolf #wf-top .outb svg{width:14px;height:14px;vertical-align:-2px}
.hr-card-wolf .key.ff{background:var(--soft);color:var(--ink)}
.hr-card-wolf #wf-dock.sm:has(.key.ff){grid-template-columns:minmax(0,1fr) 52px 72px}
.hr-card-wolf #wf-zoom{grid-area:stage;align-self:end;z-index:21;display:grid;grid-template-columns:repeat(var(--zc),minmax(44px,1fr));gap:2px;padding:4px;background:var(--bar0);box-shadow:0 -6px 24px #0006}
.hr-card-wolf #wf-zoom[hidden]{display:none}
.hr-card-wolf .zs{position:relative;height:72px;overflow:hidden;border-radius:5px;background:#222;color:#fff}
.hr-card-wolf .zs .f{position:absolute;inset:0;background-size:cover;background-position:50% 18%}
.hr-card-wolf .zs b{position:absolute;left:0;bottom:0;font-size:17px;line-height:22px;padding:0 6px;background:#0c0d14ee;border-radius:0 4px 0 0}
.hr-card-wolf .zs .m{position:absolute;right:0;bottom:0;width:22px;height:22px;font-size:15px}
.hr-card-wolf .zs.dead .f{filter:grayscale(1) brightness(.42)}
.hr-card-wolf .zs.dead b{text-decoration:line-through}
.hr-card-wolf #wf-scene.pk{overflow:auto;--line:#3a3f58;--sub:#b5bad0}
.hr-card-wolf .pkc{padding:22px 18px;display:grid;gap:8px;justify-items:start}
.hr-card-wolf .pkc h2{margin-top:14px}
.hr-card-wolf #wf-scene .pkc .num{font-size:46px}
.hr-card-wolf #wf-scene .pkc p{margin:0}
.hr-card-wolf .qt{text-align:left;line-height:1.6;min-height:44px;font-size:15px}
.hr-card-wolf .qt small{display:block;font-size:15px;color:var(--sub)}
@container wf (min-width:600px) and (max-height:449px){
.hr-card-wolf .seat .p{display:none}
}
@container wf (min-width:1100px) and (min-height:450px){
.hr-card-wolf .after h2{font-size:15px}
}
.hr-card-wolf .cq{white-space:nowrap;letter-spacing:-.04em}
.hr-card-wolf tr.dead .face::after{content:"";position:absolute;inset:0;background:linear-gradient(to top right,transparent 47%,#fff 47% 53%,transparent 53%)}
.hr-card-wolf tr.dead .face em{z-index:1}
@container wf (max-width:599px){
.hr-card-wolf .cand[aria-pressed=true] .b span{display:none}
}
.hr-card-wolf #wf-dock.sm .next small{letter-spacing:-.04em;word-spacing:-.12em}
.hr-card-wolf,.hr-card-wolf .hl,.hr-card-wolf .s.hl,.hr-card-wolf mark,.hr-card-wolf .rk,.hr-card-wolf .seat .cl{--r-wolf:#a5162a;--r-whitewolf:#a01560;--r-wolfking:#93310a;--r-seer:#6a32b4;--r-witch:#006070;--r-hunter:#4f5a00;--r-guard:#1b569c;--r-villager:#4d5268}
.hr-card-wolf.night,.hr-card-wolf .band,.hr-card-wolf .cand,.hr-card-wolf .seat,.hr-card-wolf .vsb,.hr-card-wolf #wf-scene{--r-wolf:#ff96a0;--r-whitewolf:#ff9ed0;--r-wolfking:#ffa988;--r-seer:#ccb0ff;--r-witch:#74dcec;--r-hunter:#d3dc72;--r-guard:#96c6ff;--r-villager:#c3c8d8}
.hr-card-wolf .rc-wolf{--rc:var(--r-wolf)}
.hr-card-wolf .rc-whitewolf{--rc:var(--r-whitewolf)}
.hr-card-wolf .rc-wolfking{--rc:var(--r-wolfking)}
.hr-card-wolf .rc-seer{--rc:var(--r-seer)}
.hr-card-wolf .rc-witch{--rc:var(--r-witch)}
.hr-card-wolf .rc-hunter{--rc:var(--r-hunter)}
.hr-card-wolf .rc-guard{--rc:var(--r-guard)}
.hr-card-wolf .rc-villager{--rc:var(--r-villager)}
.hr-card-wolf .rw{color:var(--rc)}
.hr-card-wolf .cast{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:3px;margin-top:8px;max-width:640px}
.hr-card-wolf .capbar{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:15px}
.hr-card-wolf .capbar button{min-height:44px;display:inline-flex;align-items:center;gap:2px;font-weight:600;color:var(--go)}
.hr-card-wolf .capbar svg.i{width:18px;height:18px}
.hr-card-wolf #wf-dlc{--chat-text:var(--ink);--chat-text-muted:var(--sub);--chat-surface:var(--field);--chat-border:var(--line);--chat-accent:var(--go);--chat-danger:var(--hot)}
.hr-card-wolf .hr-dlc-list{margin-top:12px}
.hr-card-wolf .hr-dlc-notice{margin-top:12px;border-radius:8px}
.hr-card-wolf .hr-dlc-notice:not([data-kind="failed"]){background:var(--soft)}
.hr-card-wolf .hr-dlc-blank{margin-top:12px;border-radius:8px}
.hr-card-wolf .hr-dlc-row{border-radius:8px}
.hr-card-wolf .hr-dlc-cover{border-radius:6px}
.hr-card-wolf .hr-dlc :is(.hr-dlc-lead,.hr-dlc-summary,.hr-dlc-state,.hr-dlc-notice p,.hr-dlc-blank p){font-size:14px}
.hr-card-wolf .hr-dlc :is(.hr-dlc-summary,.hr-dlc-state){margin-top:3px}
.hr-card-wolf .hr-dlc .hr-dlc-btn{margin-top:10px;padding:0 16px;border-radius:6px;background:var(--soft);font-weight:600}
.hr-card-wolf .cast.own{grid-template-columns:repeat(var(--n),minmax(0,1fr));max-width:calc(var(--n)*54px)}
.hr-card-wolf .cast .q{background:none;border:1.5px dashed var(--sub);display:grid;place-items:center;font-style:normal;font-size:13px;color:var(--sub)}
.hr-card-wolf .cast .me{outline:3px solid var(--go);outline-offset:-1px}
.hr-card-wolf #wf-sheet .top{position:sticky;top:0;z-index:3;background:var(--raise);border-bottom:1px solid var(--line)}
.hr-card-wolf #wf-sheet .top .ph{position:static;border:0}
.hr-card-wolf #wf-sheet .top .seg{margin:4px 14px 10px}
.hr-card-wolf #wf-sheet .top~.pb h2{font-size:15px;margin:14px 0 8px}
/* A row of works longer than the page. What lies under an arrow is faded out, so the arrow never covers a word, and the row comes to rest on a whole button beside it. */
.hr-card-wolf .capw{display:flex;align-items:baseline;gap:8px}
.hr-card-wolf .works .chips{--l:0px;--r:0px;gap:8px;scroll-snap-type:x mandatory;scroll-padding-left:48px;-webkit-mask:linear-gradient(90deg,#0000 var(--l),#000 var(--l) calc(100% - var(--r)),#0000 calc(100% - var(--r)));mask:linear-gradient(90deg,#0000 var(--l),#000 var(--l) calc(100% - var(--r)),#0000 calc(100% - var(--r)))}
.hr-card-wolf .works .chips>*{scroll-snap-align:start}
.hr-card-wolf .works .chips:after{content:"";flex:none;width:var(--end,0px)}
.hr-card-wolf .hs.works:has(>.hr:not(.l):not([hidden])) .chips{--r:48px;margin-right:0}
.hr-card-wolf .hs.works:has(>.hr.l:not([hidden])) .chips{--l:48px}
.hr-card-wolf #wf-stage .works .btn{font-size:16px;padding:8px 14px}
.hr-card-wolf #wf-stage .works .btn.on{background:var(--pick);color:var(--picki)}
.hr-card-wolf .jump{margin:0 14px}
.hr-card-wolf .jump .chips{gap:4px}
.hr-card-wolf .jw{flex:none;min-height:44px;padding:0 10px;font-size:15px;font-weight:600;white-space:nowrap;color:var(--sub);border-bottom:3px solid #0000}
.hr-card-wolf .jw[aria-current]{color:var(--ink);border-color:var(--go)}
.hr-card-wolf .castlist{display:grid;grid-template-columns:repeat(auto-fill,minmax(var(--fw,76px),1fr));gap:8px;margin-bottom:22px}
.hr-card-wolf:lang(ja) .castlist,.hr-card-wolf:lang(en) .castlist{--fw:100px}
.hr-card-wolf .castlist button{scroll-margin:120px 0 12px;position:relative;display:grid;grid-template-columns:minmax(0,1fr);align-content:start;justify-items:center;gap:4px;padding:4px 4px 8px;border-radius:8px;font-size:14px;line-height:1.25;font-weight:600;text-align:center;overflow-wrap:anywhere}
.hr-card-wolf .castlist i{width:100%;aspect-ratio:1;border-radius:6px;background-color:#333;background-size:150%;background-position:50% 18%}
.hr-card-wolf .castlist span{margin-inline:-4px}
.hr-card-wolf .castlist [aria-pressed=true]{background:var(--pick);color:var(--picki)}
.hr-card-wolf .castlist button:disabled{background:var(--soft);cursor:not-allowed}
.hr-card-wolf .castlist small{font-size:13px;font-weight:400}
.hr-card-wolf .castlist em{position:absolute;top:8px;right:8px;min-width:22px;padding:0 6px;border-radius:11px;background:var(--pick);color:var(--picki);font-style:normal;font-size:13px;line-height:22px}
.hr-card-wolf .castlist em.you{background:var(--go);color:var(--goi)}
.hr-card-wolf .cast i{aspect-ratio:1;border-radius:4px;background-color:#333;background-size:165%;background-position:50% 21%}
.hr-card-wolf .said{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:6px;background:var(--raise)}
.hr-card-wolf .said p{overflow-wrap:anywhere}
.hr-card-wolf .speech .rw,.hr-card-wolf .full .rw,.hr-card-wolf .ent p .rw{font-weight:600}
.hr-card-wolf .vsb u{text-decoration:none}
.hr-card-wolf .tag.rw{color:var(--rc)!important;font-weight:600;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--rc) 55%,transparent)}
.hr-card-wolf .rk{background:var(--rc)!important;color:#fff!important}
.hr-card-wolf .tag.rk{font-weight:700}
.hr-card-wolf .btn.rw{color:var(--rc)}
.hr-card-wolf .cand .b .rw{font-weight:600}
.hr-card-wolf .roles{display:flex;gap:6px;max-width:640px}
.hr-card-wolf .rg{flex:var(--c) 1 0;min-width:0}
.hr-card-wolf .rg>p{font-size:15px;line-height:1.3;color:var(--sub);white-space:nowrap;letter-spacing:-.03em;padding-bottom:3px;border-bottom:2px solid var(--line);margin-bottom:4px}
.hr-card-wolf .rg ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(var(--c),minmax(0,1fr));gap:2px}
.hr-card-wolf .rg li{text-align:center;font-size:15px;line-height:1.3;border-top:4px solid var(--rc);background:color-mix(in srgb,var(--rc) 12%,var(--raise));border-radius:3px;overflow:hidden;padding-bottom:3px}
.hr-card-wolf .rg li button{display:block;width:100%;color:inherit;font:inherit;line-height:inherit}
.hr-card-wolf .gt{font-weight:400;margin-left:10px}
.hr-card-wolf .gw{display:inline;font:inherit;line-height:inherit;text-align:inherit;border-bottom:1px solid color-mix(in srgb,var(--rc) 45%,transparent)!important}
.hr-card-wolf .adv1{margin-top:6px}
.hr-card-wolf .adv1>b{margin-right:8px}
.hr-card-wolf #wf-guide{grid-area:stage;align-self:end;z-index:22;max-height:100%;overflow:auto;overscroll-behavior:contain;padding:12px 16px 14px;background:var(--raise);color:var(--ink);border-top:1px solid var(--line);border-radius:12px 12px 0 0;box-shadow:0 -8px 28px #0007;font-size:16px;line-height:1.6}
.hr-card-wolf #wf-guide[hidden]{display:none}
.hr-card-wolf #wf-guide.at{position:absolute;grid-area:auto;align-self:auto;width:min(380px,calc(100cqw - 24px));border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 32px #0008;padding:14px 16px}
.hr-card-wolf .gh{display:flex;gap:12px;align-items:center;margin-bottom:6px}
.hr-card-wolf .gh img{width:52px;height:70px;object-fit:cover;border-radius:5px;flex:none}
.hr-card-wolf .gh>div{flex:1;min-width:0}
.hr-card-wolf .gh .gn{display:block;font-size:20px;line-height:1.35}
.hr-card-wolf .gh .x{width:44px;height:44px;display:grid;place-items:center;flex:none;align-self:flex-start}
.hr-card-wolf #wf-guide:not(.pin) .x{visibility:hidden}
.hr-card-wolf .rg i{display:block;height:50px;background-size:cover;background-position:50% 42%}
.hr-card-wolf .rg li b{display:block;white-space:nowrap;letter-spacing:-.07em;padding-top:3px}
.hr-card-wolf .rg li span{white-space:nowrap}
.hr-card-wolf .pts,.hr-card-wolf .wl{list-style:none;padding:0;display:grid;gap:4px;margin-top:4px}
.hr-card-wolf .pts li{display:flex;gap:8px}
.hr-card-wolf .pts li::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--sub);flex:none;margin-top:.6em}
.hr-card-wolf .wl li{display:flex;gap:10px;align-items:flex-start}
.hr-card-wolf .wl li>b{flex:none;width:26px;text-align:center;border-radius:4px;background:var(--soft)}
.hr-card-wolf #wf-toast{position:absolute;left:50%;bottom:120px;transform:translateX(-50%);z-index:70;max-width:calc(100cqw - 24px);width:max-content;background:#14161f;color:#fff;border:1px solid #6a708a;border-radius:6px;padding:10px 14px;font-size:15px}
.hr-card-wolf.party #wf-toast{bottom:168px}
.hr-card-wolf #wf-toast[hidden]{display:none}
@container wf (max-width:599px){
.hr-card-wolf #wf-top .sndx{display:none}
}
@container wf (min-width:600px) and (min-height:450px){
.hr-card-wolf .rg i{height:84px}
.hr-card-wolf .roles{gap:14px}
.hr-card-wolf .rg ul{gap:4px}
}
.hr-card-wolf #wf-actions .btn:not(.go):not(.danger):not(.fix),.hr-card-wolf .bar .btn:not(.go):not(.danger){background:var(--raise)}
.hr-card-wolf #wf-actions .btn:disabled,.hr-card-wolf .bar .btn:disabled{background:var(--soft)!important}
.hr-card-wolf .btn,.hr-card-wolf .mk{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--sub) 22%,transparent)}
.hr-card-wolf .btn.go,.hr-card-wolf .btn.danger{box-shadow:none}
.hr-card-wolf #wf-stage{background:var(--paper) var(--wf-soft-day) 100% 100%/cover no-repeat}
.hr-card-wolf.night #wf-stage{background-image:var(--wf-soft-night)}
.hr-card-wolf .speech{background:var(--paper)}
.hr-card-wolf .meflag,.hr-card-wolf .chain{background:var(--paper)}
.hr-card-wolf ::placeholder{color:var(--sub);opacity:1}
.hr-card-wolf #wf-stage .mk,.hr-card-wolf #wf-stage .chips .btn,.hr-card-wolf #wf-stage .row>.btn:not(.go):not(.danger):not(.on),.hr-card-wolf #wf-stage .wrap .btn:not(.go):not(.danger):not(.on),.hr-card-wolf #wf-stage .sel,.hr-card-wolf #wf-stage .wrap .tag:not(.h):not(.rk),.hr-card-wolf .wl li>b{background:var(--raise)}
.hr-card-wolf #wf-stage .btn:disabled{background:var(--soft)!important}
.hr-card-wolf .svh{display:flex;align-items:center;gap:10px;justify-content:space-between;margin-bottom:4px}
.hr-card-wolf .sv{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:2px 12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)}
.hr-card-wolf .sv>img{width:52px;height:70px;object-fit:cover;border-radius:5px;display:block}
.hr-card-wolf .sv .i{line-height:1.4;min-width:0}
.hr-card-wolf .sv .i>b{font-size:18px;display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;line-height:1.3}
.hr-card-wolf .sv .i p{font-size:15px;line-height:1.4;font-weight:600}
.hr-card-wolf .sv .i .sub{font-weight:400}
.hr-card-wolf .sv em{font-style:normal;font-size:15px;font-weight:600;line-height:20px;padding:0 6px;border-radius:3px;box-shadow:inset 0 0 0 1px var(--sub);color:var(--sub)}
.hr-card-wolf .sv em.won{background:#14694f;color:#fff;box-shadow:none}
.hr-card-wolf .sv.ask{background:var(--src);margin:0 -14px;padding-inline:14px}
.hr-card-wolf .sv.ask.lose{background:var(--me)}
.hr-card-wolf .sv .q{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:6px 10px;padding-top:8px}
.hr-card-wolf .sv .q p,.hr-card-wolf .sv .q .all{grid-column:1/-1}
.hr-card-wolf .sv .q p{font-weight:700}
.hr-card-wolf .hs:has(>.hr:not(.l):not([hidden])) .chips{margin-right:48px}
.hr-card-wolf .sn.now.dead b{color:#1c140e}
.hr-card-wolf #wf-pad{grid-area:pad;background:var(--foot);border-top:1px solid var(--line);padding:3px 8px;position:relative}
.hr-card-wolf #wf-pad[hidden]{display:none}
.hr-card-wolf .pr{display:grid;grid-template-columns:minmax(0,1fr) 56px;gap:6px;align-items:end}
.hr-card-wolf .ps{display:grid;justify-items:stretch;text-align:center}
.hr-card-wolf .ps .btn{padding:4px;background:var(--raise)}
.hr-card-wolf .ps .btn.go{background:var(--go)}
.hr-card-wolf #wf-cnt{font-size:15px;line-height:18px;white-space:nowrap;letter-spacing:-.05em;order:-1}
.hr-card-wolf #wf-cnt:empty{display:none}
.hr-card-wolf #wf-cnt.hot{color:var(--hot);font-weight:700}
.hr-card-wolf #wf-ta,.hr-card-wolf #wf-tam{font:16px/24px var(--font);padding:0 10px;border:0 solid var(--field);border-width:10px 0;border-radius:6px}
.hr-card-wolf #wf-ta{display:block;width:100%;height:44px;resize:none;box-shadow:0 0 0 1px color-mix(in srgb,var(--sub) 75%,transparent);background:var(--field);color:var(--ink);overflow:auto}
.hr-card-wolf #wf-ta:focus{outline:3px solid var(--focus);outline-offset:-1px}
.hr-card-wolf #wf-tam{border-width:0!important;position:absolute;left:0;bottom:0;visibility:hidden;height:0;overflow:hidden;white-space:pre-wrap;overflow-wrap:break-word;border:0;pointer-events:none}
.hr-card-wolf #wf-pt:not(:empty){padding:3px 0 5px}
.hr-card-wolf #wf-pt .chips>.sub{align-self:center;min-height:44px;display:flex;align-items:center}
.hr-card-wolf #wf-pt .qc{width:190px;height:44px;padding:1px 8px}
.hr-card-wolf.turn #wf-pad{box-shadow:inset 0 4px 0 var(--go);padding-top:7px}
.hr-card-wolf.turn #wf-ta{box-shadow:0 0 0 2px var(--go)}
.hr-card-wolf .s.sel1{outline:2px solid var(--go);outline-offset:1px}
.hr-card-wolf #wf-qbar{grid-area:stage;align-self:end;justify-self:center;z-index:19;display:flex;align-items:center;gap:8px;margin:6px;padding:4px 4px 4px 12px;background:var(--raise);border:1px solid var(--sub);border-radius:8px;box-shadow:0 3px 14px #0005}
.hr-card-wolf #wf-qbar.up{align-self:start}
.hr-card-wolf #wf-qbar[hidden]{display:none}
.hr-card-wolf #wf-qbar b:only-child{padding:10px 8px 10px 0}
.hr-card-wolf #wf-kbl{display:none}
.hr-card-wolf #wf-stage{overflow-anchor:none}
.hr-card-wolf.kb #wf-app{grid-template:var(--kh,26px) minmax(0,1fr) auto/minmax(0,1fr)!important;grid-template-areas:"kbl" "stage" "pad"!important}
.hr-card-wolf.kb #wf-top,.hr-card-wolf.kb #wf-status,.hr-card-wolf.kb #wf-actions,.hr-card-wolf.kb #wf-dock,.hr-card-wolf.kb #wf-side,.hr-card-wolf.kb #wf-scene,.hr-card-wolf.kb.turn #wf-pt,.hr-card-wolf.kb #wf-cnt,.hr-card-wolf.kb .band,.hr-card-wolf.kb .hero,.hr-card-wolf.kb .depart{display:none!important}
.hr-card-wolf.kb #wf-kbl{grid-area:kbl;display:flex;justify-content:space-between;gap:10px;align-items:center;padding:0 12px;background:var(--bar);color:var(--bart);font-size:15px;line-height:26px;white-space:nowrap;overflow:hidden}
.hr-card-wolf.kb #wf-kbl span{color:var(--bars)}
.hr-card-wolf.kb #wf-kbl.bad{background:#ffc75a;color:#2a1c00}
.hr-card-wolf.kb #wf-kbl.bad span{color:inherit;font-weight:700}
.hr-card-wolf.kb #wf-kbl.bad b{overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf.kb .speech{line-height:1.6;padding-top:6px}
.hr-card-wolf.kb.turn #wf-pad{padding-top:5px;box-shadow:inset 0 3px 0 var(--go)}
/* The pages with no side column (before the deal, the end) open their panels over the page, as a column that stays readable. */
@container wf (min-width:600px){
.hr-card-wolf #wf-sheet{padding-inline:max(0px,calc((100% - 760px)/2))}
}
@container wf (min-width:600px) and (min-height:450px){
.hr-card-wolf #wf-pad{padding:8px 32px}
.hr-card-wolf .pr{grid-template-columns:minmax(0,1fr) 84px;gap:10px;max-width:820px;margin:0 auto}
.hr-card-wolf #wf-pt{max-width:820px;margin:0 auto}
.hr-card-wolf.turn #wf-pad{padding-top:12px}
.hr-card-wolf #wf-ta,.hr-card-wolf #wf-tam{font-size:17px}
}
@container wf (min-width:1100px) and (min-height:450px){
.hr-card-wolf #wf-pad{padding-bottom:4px}
.hr-card-wolf #wf-actions{border-top:0}
.hr-card-wolf.v-pick #wf-actions{border-top:1px solid var(--line)}
}
@container wf ((min-width:600px) and (max-width:1099px) and (min-height:450px) and (max-height:999px)) or ((min-width:600px) and (max-width:1099px) and (min-height:450px) and (min-aspect-ratio:1/1)){
.hr-card-wolf #wf-app{grid-template:48px minmax(0,1fr) auto auto auto auto/minmax(0,1fr) clamp(296px,37cqw,380px);grid-template-areas:"top top" "stage side" "status side" "pad side" "actions side" "dock dock"}
.hr-card-wolf .wide{grid-template:48px minmax(0,1fr)/minmax(0,1fr)!important;grid-template-areas:"top" "stage"!important}
.hr-card-wolf .wide #wf-stage{grid-row:2}
.hr-card-wolf .wide #wf-side{display:none}
.hr-card-wolf.v-pick #wf-app{grid-template-rows:48px minmax(0,1fr) auto auto auto auto}
.hr-card-wolf #wf-side{border-top:0;border-left:1px solid var(--line)}
.hr-card-wolf .speech{font-size:18px;padding:14px 22px 8px}
.hr-card-wolf .after{padding-inline:22px}
.hr-card-wolf .prompt{padding:12px 20px 8px}
.hr-card-wolf #wf-pad{padding:7px 14px}
.hr-card-wolf .pr{grid-template-columns:minmax(0,1fr) 68px}
.hr-card-wolf.turn #wf-pad{padding-top:10px}
.hr-card-wolf .band{height:96px}
.hr-card-wolf .band .pic{width:112px}
.hr-card-wolf .band .num{font-size:27px}
.hr-card-wolf .band .num small{font-size:16px}
.hr-card-wolf .band .vs{width:150px}
.hr-card-wolf .band .tag{font-size:15px;line-height:22px}
.hr-card-wolf .cand{height:clamp(76px,calc((100cqh - 196px - var(--k,0px))/var(--gdr)),210px)}
.hr-card-wolf .grid{grid-template-columns:repeat(var(--gd),minmax(0,1fr));padding-inline:14px}
.hr-card-wolf #wf-qbar{justify-self:start;margin-left:14px}
}
@container wf ((min-width:760px) and (max-width:1099px) and (min-height:450px) and (max-height:999px)) or ((min-width:760px) and (max-width:1099px) and (min-height:450px) and (min-aspect-ratio:1/1)){
.hr-card-wolf #wf-dock{grid-template-columns:repeat(var(--dc),minmax(0,1fr)) 104px!important;grid-template-rows:68px!important}
.hr-card-wolf .seat .p{display:none}
.hr-card-wolf #wf-dock.dw{grid-template-columns:repeat(var(--dc),minmax(0,1fr)) 88px 88px!important}
.hr-card-wolf .dw .next{grid-row:1;grid-column:-2}
.hr-card-wolf .dw .next.ff{grid-row:1;grid-column:-3}
}
@container wf (min-width:600px) and (max-width:1099px) and (min-height:450px) and (max-height:619px){
.hr-card-wolf .band{height:72px}
.hr-card-wolf .band .pic{width:92px}
.hr-card-wolf .band .num{font-size:24px}
.hr-card-wolf .band .t{padding-block:4px}
.hr-card-wolf .band .num small{font-size:16px}
.hr-card-wolf #wf-pad{padding-block:5px}
}
@media (horizontal-viewport-segments:2){
@container wf (min-width:600px) and (max-width:1099px) and (min-height:450px){
.hr-card-wolf #wf-app:not(.wide){grid-template-columns:env(viewport-segment-width 0 0) minmax(0,1fr)}
.hr-card-wolf #wf-side{padding-left:calc(env(viewport-segment-left 1 0) - env(viewport-segment-right 0 0))}
}
}
@container wf (min-width:600px){
.hr-card-wolf.kb #wf-app{grid-template:var(--kh,26px) minmax(0,1fr)/minmax(0,1fr) clamp(260px,40cqw,420px)!important;grid-template-areas:"kbl kbl" "stage pad"!important}
.hr-card-wolf.kb #wf-pad{border-top:0;border-left:1px solid var(--line);padding:8px!important;display:flex;flex-direction:column;min-height:0}
.hr-card-wolf.kb #wf-pad[hidden]{display:none}
.hr-card-wolf.kb .pr{flex:1;min-height:0;width:100%;grid-template-columns:minmax(0,1fr) 60px}
.hr-card-wolf.kb #wf-ta{height:100%!important}
}
@container wf (min-width:600px) and (max-height:449px){
.hr-card-wolf.turn .band{height:44px}
.hr-card-wolf.turn .band .pic,.hr-card-wolf.turn .band .cap1{display:none}
.hr-card-wolf.turn .band .num{font-size:20px}
.hr-card-wolf.turn .band .t{padding-left:12px;grid-column:1/3}
.hr-card-wolf.turn #wf-pad{padding-block:5px 2px}
.hr-card-wolf.turn #wf-pt{padding:0 0 3px}
}
@container wf (min-width:760px) and (max-width:1099px) and (min-height:450px){
.hr-card-wolf #wf-dock .next.ff br{display:inline}
}
.hr-card-wolf.kgo{--kh:44px}
.hr-card-wolf.kb #wf-kbl .btn{min-height:44px;margin-right:-12px;border-radius:0;padding:0 18px}
@container wf (min-width:600px) and (max-width:1099px) and (min-height:450px){
.hr-card-wolf #wf-top .title{text-align:left}
}
@container wf (min-width:600px) and (max-width:699px) and (min-height:450px){
.hr-card-wolf .band .pic{width:80px}
.hr-card-wolf .band .cap1{width:76px}
.hr-card-wolf .band .num{font-size:23px}
.hr-card-wolf .band .num small{font-size:15px;margin-left:3px}
.hr-card-wolf .band .vs{width:112px}
.hr-card-wolf .band .t{padding-right:0}
.hr-card-wolf .speech{font-size:17px;padding:12px 16px 8px}
.hr-card-wolf .after{padding-inline:16px}
.hr-card-wolf .grid{gap:6px;padding-inline:8px}
.hr-card-wolf .cand .b{padding-inline:5px}
.hr-card-wolf .cand .b b{font-size:16px;letter-spacing:-.03em}
}
@container wf (min-width:600px) and (max-width:679px) and (min-height:450px){
.hr-card-wolf .grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.hr-card-wolf .cand{height:clamp(76px,calc((100cqh - 200px - var(--k,0px))/4),180px)}
}
.hr-card-wolf #wf-top button.title{overflow:hidden}
.hr-card-wolf #wf-top .title b,.hr-card-wolf #wf-top .title>span{max-width:100%}
@container wf (max-width:430px){
.hr-card-wolf:not(:lang(zh)) #wf-top button.title{padding:0}
.hr-card-wolf:not(:lang(zh)) #wf-top .title b,.hr-card-wolf:not(:lang(zh)) #wf-top .title>span{font-size:13px;letter-spacing:-.03em}
}
@container wf (max-width:359px){
.hr-card-wolf #wf-top button.title{padding:0}
.hr-card-wolf #wf-top .title b,.hr-card-wolf #wf-top .title>span{font-size:14px;letter-spacing:-.03em}
.hr-card-wolf:not(:lang(zh)) #wf-top .title b,.hr-card-wolf:not(:lang(zh)) #wf-top .title>span{font-size:12px}
}
@container wf (max-width:599px){
.hr-card-wolf:is(:lang(en),:lang(ko)) .roles{flex-wrap:wrap}
.hr-card-wolf:is(:lang(en),:lang(ko)) .rg{flex:var(--c) 0 auto}
.hr-card-wolf:is(:lang(en),:lang(ko)) .rg ul{grid-template-columns:repeat(var(--c),minmax(74px,1fr))}
.hr-card-wolf:is(:lang(en),:lang(ko)) .rg:nth-child(2){order:3}
.hr-card-wolf:is(:lang(en),:lang(ko)) .rg li b{white-space:normal;letter-spacing:-.03em}
}
.hr-card-wolf .seat .cl.pv.pg,.hr-card-wolf .seat .lbl u.pv.pg{background:#14694f}
.hr-card-wolf .wl li>b{width:auto;min-width:26px;padding:0 6px;white-space:nowrap}
.hr-card-wolf:not(:lang(zh)) #wf-dock.sm .next{font-size:13px;letter-spacing:-.02em;overflow-wrap:anywhere}
.hr-card-wolf:not(:lang(zh)) #wf-dock.sm .next small{font-size:13px}
.hr-card-wolf:not(:lang(zh)) #wf-dock.sm .next:has(span) svg{display:none}
.hr-card-wolf .band .vs em{display:inline-block;max-width:100%;font-style:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}
.hr-card-wolf #wf-top .leave{flex:none}
.hr-card-wolf:lang(en) .cand .p{padding-inline:2px;letter-spacing:-.055em}
.hr-card-wolf .cand .tm{max-width:calc(100% - 8px);padding:0 5px;border-radius:3px;background:#8c1f2d;color:#fff;font-size:15px;line-height:21px;font-weight:700;letter-spacing:-.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-card-wolf #wf-app{top:env(safe-area-inset-top);left:env(safe-area-inset-left);right:env(safe-area-inset-right);bottom:env(safe-area-inset-bottom)}
.hr-card-wolf.still *{animation:none!important}
.hr-card-wolf .cue{border-radius:6px}
.hr-card-wolf .cue.tell{background:var(--soft);box-shadow:inset 4px 0 0 var(--go)}
@media (prefers-reduced-motion:reduce){.hr-card-wolf *{animation:none!important;transition:none!important}}
`;
