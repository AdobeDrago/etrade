import { groupActions } from './actions.js';
import decorateSectionBoundaries from './section-layout.js';
import decorateSectionAuthoring from './section-authoring.js';
import decoratePageTheme from './page-theme.js';
import decorateDisclosureReferences from './disclosure-references.js';
import { refreshDisclosureSets } from './disclosure-refresh.js';
import decoratePageLayout, {
  localizePageLinks,
  decoratePricingIntroductions,
  decoratePlanningIntroductions,
  decoratePageActions,
} from './page-layout.js';
import isDemoHelperHost from './demo-host.js';
import startTracking, { decorateTrackingLinks } from './tracking.js';
import startCookieBanner, { cookieBannerRequested } from './cookie-banner.js';
import {
  loadHeader,
  loadFooter,
  decorateIcons,
  decorateSections,
  decorateBlocks,
  decorateTemplateAndTheme,
  waitForFirstImage,
  loadSection,
  loadSections,
  loadCSS,
  buildBlock,
  decorateBlock,
  loadBlock,
  getMetadata,
} from './aem.js';

if (window.trustedTypes && window.trustedTypes.createPolicy) {
  const innerTT = window.trustedTypes.createPolicy('tt-inner', {
    createHTML: (s) => s, // avoid stack overflow
  });

  window.trustedTypes.createPolicy('default', {
    createHTML: (input, type, sink) => {
      let processedInput = input;
      if (/srcdoc\s*=/i.test(processedInput)) {
        const doc = new DOMParser().parseFromString(innerTT.createHTML(processedInput), 'text/html');
        doc.querySelectorAll('iframe[srcdoc]').forEach((el) => el.removeAttribute('srcdoc'));
        processedInput = doc.body.innerHTML;
      }
      if (sink.includes('createContextualFragment') || sink.includes('Document write')) {
        const doc = new DOMParser().parseFromString(innerTT.createHTML(processedInput), 'text/html');
        doc.querySelectorAll('script').forEach((el) => el.remove());
        processedInput = doc.body.innerHTML;
      }
      return processedInput;
    },
    createScriptURL: (input) => input,
    createScript: (input) => input,
  });
}

/**
 * load fonts.css and set a session storage flag
 */
async function loadFonts() {
  await loadCSS(`${window.hlx.codeBasePath}/styles/fonts.css`);
  try {
    if (!window.location.hostname.includes('localhost')) sessionStorage.setItem('fonts-loaded', 'true');
  } catch (e) {
    // do nothing
  }
}

/**
 * Turns `/widgets/...` links into widget blocks.
 * @param {Element} main The container element
 */
function buildWidgetAutoBlocks(main) {
  const widgetLinks = [...main.querySelectorAll('a[href*="/widgets/"]')];
  widgetLinks.forEach((link) => {
    if (link.closest('.widget')) return;
    const newLink = link.cloneNode(true);
    const widgetBlock = buildBlock('widget', { elems: [newLink] });
    const p = link.closest('p');
    if (
      p
      && p.querySelectorAll('a').length === 1
      && p.querySelector('a') === link
      && p.textContent.trim() === link.textContent.trim()
    ) {
      p.replaceWith(widgetBlock);
    } else {
      link.replaceWith(widgetBlock);
    }
  });
}

/** Converts the imported sticky CTA paragraphs into an authored floating dock. */
function buildFloatingDockAutoBlock(main) {
  main.querySelectorAll('a[href*="stickyCTA_LTO"]').forEach((offer) => {
    const links = offer.closest('p');
    if (offer.closest('.floating-dock') || !links) return;
    const primary = links.nextElementSibling;
    if (!primary?.matches('p') || !primary.querySelector('a[href*="stickyCTA_openaccount"]')) return;
    const toggle = primary.nextElementSibling;
    const dock = buildBlock('floating-dock', { elems: [...links.querySelectorAll('a'), ...primary.querySelectorAll('a')] });
    links.replaceWith(dock);
    primary.remove();
    if (toggle?.matches('p') && /^\[\s*\]\s*add$/.test(toggle.textContent.trim())) toggle.remove();
  });
}

/**
 * Builds all synthetic blocks in a container element.
 * @param {Element} main The container element
 */
