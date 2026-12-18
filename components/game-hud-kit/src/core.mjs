// Headless helpers for official/game-hud-kit: where the components drawer links point,
// and the rows it lists. No DOM here, so Node tests cover every link the drawer can show.

const DEFAULT_SITE = 'sukisuki.ai';
// The site serves zh-Hant without a prefix; the guide site serves en without one.
const SITE_PREFIXED = ['zh-Hans', 'en', 'ja', 'ko'];
const GUIDE_PREFIXED = ['zh-Hant', 'zh-Hans', 'ja', 'ko'];
const LOCALES = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];

// The sites that serve the game pages and the guide; links only ever point at one of these.
const SITES = ['sukisuki.ai', 'sukisuki.chat', 'sukisuki.pro', 'hearthroom.club', 'qimengchat.com'];

/**
 * The site a card runs under: the known site the host belongs to (c<card>.<site>, www.,
 * play. and so on). Any other host, such as a local or preview one, uses the default.
 */
export function siteOf(hostname = '') {
  const host = String(hostname).toLowerCase().replace(/\.$/, '');
  return SITES.find((site) => host === site || host.endsWith('.' + site)) ?? DEFAULT_SITE;
}

const localeOf = (locale) => (LOCALES.includes(locale) ? locale : 'zh-Hant');

/** The component's page on the site, in the player's language. */
export function componentUrl(id, { hostname, locale } = {}) {
  const [source, name] = String(id).split('/');
  if (!name || !/^(official|community)$/.test(source)) throw new TypeError('Component ids look like official/<name>');
  const lang = localeOf(locale);
  const prefix = SITE_PREFIXED.includes(lang) ? `/${lang}` : '';
  return `https://${siteOf(hostname)}${prefix}/games/components/${source}/${name}`;
}

/** The guide for making game cards, on the site's CLI documentation host. */
export function guideUrl({ hostname, locale, path = 'guides/games/' } = {}) {
  const lang = localeOf(locale);
  const prefix = GUIDE_PREFIXED.includes(lang) ? `/${lang}` : '';
  return `https://cli.${siteOf(hostname)}${prefix}/${String(path).replace(/^\/+/, '')}`;
}

export const installCommand = (id) => `hearthroom component add ${id}`;

/**
 * Drawer rows from the card's list: [{ id, name, role, installCmd? }]. Rows keep the
 * card's order; a repeated id keeps its first row.
 */
export function drawerItems(components, { hostname, locale } = {}) {
  if (!Array.isArray(components)) throw new TypeError('components must be an array');
  const seen = new Set();
  const rows = [];
  for (const item of components) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue;
    seen.add(item.id);
    rows.push({
      id: item.id,
      name: String(item.name ?? item.id),
      role: String(item.role ?? ''),
      command: typeof item.installCmd === 'string' && item.installCmd ? item.installCmd : installCommand(item.id),
      href: componentUrl(item.id, { hostname, locale }),
    });
  }
  return rows;
}

/** Copy text to the clipboard; resolves false when the browser refuses, so the UI can offer selection. */
export async function copyText(text, clipboard = globalThis.navigator?.clipboard) {
  try {
    if (!clipboard?.writeText) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** The header's right-hand buttons, in order. Back is the barrier's own and is not listed here. */
export const HUD_BUTTONS = Object.freeze(['settings', 'sound', 'components']);

/**
 * Which right-hand buttons the header draws: settings needs settingsAction, sound needs audio,
 * components is on by default. buttons: { name: false } turns one off.
 */
export function headerButtons({ settingsAction, audio, buttons } = {}) {
  const off = buttons && typeof buttons === 'object' ? buttons : {};
  const has = { settings: !!settingsAction, sound: !!audio, components: true };
  return HUD_BUTTONS.filter((name) => has[name] && off[name] !== false);
}

/** An author icon: an element (cloned into the button) or SVG markup; anything else keeps the default. */
export function iconSource(custom, fallback) {
  if (custom && typeof custom === 'object' && custom.nodeType === 1 && typeof custom.cloneNode === 'function') return { node: custom };
  if (typeof custom === 'string' && custom.trim()) return { html: custom };
  return { html: fallback };
}
