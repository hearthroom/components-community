// Every colour comes from --hr-room-*, then the play page's --chat-*. Cards restyle by setting
// --hr-room-*; their own rules win too, because this sheet sits in a layer and never uses !important.
export const CSS = `@layer hr-comp{
.hr-room{--r-bg:var(--hr-room-bg,var(--chat-bg,#fff));--r-ink:var(--hr-room-ink,var(--chat-text,#212226));--r-face:var(--hr-room-face,var(--chat-surface,#f5f8fc));--r-soft:var(--hr-room-soft,color-mix(in srgb,var(--r-ink) 11%,var(--r-bg)));--r-line:var(--hr-room-line,color-mix(in srgb,var(--r-ink) 22%,transparent));--r-sub:var(--hr-room-sub,color-mix(in srgb,var(--r-ink) 74%,var(--r-bg)));--r-go:var(--hr-room-go,var(--r-ink));--r-on:var(--hr-room-on,var(--r-bg));--r-bar:var(--hr-room-bar,var(--r-face));--r-bar-ink:var(--hr-room-bar-ink,var(--r-ink));--r-r:var(--hr-room-r,12px);--r-rb:var(--hr-room-r-btn,22px);box-sizing:border-box;color:var(--r-ink);font-family:inherit;font-size:15px;line-height:1.5;text-align:start}
.hr-room[hidden],.hr-room [hidden]{display:none}
.hr-room *,.hr-room *::before{box-sizing:border-box}
.hr-room:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-room:lang(ko){word-break:keep-all}
.hr-room p,.hr-room h1,.hr-room h2,.hr-room dl,.hr-room dd{margin:0}
.hr-room button{font:inherit;color:inherit;border:0;background:none;padding:0;text-align:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
.hr-room button:disabled{cursor:default}
.hr-room :focus-visible{outline:2px solid currentColor;outline-offset:2px}
.hr-room svg{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
.hr-room-page{container:hr-room/inline-size;height:100%;background:var(--r-bg);overflow:hidden}
.hr-room-view{height:100%;display:flex;flex-direction:column}
.hr-room-btn.hr-room-btn{min-height:44px;padding:8px 16px;border-radius:var(--r-rb);background:var(--r-soft);font-weight:700;line-height:1.25;display:inline-flex;align-items:center;justify-content:center;gap:6px;text-align:center}
.hr-room-btn.hr-room-btn--go{background:var(--r-go);color:var(--r-on)}
.hr-room-btn.hr-room-btn:disabled{background:var(--r-soft);color:var(--r-sub)}
.hr-room-face{width:36px;height:36px;border-radius:50%;flex:none;overflow:hidden;display:grid;place-items:center;background:var(--r-soft);color:var(--r-ink);font-weight:700}
.hr-room-face img{width:100%;height:100%;object-fit:cover;display:block}
.hr-room-actions{display:flex;gap:10px;align-items:center;padding:12px 16px max(16px,env(safe-area-inset-bottom));flex:none}
.hr-room-actions>*{flex:1}.hr-room-actions .hr-room-btn--go,.hr-room-wait{flex:1.6}
.hr-room-wait{font-weight:700}
.hr-room-error{padding:8px 16px 0;font-weight:600;flex:none}
.hr-room-start .hr-room-art{flex:1;min-height:0;position:relative;overflow:hidden}
.hr-room-art>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.hr-room-intro{padding:20px 16px 4px}.hr-room-intro h1{font-size:26px;line-height:1.3}.hr-room-intro p{color:var(--r-sub);margin-top:4px}
.hr-room-entering{flex:1;display:flex;align-items:center;justify-content:center;gap:10px;font-weight:700;font-size:17px}
.hr-room-top{display:flex;align-items:center;height:52px;flex:none;background:var(--r-bar);color:var(--r-bar-ink);box-shadow:inset 0 -1px color-mix(in srgb,var(--r-bar-ink) 16%,transparent)}
.hr-room-top button{min-width:44px;height:52px;display:flex;align-items:center;justify-content:center;gap:4px;padding:0 10px;font-weight:700}
.hr-room-top button:focus-visible{outline-offset:-3px}
.hr-room-top h2{flex:1;min-width:0;font-size:16px;line-height:1.25;padding-left:2px}
.hr-room-top h2 span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-room-top h2 span+span{font-size:13px;font-weight:400;opacity:.86}
.hr-room-strip>div{display:flex;align-items:center;justify-content:center;gap:8px;min-height:34px;padding:6px 14px;background:var(--r-soft);font-size:14px;font-weight:600;text-align:center}
.hr-room-strip>.hr-room-off{background:#4a3000;color:#ffe2a8}
.hr-room-spin{width:14px;height:14px;border-radius:50%;flex:none;border:2px solid color-mix(in srgb,currentColor 33%,transparent);border-top-color:currentColor;animation:hr-room-spin 1s linear infinite}
@keyframes hr-room-spin{to{rotate:1turn}}
.hr-room-lobby{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column}
.hr-room-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:16px 16px 0}
.hr-room-grid.hr-room-many{grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.hr-room .hr-room-seat{position:relative;overflow:hidden;min-width:0;border-radius:var(--r-r);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:8px 6px;text-align:center}
.hr-room-grid .hr-room-seat{aspect-ratio:.7;background:var(--r-face);box-shadow:inset 0 0 0 1px var(--r-line)}
.hr-room-grid .hr-room-empty{background:none;box-shadow:inset 0 0 0 1.5px var(--r-line)}
.hr-room-grid button.hr-room-seat:focus-visible{outline-offset:-3px}
.hr-room-seat .hr-room-face{width:52px;height:52px;font-size:20px}
.hr-room-who{max-width:100%;min-width:0;line-height:1.25}
.hr-room-who b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-room-who small{font-size:13px;color:var(--r-sub);display:flex;align-items:center;justify-content:center;gap:3px}
.hr-room-who svg{width:15px;height:15px}
.hr-room-dim .hr-room-face,.hr-room-dim .hr-room-pic{opacity:.45;filter:grayscale(.8)}
.hr-room-pic{position:absolute;inset:0}.hr-room-pic img{width:100%;height:100%;object-fit:cover;object-position:50% 20%;display:block}
.hr-room-grid .hr-room-pictured{background:#0c1020;color:#fff;justify-content:flex-end;align-items:stretch;padding:0;text-align:start}
.hr-room-pictured .hr-room-face{position:absolute;top:6px;left:6px;width:30px;height:30px;font-size:14px;box-shadow:0 0 0 2px #fff}
.hr-room-pictured .hr-room-who{position:relative;padding:26px 8px 7px;background:linear-gradient(transparent,rgba(0,0,0,.86) 55%)}
.hr-room-pictured small{color:#fff;justify-content:flex-start}
.hr-room-pictured.hr-room-empty{justify-content:center;align-items:center}
.hr-room-pictured.hr-room-empty .hr-room-pic{opacity:.34}.hr-room-pictured.hr-room-empty .hr-room-who{padding:0;background:none;text-align:center}
.hr-room-pictured.hr-room-empty svg{position:relative}
.hr-room-ring{position:relative;height:392px;flex:none;overflow:hidden;--w:128px;--h:122px}
.hr-room-ring::before{content:"";position:absolute;left:50%;top:50%;width:62%;max-width:228px;aspect-ratio:1;translate:-50% -50%;border-radius:50%;background:var(--r-soft)}
.hr-room-ring .hr-room-seat{position:absolute;left:50%;top:50%;width:104px;min-height:44px;padding:0;overflow:visible;transform:translate(calc(-50% + cos(var(--a))*var(--w)),calc(-50% + sin(var(--a))*var(--h)))}
.hr-room-ring .hr-room-face{width:64px;height:64px;font-size:24px;box-shadow:0 0 0 4px var(--r-face)}
.hr-room-ring .hr-room-who{background:var(--r-face);border-radius:12px;padding:2px 9px;font-size:14px}
.hr-room-ring .hr-room-empty .hr-room-who{background:none;padding:0}
.hr-room-ring .hr-room-empty{gap:0;width:68px;height:68px;border-radius:50%;border:2px dashed var(--r-sub);background:var(--r-face)}
.hr-room-info{padding:16px 16px 28px;flex:1}
.hr-room-state{font-size:17px;font-weight:700;text-wrap:balance}
.hr-room-watching{color:var(--r-sub);margin-top:4px;overflow-wrap:anywhere}
.hr-room-rows{margin-top:12px}
.hr-room-rows>div,.hr-room .hr-room-rows>button{display:flex;width:100%;min-height:48px;align-items:center;gap:12px;border-top:1px solid var(--r-line);padding:6px 0}
.hr-room-rows>:last-child{border-bottom:1px solid var(--r-line)}
.hr-room-rows span:first-child{color:var(--r-sub);flex:none}.hr-room-rows span:nth-child(2){flex:1;min-width:0;font-weight:600}
.hr-room-rows svg{width:18px;color:var(--r-sub)}
.hr-room-lobby .hr-room-actions{position:sticky;bottom:0;background:var(--r-bg);z-index:1}
/* On a short screen rows go on under the buttons: they fade out there, with an arrow while there is more. */
.hr-room-lobby[data-more] .hr-room-actions::before{content:"";position:absolute;inset:auto 0 100%;height:40px;background:linear-gradient(transparent,var(--r-bg) 80%);pointer-events:none}
.hr-room-more.hr-room-more{display:none;position:absolute;bottom:calc(100% - 6px);left:calc(50% - 14px);width:28px;height:28px;flex:none;border-radius:50%;background:var(--r-ink);color:var(--r-bg);pointer-events:none;place-items:center}
.hr-room-more svg{width:18px;height:18px;transform:rotate(90deg)}
.hr-room-lobby[data-more] .hr-room-more{display:grid}
.hr-room-card{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:24px;text-align:center}
.hr-room-card h2{font-size:20px;line-height:1.3}.hr-room-card p{color:var(--r-sub)}.hr-room-card .hr-room-btn{margin-top:12px}
.hr-room-sheet{position:fixed;inset:auto 0 0;width:100%;max-width:none;margin:0;border:0;border-radius:20px 20px 0 0;padding:4px 16px max(20px,env(safe-area-inset-bottom));background:var(--r-face)}
.hr-room-sheet::backdrop{background:rgba(0,0,0,.5)}
.hr-room-sheet header{display:flex;align-items:center;justify-content:space-between;min-height:52px}.hr-room-sheet h2{font-size:18px}
.hr-room-sheet header button{width:44px;height:44px;display:grid;place-items:center;margin-right:-10px}
.hr-room-label{color:var(--r-sub);font-size:14px;padding:8px 0 6px}
.hr-room-seg{display:flex;background:var(--r-soft);border-radius:var(--r-r);padding:3px}
.hr-room .hr-room-seg button{flex:1;min-height:44px;padding:4px 6px;text-align:center;font-weight:600;border-radius:calc(var(--r-r) - 3px)}
.hr-room .hr-room-seg button[aria-pressed=true]{background:var(--r-ink);color:var(--r-face)}
.hr-room .hr-room-seg button:disabled{color:var(--r-sub);opacity:.6}
.hr-room-sheet>.hr-room-btn{width:100%;margin-top:16px}
.hr-room-watch>div{display:flex;align-items:center;gap:12px;padding:8px 16px;background:var(--r-face)}
.hr-room-watch p{flex:1;font-weight:700}
.hr-room-watch .hr-room-btn[aria-pressed=true]{background:var(--r-ink);color:var(--r-bg)}
.hr-room-again{background:var(--r-bg)}.hr-room-again p{padding:12px 16px 0;font-weight:700;text-align:center;overflow-wrap:anywhere}.hr-room-again p:empty{display:none}
.hr-room-ended{padding:0 16px 12px;font-weight:600}
:is(.hr-room-hold,.hr-room-ai)>div{display:flex;align-items:center;gap:12px;padding:9px 12px 9px 16px;background:#33220a;color:#fff1d6}
:is(.hr-room-hold,.hr-room-ai) p{flex:1;min-width:0;line-height:1.35;font-weight:700}
:is(.hr-room-hold,.hr-room-ai) span{display:block;font-size:14px;font-weight:400;font-variant-numeric:tabular-nums}
:is(.hr-room-hold,.hr-room-ai) .hr-room-btn{background:#ffc766;color:#2b1a00;padding:8px 14px}
.hr-room-ai>div{box-shadow:inset 0 -1px #6b4c1c}
.hr-room-dial{width:32px;height:32px;flex:none;border-radius:50%;background:conic-gradient(#7a5a28 calc(var(--p)*1turn),#ffc766 0);-webkit-mask:radial-gradient(circle,transparent 10px,#000 11px);mask:radial-gradient(circle,transparent 10px,#000 11px)}
.hr-room-recap>section{background:var(--r-face);border:1.5px solid var(--r-go);border-radius:var(--r-r);padding:4px 14px 12px;line-height:1.6}
.hr-room-recap header{display:flex;align-items:center;justify-content:space-between}.hr-room-recap h2{font-size:16px}
.hr-room-recap header button{width:44px;height:44px;display:grid;place-items:center;margin-right:-12px}
.hr-room-recap li b{display:block;font-size:14px;color:var(--r-sub)}.hr-room-recap ul{list-style:none;margin:0;padding:0;display:grid;gap:8px;max-height:min(200px,26vh);overflow:auto;overscroll-behavior:contain}.hr-room-recap li{overflow-wrap:anywhere}
.hr-room-recap section>p{margin-top:10px;font-size:14px;color:var(--r-sub)}
@container hr-room (min-width:600px){
.hr-room-start{display:grid;grid-template:1fr auto auto auto 1fr/1fr 1fr}.hr-room-start .hr-room-art{grid-row:1/6}
.hr-room-start>:not(.hr-room-art){grid-column:2;padding-inline:28px}.hr-room-start .hr-room-intro{grid-row:2}.hr-room-start .hr-room-actions{grid-row:3;flex-direction:column-reverse;align-items:stretch;padding-top:24px}.hr-room-start .hr-room-actions>*{flex:none}.hr-room-start :is(.hr-room-error,.hr-room-ended){grid-row:4}
.hr-room-lobby{display:grid;grid-template:minmax(0,1fr) auto auto/minmax(0,1fr) 288px;overflow:hidden}
.hr-room-table{grid-row:1/4;overflow:auto}.hr-room-grid{padding:20px;gap:10px;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:max-content;align-content:safe center}.hr-room-grid.hr-room-many{grid-template-columns:repeat(3,minmax(0,1fr))}.hr-room-grid .hr-room-seat{aspect-ratio:.95}.hr-room-grid.hr-room-many .hr-room-seat{aspect-ratio:1}
.hr-room-ring{height:100%;--w:158px;--h:146px}.hr-room-ring::before{max-width:260px}.hr-room-ring .hr-room-face{width:72px;height:72px}
.hr-room-info,.hr-room-lobby .hr-room-actions,.hr-room-lobby .hr-room-error{grid-column:2;background:var(--r-face)}.hr-room-info{padding:24px 20px;overflow:auto}.hr-room-lobby .hr-room-error{padding:0 20px}
.hr-room-lobby .hr-room-actions{grid-row:3;padding:16px 20px 20px;flex-direction:column-reverse;align-items:stretch}.hr-room-lobby .hr-room-actions>*{flex:none}
.hr-room-lobby .hr-room-actions:has(.hr-room-wait){flex-direction:column}
.hr-room-state{font-size:18px}
.hr-room-sheet{inset:50% auto auto 50%;transform:translate(-50%,-50%);width:420px;height:fit-content;border-radius:var(--r-r);padding-bottom:20px}
}
@container hr-room (min-width:900px){
.hr-room-start{grid-template-columns:1.5fr 1fr}.hr-room-start>:not(.hr-room-art){padding-inline:40px}
.hr-room-lobby{grid-template-columns:minmax(0,1fr) 380px}.hr-room-grid{padding:28px;gap:14px;grid-template-columns:repeat(3,minmax(0,1fr))}.hr-room-grid.hr-room-many{grid-template-columns:repeat(4,minmax(0,1fr))}.hr-room-grid .hr-room-seat{aspect-ratio:.86}
.hr-room-ring{--w:200px;--h:168px}.hr-room-ring::before{max-width:330px}.hr-room-ring .hr-room-face{width:86px;height:86px}
.hr-room-info{padding:32px 28px}.hr-room-lobby .hr-room-actions{padding:20px 28px 28px;flex-direction:row;align-items:center}.hr-room-lobby .hr-room-actions:has(.hr-room-wait){flex-direction:row}.hr-room-lobby .hr-room-actions>*{flex:1}.hr-room-lobby .hr-room-actions .hr-room-btn--go,.hr-room-lobby .hr-room-wait{flex:1.6}.hr-room-state{font-size:21px}
}
@media (max-height:640px) and (max-width:599px){:is(.hr-room-hold,.hr-room-ai)>div{padding:2px 12px 2px 16px}:is(.hr-room-hold,.hr-room-ai) span{font-size:13px}}
@media (prefers-reduced-motion:reduce){.hr-room-spin{animation:none}}
}`;
