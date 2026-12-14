/*
 * Shared action decoration. This module has no imports: many blocks and scripts load it
 * at once, and the test harnesses link modules in parallel.
 */

/** An http(s) link's URL, or null for other schemes and malformed links. */
function webURL(link) {
  let url;
  try {
    url = new URL(link.getAttribute('href'), window.location.href);
  } catch (error) {
    return null;
  }
  return /^https?:$/.test(url.protocol) ? url : null;
}

/** Preview hosts count as E*TRADE. */
function isEtradeHost({ hostname }) {
  return hostname === window.location.hostname
    || hostname === 'etrade.com' || hostname.endsWith('.etrade.com');
}

/**
 * Links leaving E*TRADE open in a new tab. Preview hosts count as E*TRADE, but its
 * /speedbump/ exit pages (which forward to banks and other partners) count as external.
 */
export function isExternalLink(link) {
  const url = webURL(link);
  return !!url && (!isEtradeHost(url) || url.pathname.startsWith('/speedbump/'));
}

/** Normalize authored actions, including imported duplicate arrow links. */
function label(text) {
  return text.replace(/\barrow_forward\b:?/g, '')
    .replace(/\s*[→:>]\s*$/, '').replace(/\s+/g, ' ').trim();
}

export function standaloneAction(paragraph) {
  const links = [...paragraph.querySelectorAll('a[href]')];
  const [link] = links;
  if (!link || paragraph.querySelector('img, picture') || !label(link.textContent)) return null;
  if (link.closest('sup')) return null;
  if (/^(?:https?:\/\/|www\.|[\w-]+\.(?:com|org|net)\/)/i.test(link.textContent.trim())) return null;
  const icons = links.slice(1).every((other) => other.getAttribute('href') === link.getAttribute('href')
    && /^\s*:?(?:arrow_forward|→)[:\s]*$/.test(other.textContent));
  if (!icons || label(paragraph.textContent) !== label(link.textContent)) return null;
  link.textContent = label(link.textContent);
  links.slice(1).forEach((other) => other.remove());
  if (/arrow_forward/.test(link.title)) link.title = link.textContent;
  return link;
}

const actionIcons = {
  'etrade-action-icon': 'm12 4-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z',
  'etrade-action-lock': 'M18 8h-1V6a5 5 0 0 0-10 0v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2ZM9 6a3 3 0 0 1 6 0v2H9Zm4 10v2h-2v-2a2 2 0 1 1 2 0Z',
  'etrade-action-external': 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7ZM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7Z',
};

function appendIcon(link, className) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.classList.add(className);
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.setAttribute('focusable', 'false');
  const path = document.createElementNS(icon.namespaceURI, 'path');
  path.setAttribute('d', actionIcons[className]);
  icon.append(path);
  link.append(icon);
}

/** Destinations behind the E*TRADE log-on, other than the log-on pages themselves. */
function requiresLogOn(link) {
  const url = webURL(link);
  return url?.hostname === 'us.etrade.com' && /^\/(?:etx\/pxy|e\/t)\//.test(url.pathname)
    && !/login/i.test(url.pathname);
}

/** Another site's host. Speedbump pages are E*TRADE pages and open in place. */
function leavesEtrade(link) {
  const url = webURL(link);
  return !!url && !isEtradeHost(url);
}

export function decorateAction(link, kind, prefix) {
  const variant = kind || 'secondary';
  link.classList.remove(
    'button',
    'primary',
    'secondary',
    'accent',
    'etrade-action-primary',
    'etrade-action-secondary',
    'etrade-action-outline',
  );
  link.classList.add('etrade-action', `etrade-action-${variant}`);
  if (prefix) link.classList.add(`${prefix}-${variant}`);
  link.removeAttribute('role');
  // Button actions to another site open in a new tab and say so with an icon.
  const external = variant !== 'secondary' && leavesEtrade(link);
  if (external) link.setAttribute('target', '_blank');
  if (link.getAttribute('target') === '_blank') {
    const rel = (link.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
    link.setAttribute('rel', [...new Set([...rel, 'noopener', 'noreferrer'])].join(' '));
  }
  Object.keys(actionIcons).forEach((name) => link.querySelectorAll(`.${name}`).forEach((icon) => icon.remove()));
  if (variant === 'secondary') appendIcon(link, 'etrade-action-icon');
  if (variant !== 'secondary' && requiresLogOn(link)) appendIcon(link, 'etrade-action-lock');
  if (external) appendIcon(link, 'etrade-action-external');
  return link;
}

export function groupActions(content, prefix, primaryKind = 'primary') {
  // Imports may serialize standalone actions as bare anchors or formatted links.
  [...content.children].forEach((node) => {
    if (!node.matches('a, strong, b, em')) return;
    const probe = document.createElement('p');
    probe.append(node.cloneNode(true));
    if (!standaloneAction(probe)) return;
    const paragraph = document.createElement('p');
    node.replaceWith(paragraph);
    paragraph.append(node);
  });
  [...content.querySelectorAll(':scope > br')].forEach((br) => {
    if (br.previousElementSibling?.matches('p') && br.nextElementSibling?.matches('p')
      && standaloneAction(br.previousElementSibling) && standaloneAction(br.nextElementSibling)) {
      br.remove();
    }
  });
  const actions = document.createElement('div');
  actions.className = `etrade-actions ${prefix}-actions`;
  [...content.querySelectorAll(':scope > p')].forEach((paragraph) => {
    const link = standaloneAction(paragraph);
    if (!link) return;
    if (!actions.children.length) paragraph.before(actions);
    // Explicit author formatting wins over the automatic first/next action treatment.
    let kind = actions.children.length ? 'secondary' : primaryKind;
    if (link.classList.contains('button')) {
      kind = link.classList.contains('secondary') ? 'outline' : 'primary';
    }
    decorateAction(link, kind, prefix);
    actions.append(link);
    paragraph.remove();
  });
  return actions;
}
