// The rule lives with the shared actions, which must stay free of imports.
import { isExternalLink } from './actions.js';

export { isExternalLink };

/** Give external links target="_blank", and every new-tab link rel="noopener noreferrer". */
export default function openExternalLinks(container) {
  container.querySelectorAll('a[href]').forEach((link) => {
    if (isExternalLink(link)) link.target = '_blank';
    if (link.getAttribute('target') !== '_blank') return;
    const rel = (link.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
    link.setAttribute('rel', [...new Set([...rel, 'noopener', 'noreferrer'])].join(' '));
  });
}
