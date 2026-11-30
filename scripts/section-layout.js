import { buildBlock } from './aem.js';

/** Keep decorative transitions separate from EDS content section grouping. */
export default function decorateSectionBoundaries(main) {
  const first = main.querySelector(':scope > .section');
  const transitions = first?.querySelector('.hero-dark.split, .hero-product')
    ? [{ previous: first, firstColor: 'var(--color-surface-inverse)', bend: 35 }] : [];
  if (document.body.classList.contains('why-etrade')) {
    main.querySelectorAll(':scope > .section.dark:has(.cards-icon)').forEach((previous) => {
      transitions.push({ previous, firstColor: 'var(--color-surface-inverse-raised)', bend: 50 });
    });
  }
  const page = [...document.body.classList].find((name) => ['planning', 'brokerage', 'homepage'].includes(name));
  // Planning outlines the Total Wealth View feature; its band is the advisor feature.
  const outlines = new Map([
    ['planning', '.columns-feature:not(.band)'],
    ['brokerage', '.cards-article'],
    ['homepage', '.widget-calculator, .cards-award'],
  ]).get(page);
  if (outlines) {
    main.querySelectorAll(':scope > .section').forEach((previous) => {
      if (previous.querySelector(outlines)) {
        transitions.push({
          previous, firstColor: 'var(--color-surface-page)', bend: page === 'planning' ? 65 : 50,
        });
      }
    });
  }
  const bandBend = new Map([['homepage', 75], ['planning', 35]]).get(page);
  if (bandBend) {
    main.querySelectorAll(':scope > .section:has(.columns-feature.band)').forEach((previous) => {
      transitions.push({ previous, firstColor: 'var(--color-surface-inverse-raised)', bend: bandBend });
    });
  }
  transitions.forEach(({ previous, firstColor, bend }) => {
    const next = previous.nextElementSibling;
    if (!document.body.classList.contains('etrade-page') || !next
      || next.querySelector('.separator')) return;
    const section = document.createElement('div');
    section.className = 'section separator-container';
    // This sibling must resolve surface tokens in the source section's family.
    if (previous.dataset.sectionFamily) {
      section.dataset.sectionFamily = previous.dataset.sectionFamily;
    }
    section.dataset.sectionStatus = 'initialized';
    section.style.display = 'none';
    const wrapper = document.createElement('div');
    const bendValue = getComputedStyle(previous).getPropertyValue(`--percent-${bend}`).trim() || `${bend}%`;
    wrapper.append(buildBlock('separator', [
      ['First section color', firstColor], ['Second section color', 'var(--color-surface-page)'],
      ['Line break location', bendValue], ['Height', '81px'], ['Mobile height', '45px'],
    ]));
    section.append(wrapper);
    previous.after(section);
  });
  const sections = [...main.querySelectorAll(':scope > .section')].filter((section) => {
    // Backend metadata can leave an empty trailing section with no authored style.
    if (!section.children.length && !section.textContent.trim() && section.classList.length === 1
      && !section.hasAttribute('data-section-layout') && !section.id) {
      section.remove();
      return false;
    }
    return true;
  });
  sections.forEach((section, index) => {
    const blocks = [...section.querySelectorAll('.separator, .floating-dock')];
    const dedicated = blocks.length === 1 && section.children.length === 1
      && section.firstElementChild.children.length === 1;
    if (!dedicated) return;
    const kind = blocks[0].classList.contains('separator') ? 'separator' : 'overlay';
    section.dataset.sectionKind = kind;
    if (kind !== 'separator') return;
    if (sections[index - 1]) sections[index - 1].dataset.separatorAfter = 'true';
    if (sections[index + 1]) sections[index + 1].dataset.separatorBefore = 'true';
  });
}
