// Optional game-local controls. Mount in the positioned element containing the
// canvas (also in fullscreen). Never read or write the platform chat draft.
export function createStageText({ root, onEditing, onEvent }) {
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  const viewport = view?.visualViewport;
  let current = null;
  let display = null;
  let displayPosition = 'top';
  let disposed = false;

  function element(tag, style) {
    const el = doc.createElement(tag);
    Object.assign(el.style, style);
    return el;
  }

  function labels() {
    const lang = (root.closest?.('[lang]')?.lang || doc.documentElement.lang || 'en').toLowerCase();
    if (/^zh-(hans|cn|sg)/.test(lang)) return ['输入文字', '确定', '取消'];
    if (lang.startsWith('zh')) return ['輸入文字', '確定', '取消'];
    if (lang.startsWith('ja')) return ['テキストを入力', '決定', 'キャンセル'];
    if (lang.startsWith('ko')) return ['텍스트 입력', '확인', '취소'];
    return ['Enter text', 'OK', 'Cancel'];
  }

  const panel = {
    position: 'absolute', insetInline: '0', boxSizing: 'border-box',
    color: 'CanvasText', background: 'Canvas', font: '16px/1.4 system-ui, sans-serif',
    padding: '8px', overflowWrap: 'anywhere', pointerEvents: 'auto',
  };

  function layout() {
    if (!current && !display) return;
    const rect = root.getBoundingClientRect();
    const top = viewport ? Math.max(0, viewport.offsetTop - rect.top) : 0;
    const bottom = viewport ? Math.max(0, rect.bottom - viewport.offsetTop - viewport.height) : 0;
    const height = Math.max(0, rect.height - top - bottom);
    function place(el, position, maxHeight) {
      el.style.top = position === 'top' ? `${top}px` : 'auto';
      el.style.bottom = position === 'bottom' ? `${bottom}px` : 'auto';
      el.style.maxHeight = `${maxHeight}px`;
    }
    if (current) place(current.bar, current.position, height);
    if (display) {
      const side = displayPosition === current?.position
        ? (displayPosition === 'top' ? 'bottom' : 'top') : displayPosition;
      place(display, side, Math.max(0, height - (current?.bar.offsetHeight || 0)));
    }
  }

  let watch;
  function updateLayout() {
    if (!current && !display) {
      watch?.abort();
      watch = null;
      return;
    }
    if (!watch) {
      watch = new AbortController();
      const { signal } = watch;
      viewport?.addEventListener('resize', layout, { signal });
      viewport?.addEventListener('scroll', layout, { signal });
      view?.addEventListener?.('resize', layout, { signal });
      if (view?.ResizeObserver) {
        const observer = new view.ResizeObserver(layout);
        observer.observe(root);
        signal.addEventListener('abort', () => observer.disconnect());
      }
    }
    layout();
  }

  function show({ text, position } = {}) {
    if (disposed) return;
    if (!display) {
      display = element('div', { ...panel, zIndex: '1', whiteSpace: 'pre-wrap', overflow: 'auto' });
      display.dir = 'auto';
      root.append(display);
    }
    displayPosition = position === 'bottom' ? 'bottom' : 'top';
    display.textContent = text ?? '';
    updateLayout();
  }

  function hide() {
    display?.remove();
    display = null;
    updateLayout();
  }

  function editing(session, active) {
    if (session.active === active) return;
    session.active = active;
    onEditing?.(active);
  }

  function close() {
    if (!current) return;
    const session = current;
    current = null;
    const restore = session.bar.contains(doc.activeElement);
    session.controller.abort();
    session.bar.remove();
    updateLayout();
    // Both the engine callback and restoring focus can synchronously open a new editor.
    const afterRemoval = doc.activeElement;
    editing(session, false);
    if (restore && !current && doc.activeElement === afterRemoval && session.previous?.isConnected) {
      session.previous.focus({ preventScroll: true });
    }
  }

  // Call directly inside the player gesture. A second open silently replaces the first.
  function open({ value = '', label, placeholder, submitLabel, cancelLabel, position } = {}) {
    if (disposed) return;
    close();
    if (disposed || current) return;
    const [defaultLabel, submit, cancel] = labels();
    const bar = element('div', {
      ...panel, display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center',
      zIndex: '2', overflow: 'auto', paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
    });
    const field = element('input', {
      font: 'inherit', flex: '1 1 8em', minWidth: '0', boxSizing: 'border-box', minHeight: '44px',
    });
    field.type = 'text';
    field.dir = 'auto';
    field.enterKeyHint = 'done';
    field.value = value ?? '';
    field.placeholder = placeholder ?? '';
    field.setAttribute('aria-label', label || placeholder || defaultLabel);
    const initial = field.value;
    let last = initial;
    let composing = false;
    const controller = new AbortController();
    const { signal } = controller;
    const session = {
      bar, controller, active: false, previous: doc.activeElement,
      position: position === 'top' ? 'top' : 'bottom',
    };

    function change() {
      if (session !== current || composing || last === field.value) return;
      last = field.value;
      onEvent?.({ type: 'change', value: last });
    }

    function finish(type) {
      if (session !== current || (composing && type === 'submit')) return;
      const value = type === 'cancel' ? initial : field.value;
      close();
      if (!disposed) onEvent?.({ type, value });
    }

    function handleKey(event) {
      // Closing aborts the bar listeners before this key bubbles to the engine.
      event.stopPropagation();
      if (composing || event.isComposing || event.keyCode === 229) return;
      if (event.key !== 'Escape' && !(event.target === field && event.key === 'Enter')) return;
      event.preventDefault();
      if (!event.repeat) finish(event.key === 'Enter' ? 'submit' : 'cancel');
    }

    function button(text, type) {
      const el = element('button', {
        font: 'inherit', minHeight: '44px', minWidth: '44px', maxWidth: '100%', overflowWrap: 'anywhere',
      });
      el.type = 'button';
      el.textContent = text;
      el.addEventListener('keydown', handleKey, { signal });
      el.addEventListener('click', event => {
        event.stopPropagation();
        finish(type);
      }, { signal });
      return el;
    }

    bar.addEventListener('focusin', () => editing(session, true), { signal });
    bar.addEventListener('focusout', event => {
      if (!bar.contains(event.relatedTarget)) editing(session, false);
    }, { signal });
    for (const type of ['keydown', 'keypress', 'keyup', 'pointerdown', 'pointerup', 'click']) {
      bar.addEventListener(type, event => event.stopPropagation(), { signal });
    }
    field.addEventListener('compositionstart', () => { composing = true; }, { signal });
    field.addEventListener('compositionend', () => {
      composing = false;
      change();
    }, { signal });
    field.addEventListener('input', event => {
      if (!event.isComposing) change();
    }, { signal });
    field.addEventListener('keydown', handleKey, { signal });
    bar.append(field, button(cancelLabel || cancel, 'cancel'), button(submitLabel || submit, 'submit'));
    current = session;
    root.append(bar);
    updateLayout();
    field.focus({ preventScroll: true });
  }

  function destroy() {
    disposed = true;
    close();
    hide();
  }

  return { open, show, hide, close, destroy };
}
