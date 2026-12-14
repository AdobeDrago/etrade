/* eslint-env node */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import test from 'node:test';
import vm from 'node:vm';
import { parseHTML } from 'linkedom';

async function harness(path, markup = '') {
  const { document, window } = parseHTML(`<html><body><main>${markup}</main></body></html>`);
  window.location = new URL(`https://demo--etrade--adobedrago.aem.page${path}`);
  window.origin = window.location.origin;
  window.SAMPLE_PAGEVIEWS_AT_RATE = 'off';
  const context = vm.createContext({
    document,
    window,
    URL,
    URLSearchParams,
    crypto: webcrypto,
    CustomEvent: window.CustomEvent,
    getComputedStyle: (node) => node.style,
  });
  const modules = new Map();
  async function moduleFor(url) {
    if (modules.has(url.href)) return modules.get(url.href);
    const module = new vm.SourceTextModule(await readFile(url, 'utf8'), {
      context,
      identifier: url.href,
      initializeImportMeta: (meta) => { meta.url = `${window.origin}/scripts/aem.js`; },
    });
    modules.set(url.href, module);
    await module.link((specifier, source) => moduleFor(new URL(specifier, source.identifier)));
    return module;
  }
  const layout = await moduleFor(new URL('../scripts/page-layout.js', import.meta.url));
  const sections = await moduleFor(new URL('../scripts/section-layout.js', import.meta.url));
  await layout.evaluate();
  await sections.evaluate();
  return { document, layout: layout.namespace, sections: sections.namespace.default };
}

test('demo navigation preserves tracking and anchors while application and external links stay authored', async () => {
  const { document, layout } = await harness('/home', `
    <a href="https://us.etrade.com/what-we-offer/our-accounts/brokerage-account.html?icid=home#fees">Brokerage</a>
    <a href="https://express.etrade.com/etx/rtao/ma/account-types/brokerage">Apply</a>
    <a href="https://us.etrade.com/what-we-offer/pricing-and-rates">Pricing</a>
    <a href="https://us.etrade.com.example.com/planning">External</a>
    <a href="mailto:hello@example.com">Email</a>
    <a href="http://[">Malformed</a>`);
  layout.default();
  layout.localizePageLinks(document);
  const links = [...document.querySelectorAll('a')];
  assert.equal(links[0].getAttribute('href'), '/what-we-offer/our-accounts/brokerage-account?icid=home#fees');
  assert.equal(links[1].getAttribute('href'), 'https://express.etrade.com/etx/rtao/ma/account-types/brokerage');
  assert.equal(links[2].getAttribute('href'), 'https://us.etrade.com/what-we-offer/pricing-and-rates');
  assert.equal(links[3].getAttribute('href'), 'https://us.etrade.com.example.com/planning');
  assert.equal(links[4].getAttribute('href'), 'mailto:hello@example.com');
  assert.equal(links[5].getAttribute('href'), 'http://[');
});

test('older pages get their layout without removing authored theme classes; unrelated routes stay untouched', async () => {
  const planning = await harness('/planning.html');
  planning.document.body.classList.add('dark');
  planning.layout.default();
  assert.equal(planning.document.body.className, 'dark etrade-page planning');
  const other = await harness('/bank');
  other.layout.default();
  assert.equal(other.document.body.className, '');
});

test('empty imported image placeholders leave link copy and valid authored media intact', async () => {
  const { document, layout } = await harness('/home', '<p><a href="/faq">See all FAQs</a><img src="about:error" alt=""></p><img src="/real.jpg" alt="Authored image">');
  layout.default();
  assert.equal(document.querySelectorAll('img').length, 1);
  assert.equal(document.querySelector('img').getAttribute('src'), '/real.jpg');
  assert.equal(document.querySelector('p').textContent, 'See all FAQs');
});

