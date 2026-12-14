import loadStructuredCards from '../../scripts/structured-cards.js';
import decorateCardRates from '../../scripts/card-rates.js';
import { groupActions } from '../../scripts/actions.js';

/**
 * cards-account — grid of account cards, each with a top accent bar, an account
 * name, a short label/description, and one or two CTA links. No images.
 *
 * Expected authored structure (one row per card, single column):
 *   [ heading (account name), label/description paragraph(s), CTA link(s) ]
 */
export default async function decorate(block) {
  const structured = loadStructuredCards(block);
  if (structured) await structured;
  const rates = decorateCardRates(block);
  // Planning's account cards lead with a filled action, as on the reference.
  const primaryKind = document.body.classList.contains('planning') ? 'primary' : 'outline';
  const ul = document.createElement('ul');
  [...block.children].forEach((row) => {
    const cells = [...row.children];
    if (!cells.some((cell) => cell.textContent.trim() || cell.querySelector('img, picture, .icon'))) return;
    const li = document.createElement('li');
    const body = document.createElement('div');
    body.className = 'cards-account-body';
    cells.forEach((cell) => body.append(...cell.childNodes));
    li.append(body);

    const actions = groupActions(body, 'cards-account', primaryKind);
    if (actions.children.length) li.append(actions);

    ul.append(li);
  });
  block.replaceChildren(ul);
  block.hidden = !ul.children.length;
  await rates;
}
