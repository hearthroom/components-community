// Layered styles for official/game-flow-shell.
// Follows --chat-* tokens in dark & light themes, yields to --hr-game-strip-h
// and bottom-left floating capsule, sits below game-barrier (z=20) & hud drawer (z=30).

export const FLOW_CSS_ID = 'hr-comp-game-flow-shell-css';

export const FLOW_CSS_VARS = Object.freeze([
  '--hr-flow-bg',
  '--hr-flow-backdrop',
  '--hr-flow-surface',
  '--hr-flow-fg',
  '--hr-flow-muted',
  '--hr-flow-border',
  '--hr-flow-accent',
  '--hr-flow-accent-fg',
  '--hr-flow-danger',
  '--hr-flow-font',
  '--hr-flow-radius',
  '--hr-flow-top-offset',
]);

export const FLOW_CSS = `@layer hr-comp{
.hr-flow-root{position:relative;container-type:inline-size}
.hr-flow-layer{
  position:absolute;
  inset:0;
  z-index:18;
  display:flex;
  align-items:center;
  justify-content:center;
  box-sizing:border-box;
  overflow-y:auto;
  padding:calc(var(--hr-game-strip-h,0px) + var(--hr-flow-top-offset,16px)) 16px calc(68px + env(safe-area-inset-bottom,0px));
  background:var(--hr-flow-backdrop,color-mix(in srgb,var(--chat-modal-bg,var(--chat-bg,#141519)) 76%,transparent));
  backdrop-filter:blur(6px);
  -webkit-backdrop-filter:blur(6px);
  color:var(--hr-flow-fg,var(--chat-modal-text,var(--chat-text,#f5f5f7)));
  --_muted:var(--hr-flow-muted,color-mix(in srgb,var(--hr-flow-fg,var(--chat-modal-text,var(--chat-text,#f5f5f7))) 76%,var(--hr-flow-bg,var(--chat-modal-bg,var(--chat-bg,#18191f)))));
  font-family:var(--hr-flow-font,inherit);
  font-size:15px;
  line-height:1.5;
}
.hr-flow-layer[hidden]{display:none}
.hr-flow-card{
  display:flex;
  flex-direction:column;
  gap:14px;
  box-sizing:border-box;
  width:min(420px,100%);
  max-height:100%;
  margin:auto 0;
  padding:22px 20px;
  overflow-y:auto;
  border-radius:var(--hr-flow-radius,18px);
  border:1px solid var(--hr-flow-border,var(--chat-border,rgba(128,128,140,.28)));
  background:var(--hr-flow-bg,var(--chat-modal-bg,var(--chat-bg,#18191f)));
  color:var(--hr-flow-fg,var(--chat-modal-text,var(--chat-text,#f5f5f7)));
  box-shadow:0 16px 40px rgba(0,0,0,.32);
}
@container (min-width:600px){
  .hr-flow-layer{padding:calc(var(--hr-game-strip-h,0px) + var(--hr-flow-top-offset,24px)) 24px 24px}
  .hr-flow-card{width:min(460px,100%);padding:26px 26px}
}
.hr-flow-head{display:flex;flex-direction:column;gap:4px;text-align:center}
.hr-flow-title{margin:0;font-size:22px;font-weight:700;line-height:1.3;letter-spacing:-0.01em;outline:none;overflow-wrap:anywhere}
.hr-flow-subtitle{margin:0;font-size:14px;color:var(--_muted);overflow-wrap:anywhere}
.hr-flow-badge-row{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.hr-flow-badge{
  display:inline-flex;align-items:center;gap:6px;
  padding:4px 12px;border-radius:999px;font-size:13px;font-weight:600;
  border:1px solid var(--hr-flow-border,var(--chat-border,rgba(128,128,140,.28)));
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
}
.hr-flow-badge svg{width:16px;height:16px;flex:none}
.hr-flow-badge--victory{border-color:color-mix(in srgb,var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97))) 55%,transparent)}
.hr-flow-badge--defeat{border-color:color-mix(in srgb,var(--hr-flow-danger,var(--chat-danger,#e5484d)) 55%,transparent)}
.hr-flow-grade{
  display:inline-flex;align-items:center;justify-content:center;
  min-width:34px;height:34px;padding:0 10px;border-radius:999px;
  background:var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)));
  color:var(--hr-flow-accent-fg,#17171c);
  font-size:16px;font-weight:800;font-variant-numeric:tabular-nums;
}
.hr-flow-section{display:flex;flex-direction:column;gap:8px}
.hr-flow-label{margin:0;font-size:12px;font-weight:600;color:var(--_muted)}
.hr-flow-diffs{display:flex;flex-wrap:wrap;gap:8px}
.hr-flow-diff{
  flex:1 1 auto;min-width:0;min-height:44px;padding:6px 12px;
  border-radius:10px;
  border:1px solid var(--hr-flow-border,var(--chat-border,rgba(128,128,140,.28)));
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
  color:inherit;font:inherit;font-size:14px;font-weight:600;cursor:pointer;
}
.hr-flow-diff[aria-checked="true"]{
  border-color:var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)));
  background:color-mix(in srgb,var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97))) 18%,var(--hr-flow-surface,var(--chat-modal-surface,#24262e)));
}
.hr-flow-rules{
  margin:0;padding:10px 14px 10px 28px;
  border-radius:12px;
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
  font-size:14px;display:flex;flex-direction:column;gap:4px;
}
.hr-flow-stats{
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(120px,1fr));
  gap:8px;
}
.hr-flow-stats[data-count="1"]{grid-template-columns:1fr}
.hr-flow-stats[data-count="2"],.hr-flow-stats[data-count="4"]{grid-template-columns:repeat(2,minmax(0,1fr))}
.hr-flow-stat{
  display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:12px;
  border:1px solid var(--hr-flow-border,var(--chat-border,rgba(128,128,140,.22)));
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
}
.hr-flow-stat__label{font-size:12px;color:var(--_muted)}
.hr-flow-stat__value{font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.hr-flow-summary{
  margin:0;padding:12px 14px;border-radius:12px;
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
  font-size:14px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;
}
.hr-flow-actions{display:flex;flex-direction:column;gap:8px}
.hr-flow-actions--row{flex-direction:row;flex-wrap:wrap}
.hr-flow-actions--row .hr-flow-btn{flex:1 1 120px}
.hr-flow-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;
  box-sizing:border-box;width:100%;min-height:44px;padding:8px 16px;
  border-radius:999px;font:inherit;font-size:15px;font-weight:600;cursor:pointer;
  transition:opacity .15s,transform .12s;
}
.hr-flow-btn:disabled{opacity:.58;cursor:default}
.hr-flow-btn--primary{
  border:0;
  background:var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)));
  color:var(--hr-flow-accent-fg,#17171c);
}
.hr-flow-btn--secondary{
  border:1px solid var(--hr-flow-border,var(--chat-modal-btn-border,var(--chat-border,rgba(128,128,140,.32))));
  background:var(--hr-flow-surface,var(--chat-modal-surface,transparent));
  color:var(--hr-flow-fg,var(--chat-modal-text,var(--chat-text,#f5f5f7)));
}
.hr-flow-btn--danger{
  border:0;
  background:var(--hr-flow-danger,var(--chat-danger,#e5484d));
  color:#ffffff;
}
.hr-flow-btn--ghost{
  border:0;background:transparent;
  color:var(--_muted);
  font-size:14px;
}
.hr-flow-btn:focus-visible,.hr-flow-diff:focus-visible,.hr-flow-input:focus-visible,.hr-flow-fallback-input:focus-visible{
  outline:2px solid var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)));
  outline-offset:2px;
}
.hr-flow-confirm,.hr-flow-panel{
  display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;
  border:1px solid var(--hr-flow-border,var(--chat-border,rgba(128,128,140,.28)));
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
}
.hr-flow-confirm[hidden],.hr-flow-panel[hidden],.hr-flow-alert[hidden],.hr-flow-fallback[hidden]{display:none}
.hr-flow-confirm__text{margin:0;font-size:14px}
.hr-flow-alert{
  display:flex;align-items:center;gap:8px;margin:0;padding:10px 12px;border-radius:10px;
  border:1px solid color-mix(in srgb,var(--hr-flow-danger,var(--chat-danger,#e5484d)) 45%,transparent);
  background:color-mix(in srgb,var(--hr-flow-danger,var(--chat-danger,#e5484d)) 12%,transparent);
  font-size:13px;line-height:1.45;
}
.hr-flow-alert::before{
  content:'';flex:none;width:8px;height:8px;border-radius:50%;
  background:var(--hr-flow-danger,var(--chat-danger,#e5484d));
}
.hr-flow-status{margin:0;font-size:13px;color:var(--_muted)}
.hr-flow-input,.hr-flow-fallback-input{
  box-sizing:border-box;width:100%;min-height:44px;padding:8px 10px;border-radius:10px;
  border:1px solid var(--hr-flow-border,var(--chat-border,rgba(128,128,140,.32)));
  background:var(--hr-flow-bg,var(--chat-modal-bg,var(--chat-bg,#18191f)));
  color:inherit;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;
}
.hr-flow-progress-wrap{display:flex;flex-direction:column;gap:8px}
.hr-flow-progress-meta{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;color:var(--_muted)}
.hr-flow-progress-pct{font-variant-numeric:tabular-nums;font-weight:600;color:inherit}
.hr-flow-progress{
  position:relative;width:100%;height:10px;border-radius:999px;overflow:hidden;
  background:var(--hr-flow-surface,var(--chat-modal-surface,var(--chat-surface,#24262e)));
}
.hr-flow-progress__fill{
  height:100%;width:0%;border-radius:999px;
  background:var(--hr-flow-accent,var(--chat-modal-accent,var(--chat-accent,#ff6d97)));
  transition:width .2s ease;
}
.hr-flow-progress--indeterminate .hr-flow-progress__fill{
  width:40%;
  animation:hr-flow-indeterminate 1.2s ease-in-out infinite;
}
@keyframes hr-flow-indeterminate{
  0%{transform:translateX(-110%)}
  100%{transform:translateX(260%)}
}
@media (prefers-reduced-motion:reduce){
  .hr-flow-btn,.hr-flow-progress__fill{transition:none}
  .hr-flow-progress--indeterminate .hr-flow-progress__fill{animation:none;width:100%;opacity:.45}
}
.hr-flow-layer:lang(ja) p,.hr-flow-layer:lang(ja) li{word-break:auto-phrase;line-break:strict}
.hr-flow-layer:lang(ko) p,.hr-flow-layer:lang(ko) li{word-break:keep-all}
}`;