test('pricing introductions preserve rich copy and group only standalone actions once', async () => {
  const { document, layout } = await harness('/home', `
    <div class="section"><div class="default-content-wrapper">
      <h2>Pricing</h2><p>Rates include <a href="/fees">other fees</a>.</p>
      <p><a href="/pricing">See all pricing</a></p>
    </div><div><div class="cards-pricing"></div></div></div>`);
  const main = document.querySelector('main');
  layout.decoratePricingIntroductions(main);
  layout.decoratePricingIntroductions(main);
  const intro = main.querySelector('.pricing-intro');
  assert.equal(intro.firstElementChild.tagName, 'H2');
  assert.equal(intro.querySelectorAll('.pricing-intro-copy').length, 1);
  assert.equal(intro.querySelector('.pricing-intro-copy > p a').getAttribute('href'), '/fees');
  assert.equal(intro.querySelectorAll('.etrade-actions a').length, 1);
  assert.equal(intro.querySelector('.etrade-actions a').getAttribute('href'), '/pricing');
});

test('missing hero and audience transitions render once, while authored separators retain their settings', async () => {
  const { document, layout, sections } = await harness('/why-etrade', `
    <div class="section"><div><div class="hero-dark split"></div></div></div>
    <div class="section light"><div>Story</div></div>
    <div class="section dark"><div><div class="cards-icon"></div></div></div>
    <div class="section light"><div>Promos</div></div>`);
  layout.default();
  const main = document.querySelector('main');
  sections(main);
  sections(main);
  assert.equal(main.querySelectorAll('.separator').length, 2);
  assert.equal(main.querySelectorAll('[data-section-kind="separator"]').length, 2);
  main.querySelectorAll('[data-section-kind="separator"]').forEach((section) => {
    assert.equal(section.dataset.sectionStatus, 'initialized');
    assert.equal(section.style.display, 'none');
  });
  assert.equal(main.firstElementChild.dataset.separatorAfter, 'true');
  const settings = (block) => Object.fromEntries([...block.children].map((row) => (
    [...row.children].map((cell) => cell.textContent)
  )));
  assert.equal(settings(main.querySelector('.separator'))['First section color'], 'var(--color-surface-inverse)');
  assert.deepEqual([...main.querySelectorAll('.separator')].map((block) => settings(block)['Line break location']), ['35%', '50%']);
  const themed = await harness('/home', `
    <div class="section" style="--percent-35: 40%"><div><div class="hero-product"></div></div></div>
    <div class="section" style="--percent-75: 80%"><div><div class="columns-feature band"></div></div></div>
    <div class="section"><div>Content</div></div>`);
  themed.layout.default();
  themed.sections(themed.document.querySelector('main'));
  assert.deepEqual([...themed.document.querySelectorAll('.separator')].map((block) => settings(block)['Line break location']), ['40%', '80%']);
  assert.equal(settings(themed.document.querySelectorAll('.separator')[1])['First section color'], 'var(--color-surface-inverse-raised)');
  const existing = await harness('/planning', `
    <div class="section"><div><div class="hero-dark split"></div></div></div>
    <div class="section"><div><div class="separator"><div><div>Height</div><div>99px</div></div></div></div></div>
    <div class="section light"><div>Content</div></div>`);
  existing.layout.default();
  existing.sections(existing.document.querySelector('main'));
  assert.equal(existing.document.querySelectorAll('.separator').length, 1);
  assert.match(existing.document.querySelector('.separator').textContent, /99px/);
});

test('generated transitions follow each source section family without changing neighboring sections', async () => {
  const { document, layout, sections } = await harness('/home', `
    <div class="section" data-section-family="purple"><div><div class="hero-dark split"></div></div></div>
    <div class="section" data-section-family="charcoal"><div><div class="columns-feature band"></div></div></div>
    <div class="section"><div>Content</div></div>`);
  document.documentElement.dataset.pageTheme = 'charcoal';
  layout.default();
  const main = document.querySelector('main');
  sections(main);
  sections(main);
  assert.deepEqual([...main.querySelectorAll('.separator-container')]
    .map((section) => section.dataset.sectionFamily), ['purple', 'charcoal']);
  assert.equal(document.documentElement.dataset.pageTheme, 'charcoal');
  assert.equal(main.lastElementChild.dataset.sectionFamily, undefined);
  assert.equal(main.querySelectorAll('.separator').length, 2);
});