function buildAutoBlocks(main) {
  try {
    buildFloatingDockAutoBlock(main);
    // auto load `*/fragments/*` references
    const fragments = [...main.querySelectorAll('a[href*="/fragments/"]')].filter((f) => !f.closest('.fragment'));
    if (fragments.length > 0) {
      // eslint-disable-next-line import/no-cycle
      import('../blocks/fragment/fragment.js').then(({ loadFragment }) => {
        fragments.forEach(async (fragment) => {
          try {
            const { pathname } = new URL(fragment.href);
            const frag = await loadFragment(pathname);
            fragment.parentElement.replaceWith(...frag.children);
            decorateDisclosureReferences(main);
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('Fragment loading failed', error);
          }
        });
      });
    }
    buildWidgetAutoBlocks(main);
    decorateDisclosureReferences(main);
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Auto Blocking failed', error);
  }
}

/**
 * Whether every nonempty text node has the requested formatting.
 * DA can put marks either inside or outside the anchor, depending on editing order.
 */
function hasLinkFormatting(link, paragraph, selector) {
  for (let parent = link.parentElement; parent && parent !== paragraph;
    parent = parent.parentElement) {
    if (parent.matches(selector)) return true;
  }
  const formatted = (node) => {
    if (node.nodeType === 3) return !node.textContent.trim();
    if (node.nodeType === 1 && node.matches(selector)) return true;
    return [...node.childNodes].every(formatted);
  };
  return formatted(link);
}

/**
 * Decorates formatted links to style them as buttons.
 * @param {HTMLElement} main The main container element
 */
function decorateButtons(main) {
  main.querySelectorAll('p a[href]').forEach((a) => {
    a.title = a.title || a.textContent;
    const p = a.closest('p');
    const text = a.textContent.trim();

    // quick structural checks
    if (!text || p.querySelector('img, picture') || p.querySelectorAll('a[href]').length !== 1
      || p.textContent.trim() !== text) return;

    // skip URL display links
    try {
      if (new URL(a.getAttribute('href'), window.location).href
        === new URL(text, window.location).href) return;
    } catch { /* continue */ }

    // require authored formatting for buttonization
    const strong = hasLinkFormatting(a, p, 'strong, b');
    const em = hasLinkFormatting(a, p, 'em, i');
    if (!strong && !em) return;

    p.classList.add('button-wrapper');
    a.classList.remove('primary', 'secondary', 'accent');
    const variant = strong ? 'primary' : 'secondary';
    a.classList.add('button', strong && em ? 'accent' : variant);
    // Consume formatting without replacing the anchor or discarding adjacent nodes.
    a.querySelectorAll('strong, b, em, i').forEach((mark) => mark.replaceWith(...mark.childNodes));
    for (let parent = a.parentElement; parent && parent !== p;) {
      const next = parent.parentElement;
      if (parent.matches('strong, b, em, i')) parent.replaceWith(...parent.childNodes);
      parent = next;
    }
  });
}

/**
 * Decorates the main element.
 * @param {Element} main The main element
 */
export function decorateMain(main) {
  decorateTrackingLinks(main, window.location.href);
  decorateIcons(main);
  buildAutoBlocks(main);
  decorateSections(main);
  decorateSectionAuthoring(main);
  decorateSectionBoundaries(main);
  decorateBlocks(main);
  decorateButtons(main);
  // Before the sections load, so the split headings do not shift the page.
  decoratePlanningIntroductions(main);
}

async function setupDisclosureHints(doc) {
  if (!doc.body?.classList.contains('quick-edit')) return;
  const { default: mountHints } = await import('./disclosure-hints.js');
  await loadCSS(`${window.hlx.codeBasePath}/styles/disclosure-hints.css`);
  mountHints(doc, window);
}

/** DA calls this for settled inline edits and scoped view updates, including detached DOM. */
export async function reloadEditable(main) {
  decorateMain(main);
  await loadSections(main);
  await refreshDisclosureSets(main.ownerDocument);
  // Newly loaded disclosure blocks must exist before table and section citations resolve.
  decorateDisclosureReferences(main);
  await setupDisclosureHints(main.ownerDocument);
}

