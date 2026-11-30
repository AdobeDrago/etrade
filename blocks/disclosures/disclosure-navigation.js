const listening = new WeakSet();

/** Keep the native fragment jump and remember which occurrence the reader followed. */
export default function enableDisclosureReturn(doc) {
  if (listening.has(doc)) return;
  listening.add(doc);
  const win = doc.defaultView;
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'disclosures-return';
  button.textContent = 'Back to reference';
  let origin;

  function clear() {
    button.remove();
    origin = null;
  }

  function restore() {
    const { link, x, y } = origin;
    clear();
    if (link.isConnected) link.focus({ preventScroll: true });
    win.scrollTo({ left: x, top: y, behavior: 'instant' });
  }

  doc.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button > 0
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target.closest?.('sup.disclosures-reference > a[href^="#"]');
    if (!link || link.target || link.closest('[contenteditable="true"]')) return;
    const hash = link.getAttribute('href');
    const item = doc.getElementById(hash.slice(1));
    if (!item?.matches('.disclosures-items > li')) return;
    origin = {
      link, hash, url: win.location.href, x: win.scrollX, y: win.scrollY,
    };
    item.closest('.disclosures').append(button);
  });

  button.addEventListener('click', () => {
    if (!origin) return;
    if (win.location.href === origin.url) restore(); // A repeated jump to the same hash.
    else if (win.location.hash === origin.hash) win.history.back();
    else clear();
  });

  win.addEventListener('hashchange', () => {
    if (!origin || win.location.hash === origin.hash) return;
    if (win.location.href === origin.url) restore();
    else clear();
  });
  win.addEventListener('pagehide', clear);
}
