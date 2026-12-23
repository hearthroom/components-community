// Colours are the card's own (--chat-*). Everything sits in a layer, so a card's plain CSS wins.
export const DLC_CSS = `@layer hr-comp{
.hr-dlc{position:relative;container:hr-dlc/inline-size;box-sizing:border-box;width:100%;color:var(--chat-text,#f5f5f7);font-size:14px;line-height:1.5}
.hr-dlc:focus:not(:focus-visible){outline:none}
.hr-dlc:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:4px;border-radius:4px}
.hr-dlc *{box-sizing:border-box}
.hr-dlc-spoken{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.hr-dlc [hidden]{display:none}
.hr-dlc-title{margin:0;font-size:17px;font-weight:700;line-height:1.35}
.hr-dlc-lead{margin:4px 0 0;color:var(--chat-text-muted,#b4b8c5);font-size:13px;text-wrap:pretty}
.hr-dlc-notice{display:flex;align-items:flex-start;gap:4px;margin-top:12px;padding:10px 4px 10px 14px;border-radius:12px;background:color-mix(in srgb,var(--chat-accent,#ff6d97) 14%,var(--chat-surface,#1e1f24))}
.hr-dlc-notice[data-kind="failed"]{background:color-mix(in srgb,var(--chat-danger,#e5484d) 14%,var(--chat-surface,#1e1f24))}
.hr-dlc-notice>div{flex:1;min-width:0;padding:2px 0}
.hr-dlc-notice b{display:block;font-weight:700;overflow-wrap:anywhere}
.hr-dlc-notice p{margin:0;font-size:13px;overflow-wrap:anywhere;text-wrap:pretty}
.hr-dlc-close{flex:none;display:grid;place-items:center;width:44px;height:44px;margin:-6px 0;border:0;border-radius:50%;background:none;color:inherit;cursor:pointer}
.hr-dlc-close svg{width:16px;height:16px}
.hr-dlc-list{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:10px}
.hr-dlc-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px 12px;align-items:center;padding:10px 12px 10px 10px;border:1px solid var(--chat-border,rgba(255,255,255,.14));border-radius:14px;background:var(--chat-surface,#1e1f24)}
.hr-dlc-row[data-on="true"]{border-color:color-mix(in srgb,var(--chat-accent,#ff6d97) 55%,transparent)}
.hr-dlc-cover{width:72px;height:72px;border-radius:10px;overflow:hidden;display:grid;place-items:center;background:color-mix(in srgb,var(--chat-accent,#ff6d97) 16%,var(--chat-surface,#1e1f24));font-size:26px;font-weight:700;color:var(--chat-text,#f5f5f7)}
.hr-dlc-cover img{width:100%;height:100%;object-fit:cover;display:block}
.hr-dlc-cover svg{width:26px;height:26px}
.hr-dlc-name{font-size:15px;font-weight:700;line-height:1.4;overflow-wrap:anywhere}
.hr-dlc-summary{margin:2px 0 0;font-size:13px;color:var(--chat-text-muted,#b4b8c5);overflow-wrap:anywhere}
.hr-dlc-state{margin:4px 0 0;font-size:12px;color:var(--chat-text-muted,#b4b8c5);overflow-wrap:anywhere}
.hr-dlc-state b{font-weight:600;color:var(--chat-text,#f5f5f7)}
.hr-dlc-switch{display:grid;place-items:center;width:52px;height:44px;padding:0;border:0;background:none;cursor:pointer;border-radius:12px}
.hr-dlc-switch i{position:relative;width:46px;height:28px;border-radius:14px;background:color-mix(in srgb,var(--chat-text,#f5f5f7) 28%,transparent);transition:background .16s}
.hr-dlc-switch i::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .16s}
.hr-dlc-switch[aria-checked="true"] i{background:var(--chat-accent,#ff6d97)}
.hr-dlc-switch[aria-checked="true"] i::after{transform:translateX(18px)}
.hr-dlc-switch[aria-disabled="true"]{cursor:default;opacity:.5}
.hr-dlc-btn{min-height:44px;padding:0 16px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent,#ff6d97) 55%,transparent);background:color-mix(in srgb,var(--chat-accent,#ff6d97) 14%,transparent);color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.hr-dlc-notice .hr-dlc-btn{margin-top:8px}
.hr-dlc :is(button):focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-dlc-blank{margin:12px 0 0;padding:20px 16px;border:1px solid var(--chat-border,rgba(255,255,255,.14));border-radius:14px;background:var(--chat-surface,#1e1f24);text-align:center}
.hr-dlc-blank b{display:block;font-size:15px}
.hr-dlc-blank p{margin:4px 0 0;font-size:13px;color:var(--chat-text-muted,#b4b8c5);text-wrap:pretty}
.hr-dlc-blank .hr-dlc-btn{margin-top:12px}
.hr-dlc:lang(ja) :is(.hr-dlc-lead,.hr-dlc-state,.hr-dlc-notice p,.hr-dlc-blank p){word-break:auto-phrase}
.hr-dlc:lang(ko) :is(.hr-dlc-lead,.hr-dlc-state,.hr-dlc-notice p,.hr-dlc-blank p){word-break:keep-all}
@container hr-dlc (min-width:640px){.hr-dlc-list{grid-template-columns:1fr 1fr}.hr-dlc-row{align-content:center}}
@media (prefers-reduced-motion:reduce){.hr-dlc-switch i,.hr-dlc-switch i::after{transition:none}}
}`;