/**
 * Loads everything needed to get to LCP.
 * @param {Element} doc The container element
 */
async function loadEager(doc) {
  document.documentElement.lang = 'en';
  decorateTemplateAndTheme();
  decoratePageTheme();
  if (/^\/library\/blocks\/[^/]+\/?$/.test(window.location.pathname)) {
    const { default: mountLibraryPreview } = await import('./library-preview.js');
    if (mountLibraryPreview(doc, window)) {
      await loadCSS(`${window.hlx.codeBasePath}/styles/library-preview.css`);
    }
  }
  decoratePageLayout();
  const main = doc.querySelector('main');
  if (main) {
    decorateMain(main);
    const firstSection = main.querySelector('.section');
    if (firstSection) await loadSection(firstSection, waitForFirstImage);
  }
  document.body.classList.add('appear');

  try {
    /* if desktop (proxy for fast connection) or fonts already loaded, load fonts.css */
    if (window.innerWidth >= 900 || sessionStorage.getItem('fonts-loaded')) {
      loadFonts();
    }
  } catch (e) {
    // do nothing
  }
}

/**
 * Loads everything that doesn't need to be delayed.
 * @param {Element} doc The container element
 */
async function loadLazy(doc) {
  loadHeader(doc.querySelector('body > header'));

  const main = doc.querySelector('main');
  await loadSections(main);
  decoratePricingIntroductions(main);
  if (doc.body.classList.contains('etrade-page')) decoratePageActions(main);
  if (doc.body.classList.contains('homepage')) {
    main.querySelectorAll('.default-content-wrapper').forEach((content) => {
      const secondary = content.closest('.awards-section')
        || content.closest('.section')?.querySelector('.accordion-faq');
      groupActions(content, 'homepage', secondary ? 'secondary' : 'primary');
    });
  }

  const { hash } = window.location;
  const element = hash ? doc.getElementById(hash.substring(1)) : false;
  if (hash && element) element.scrollIntoView();

  await loadFooter(doc.querySelector('body > footer'));
  localizePageLinks(doc);
  const disclosurePath = getMetadata('disclosures');
  if (disclosurePath && !doc.querySelector('.disclosures')) {
    const link = document.createElement('a');
    link.href = disclosurePath;
    const disclosures = buildBlock('disclosures', { elems: [link] });
    const region = document.createElement('aside');
    region.setAttribute('aria-label', 'Important disclosures');
    region.append(disclosures);
    doc.querySelector('body > footer').after(region);
    decorateBlock(disclosures);
    await loadBlock(disclosures);
  }
  if (hash) doc.getElementById(hash.substring(1))?.scrollIntoView();

  await setupDisclosureHints(doc);

  loadCSS(`${window.hlx.codeBasePath}/styles/lazy-styles.css`);
  loadFonts();
}

/**
 * Loads everything that happens a lot later,
 * without impacting the user experience.
 */
function loadDelayed(realConsent = false) {
  if (!realConsent) import('./consent-check.js');
  // Load controls only on the explicitly enabled demo preview and development hosts.
  if (isDemoHelperHost(window.location.hostname)) {
    import('./demo-helper.js').then(async ({ default: mountDemoHelper }) => {
      await loadCSS(`${window.hlx.codeBasePath}/styles/demo-helper.css`);
      mountDemoHelper();
    });
  }
  // load anything that can be postponed to the latest here
}

async function loadPage() {
  startTracking(document, window);
  const cookieBanner = cookieBannerRequested(window.location.href);
  let performanceDemo;
  if (!cookieBanner && isDemoHelperHost(window.location.hostname)) {
    const { default: startPerformanceDemo } = await import('./demo-performance.js');
    performanceDemo = startPerformanceDemo(document, window);
    // Only the observed blocking bootstrap stage delays EDS decoration.
    await performanceDemo?.ready;
  }
  await loadEager(document);
  if (cookieBanner) startCookieBanner(document, window);
  await loadLazy(document);
  performanceDemo?.afterContent();
  loadDelayed(cookieBanner || performanceDemo?.config.profile === 'onetrust-real');
}

// Standalone block reviews own their lifecycle; fragments can still use decorateMain.
if (!document.documentElement.hasAttribute('data-block-review')) loadPage();