test('planning outlines its Total Wealth View feature and bends below its advisor band, not below articles', async () => {
  const { document, layout, sections } = await harness('/planning', `
    <div class="section"><div><div class="hero-dark split"></div></div></div>
    <div class="section light"><div><div class="columns-feature dark image-right"></div></div></div>
    <div class="section light"><div><div class="cards-article stages"></div></div></div>
    <div class="section"><div><div class="columns-feature dark media-first outline band overlap"></div></div></div>
    <div class="section light"><div><div class="cards-article carousel"></div></div></div>
    <div class="section light"><div><div class="accordion-faq"></div></div></div>`);
  layout.default();
  const main = document.querySelector('main');
  sections(main);
  const settings = (block) => Object.fromEntries([...block.children].map((row) => (
    [...row.children].map((cell) => cell.textContent)
  )));
  const transitions = [...main.querySelectorAll(':scope > .section')].map((section) => (
    section.querySelector('.separator') ? settings(section.querySelector('.separator')) : section.querySelector('div > div > div')?.className
  ));
  assert.deepEqual(transitions.map((entry) => (typeof entry === 'string' ? entry.split(' ')[0] : `${entry['First section color']} ${entry['Line break location']}`)), [
    'hero-dark',
    'var(--color-surface-inverse) 35%',
    'columns-feature',
    'var(--color-surface-page) 65%',
    'cards-article',
    'columns-feature',
    'var(--color-surface-inverse-raised) 35%',
    'cards-article',
    'accordion-faq',
  ]);
});

test('planning introductions put the heading beside its copy, with an outlined action for ideas', async () => {
  const { document, layout } = await harness('/planning', `
    <div class="section"><div class="default-content-wrapper"><h2>Choose accounts</h2><p>Options.</p></div><div><div class="cards-account"></div></div></div>
    <div class="section"><div class="default-content-wrapper"><h2>Create a plan</h2><p>Skip the <a href="/terms">frustration</a>.</p><p><a href="https://us.etrade.com/etx/pxy/planning">Get started</a></p></div><div><div class="columns feature-grid"></div></div></div>
    <div class="section"><div class="default-content-wrapper"><h2>Explore tools</h2><p>From retirement to college.</p></div><div><div class="cards-icon tools"></div></div></div>
    <div class="section"><div class="default-content-wrapper"><h2>Ideas</h2><p>Milestones.</p><p><a href="/life-stages">Explore life stage planning</a></p></div><div><div class="cards-article stages"></div></div></div>`);
  layout.default();
  const main = document.querySelector('main');
  layout.decoratePlanningIntroductions(main);
  layout.decoratePlanningIntroductions(main);
  const [choose, create, tools, ideas] = [...main.querySelectorAll('.default-content-wrapper')];
  assert.equal(choose.classList.contains('planning-intro'), false);
  [create, tools, ideas].forEach((intro) => {
    assert.ok(intro.classList.contains('planning-intro'));
    assert.equal(intro.firstElementChild.tagName, 'H2');
    assert.equal(intro.querySelectorAll('.planning-intro-copy').length, 1);
  });
  assert.equal(create.querySelector('.planning-intro-copy > p a').getAttribute('href'), '/terms');
  assert.ok(create.querySelector('.planning-intro-actions .etrade-action-primary .etrade-action-lock'));
  assert.equal(tools.querySelector('.planning-intro-actions'), null);
  assert.ok(ideas.querySelector('.planning-intro-actions .etrade-action-outline'));
  const other = await harness('/home', `
    <div class="section"><div class="default-content-wrapper"><h2>Tools</h2><p>Copy.</p></div><div><div class="cards-icon tools"></div></div></div>`);
  other.layout.default();
  other.layout.decoratePlanningIntroductions(other.document.querySelector('main'));
  assert.equal(other.document.querySelector('.planning-intro'), null);
});
