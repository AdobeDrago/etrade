/* eslint-env node, es2022 */
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { DOMParser, parseHTML } from 'linkedom';
import { DOMParser as ProseParser, Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import {
  auditReferences, orderedEntries, pageDisclosurePath, parseSetSource,
  readSource, referenceMarkup, reorderedSource, resolveSetPath, saveOrder, sourceUrl, validateSet,
} from '../tools/plugins/disclosure-manager/model.js';
import { footerEntries, footerPreview, previewContent } from '../tools/plugins/disclosure-manager/preview.js';
import demoSdk from '../tools/plugins/disclosure-manager/demo.js';
import { planAffectedSources } from '../tools/plugins/disclosure-manager/inventory.js';
import { applyOperation, inspectRecovery, readOperation } from '../tools/plugins/disclosure-manager/operations.js';

// linkedom needs an explicit html wrapper; browser DOMParser adds one automatically.
class BrowserParser {
  // eslint-disable-next-line class-methods-use-this
  parseFromString(html, type) {
    return new DOMParser().parseFromString(/<html[\s>]/i.test(html) ? html : `<html>${html}</html>`, type);
  }
}
globalThis.DOMParser = BrowserParser;

const context = {
  org: 'adobedrago', repo: 'etrade', path: '/home', view: 'edit',
};
const path = '/disclosures/sets/homepage';
const entries = [
  { disclosureId: 'offer', fragment: '/disclosures/fragments/offer' },
  { disclosureId: 'fees', fragment: '/disclosures/fragments/fees' },
];

// DA Structured Content's real self-reference format, including extra authored data.
const source = `<body><header></header><main><div>
  <div class="da-form"><div><div><h3>x-schema-name</h3></div><div><p>disclosure-set</p></div></div>
    <div><div>customMetadata</div><div>keep me</div></div></div>
  <div class="disclosure-set">
    <div><div><h3 id="id">id</h3></div><div><p>homepage</p></div></div>
    <div><div><h3>introduction</h3></div><div><ul><li>self://#introduction-intro</li></ul></div></div>
    <div><div><h3>disclosures</h3></div><div><ul>
      <li><p>self://#disclosures-offer</p></li>
      <li>self://#disclosures-fees</li>
    </ul></div></div>
    <div><div>closing</div><div><ul><li>self://#closing-end</li></ul></div></div>
    <div><div>extra</div><div><p>Preserve &amp; protect this field</p></div></div>
  </div>
  <div class="introduction introduction-intro"><div><div>fragment</div><div>/disclosures/fragments/intro</div></div></div>
  <div class="disclosures disclosures-offer">
    <div><div><h3>disclosureId</h3></div><div><p>offer</p></div></div>
    <div><div>fragment</div><div>/disclosures/fragments/offer</div></div>
    <div><div>unknown</div><div><strong>Keep rich markup</strong></div></div>
  </div>
  <div class="disclosures disclosures-fees">
    <div><div>disclosureId</div><div>fees</div></div>
    <div><div>fragment</div><div>/disclosures/fragments/fees</div></div>
  </div>
  <div class="closing closing-end"><div><div>fragment</div><div>/disclosures/fragments/end</div></div></div>
</div></main><div class="da-metadata"><div>Preserve DA metadata</div></div><footer></footer></body>`;

test('page metadata supports backend blocks, authoring tables, and authored links', () => {
  assert.equal(pageDisclosurePath(`<body><main><div class="metadata"><div><div> Disclosures </div><div><p>${path}</p></div></div></div></main></body>`), path);
  assert.equal(pageDisclosurePath(`<table><tr><th colspan="2">Metadata</th></tr><tr><td>Disclosures</td><td><a href="${path}">Homepage set</a></td></tr></table>`), path);
  assert.equal(pageDisclosurePath('<html><head><meta name="disclosures" content="/set.json"></head><body></body></html>'), '/set.json');
  assert.equal(pageDisclosurePath('<body><main><p>No metadata</p></main></body>'), undefined);
});

test('set URLs resolve to same-site source paths and reject foreign and unsafe sources', () => {
  [path, `${path}.html`, `https://demo--etrade--adobedrago.aem.page${path}`,
    `https://main--etrade--adobedrago.aem.live${path}`,
    `https://da-sc.adobeaem.workers.dev/preview/adobedrago/etrade${path}`]
    .forEach((value) => assert.equal(resolveSetPath(value, context), path));
  assert.equal(resolveSetPath('/sets/example.json', context), '/sets/example.json');
  [undefined, '/homepage-disclosures', 'https://evil.example/set.json',
    'https://da-sc.adobeaem.workers.dev/preview/other/site/set', `${path}?x=1`, `${path}#anchor`]
    .forEach((value) => assert.throws(() => resolveSetPath(value, context)));
  ['/../private', '/nested/../private', '//evil.example/private', '/legal?other',
    '/legal#anchor', '/legal%2fother', '/legal//other', '/legal\\other', '/legal with spaces']
    .forEach((value) => assert.throws(() => sourceUrl(context, value)));
  assert.throws(() => sourceUrl({ org: 'org/other', repo: 'repo' }, path));
  assert.equal(sourceUrl(context, path), `https://admin.da.live/source/adobedrago/etrade${path}.html`);
});

test('HTML reordering preserves all other blocks, metadata, attributes and rich content', () => {
  const model = parseSetSource(source, path);
  assert.deepEqual(model.data.disclosures, entries);
  assert.deepEqual(validateSet(model), []);
  const html = reorderedSource(model, [1, 0]);
  assert.deepEqual(parseSetSource(html, path).data.disclosures, [...entries].reverse());
  const doc = new BrowserParser().parseFromString(html, 'text/html');
  const original = new BrowserParser().parseFromString(source, 'text/html');
  ['.da-form', '.introduction', '.closing', '.disclosures-offer', '.disclosures-fees', '.da-metadata']
    .forEach((selector) => {
      const actual = doc.querySelector(selector).outerHTML;
      const expected = original.querySelector(selector).outerHTML;
      assert.equal(actual, expected);
    });
  assert.ok(doc.querySelector('#id'));
  assert.match(html, /Preserve &amp; protect this field/);
  assert.equal(model.source, source);
  assert.deepEqual(model.data.disclosures, entries);
});

test('footer previews preserve rich text while removing active content and external requests', () => {
  const content = previewContent(`<body><main><div><h2 onclick="alert(1)">Trading terms</h2>
    <p>Read <strong>all terms</strong> and <a href="https://example.com" target="_top">details</a>.</p>
    <picture><source srcset="https://example.com/photo"><img src="https://example.com/logo" alt="Company logo" onerror="alert(1)"></picture>
    <iframe src="https://example.com"></iframe><script>alert(1)</script><style>body{display:none}</style>
    <div class="metadata">Hidden metadata</div><table style="background:url(https://example.com)"><tr><th scope="col">Fees</th><td colspan="2">Terms</td></tr></table>
  </div></main></body>`);
  assert.equal(content.title, 'Trading terms');
  assert.match(content.html, /<strong>all terms<\/strong>/);
  assert.match(content.html, /\[Company logo\]/);
  assert.match(content.html, /scope="col"/);
  assert.match(content.html, /colspan="2"/);
  assert.doesNotMatch(content.html, /onclick|onerror|https:|<script|<iframe|<style|Hidden metadata/);
  assert.equal(content.empty, false);
  assert.equal(previewContent('<body><main><div class="metadata">Metadata only</div></main></body>').empty, true);
  assert.equal(previewContent('<body><main><img src="/logo.svg"></main></body>').empty, false);
});

test('footer preview includes supporting content, numbers visible items and highlights stable IDs', () => {
  const model = parseSetSource(source, path);
  const fragments = new Map([
    ['/disclosures/fragments/intro', previewContent('<body><main><p>Introduction</p></main></body>')],
    ['/disclosures/fragments/offer', previewContent('<body><main><p>Offer terms</p></main></body>')],
    ['/disclosures/fragments/fees', previewContent('<body><main><p>Fee terms</p></main></body>')],
    ['/disclosures/fragments/end', previewContent('<body><main><p>Closing</p></main></body>')],
  ]);
  assert.deepEqual(footerEntries(model, [1, 0]).map((entry) => entry.path), [
    '/disclosures/fragments/intro', '/disclosures/fragments/fees', '/disclosures/fragments/offer', '/disclosures/fragments/end',
  ]);
  const html = footerPreview(model, [1, 0], fragments, new Set(['offer']), 'https://demo--etrade--adobedrago.aem.live');
  const doc = new BrowserParser().parseFromString(html, 'text/html');
  const items = [...doc.querySelectorAll('li')];
  assert.deepEqual(items.map((item) => [item.dataset.disclosureId, item.getAttribute('value')]), [['fees', '1'], ['offer', '2']]);
  assert.equal(doc.querySelector('.preview-selected').dataset.disclosureId, 'offer');
  assert.equal(doc.querySelector('.disclosures-intro').textContent, 'Introduction');
  assert.equal(doc.querySelector('.disclosures-closing').textContent, 'Closing');
  assert.match(doc.querySelector('meta[http-equiv]').content, /default-src 'none'/);
  assert.equal(doc.querySelectorAll('link').length, 2);
  fragments.set('/disclosures/fragments/fees', { html: '', empty: true });
  const skipped = new BrowserParser().parseFromString(footerPreview(model, [1, 0], fragments, new Set(), 'http://localhost:3000'), 'text/html');
  assert.equal(skipped.querySelectorAll('li').length, 1);
  assert.equal(skipped.querySelector('li').getAttribute('value'), '1');
  assert.equal(model.source, source);
  assert.deepEqual(model.data.disclosures, entries);
  const invalid = parseSetSource(source.replace('/disclosures/fragments/intro', 'https://outside.example/intro'), path);
  assert.match(validateSet(invalid)[0].message, /introduction entry 1/);
});

test('JSON reordering preserves schema envelope and unknown fields', () => {
  const payload = {
    metadata: { schemaName: 'disclosure-set', extra: true },
    data: {
      id: 'homepage',
      introduction: [{ fragment: '/intro' }],
      disclosures: entries,
      closing: [{ fragment: '/closing' }],
      extra: { nested: ['keep'] },
    },
  };
  const model = parseSetSource(JSON.stringify(payload), '/set.json');
  const reordered = JSON.parse(reorderedSource(model, [1, 0]));
  assert.deepEqual(reordered, {
    ...payload, data: { ...payload.data, disclosures: [...entries].reverse() },
  });
  assert.deepEqual(model.payload, payload);
  const bare = parseSetSource(JSON.stringify({ disclosures: entries, extra: true }), '/set.json');
  assert.equal(JSON.parse(reorderedSource(bare, [1, 0])).extra, true);
});

test('invalid IDs, duplicates, legacy numbers and incomplete orders cannot be saved', () => {
  const model = parseSetSource(JSON.stringify({
    disclosures: [
      ...entries, entries[0], { number: 4, fragment: '/legacy' },
      { disclosureId: 'a-b', fragment: '/bad' }, { disclosureId: 'bad', fragment: '/a/../b' },
    ],
  }), '/set.json');
  assert.equal(validateSet(model).length, 4);
  assert.throws(() => reorderedSource(model, [0, 1, 2, 3, 4, 5]), /Fix/);
  const valid = parseSetSource(source, path);
  [[0], [0, 0], [0, 2], [0, 0.5]].forEach((order) => {
    assert.throws(() => orderedEntries(valid, order));
  });
  const missing = source.replace('self://#disclosures-offer', 'self://#missing');
  assert.throws(() => parseSetSource(missing, path), /resolved/);
  assert.throws(() => parseSetSource(source.replace('<p>disclosure-set</p>', '<p>other-schema</p>'), path), /schema/);
});

test('numbered audit resolves namespaced markers to canonical IDs and targets', () => {
  const numbered = ['1', '2'].map((disclosureId) => ({ disclosureId, fragment: '/terms' }));
  const audit = auditReferences('<body><main><sup>homepage-1</sup><sup>2</sup>'
    + '<sup><a href="#disclosure-other-1">1</a></sup></main></body>', numbered, 'homepage');
  assert.equal(audit.references, 2);
  assert.equal(audit.issues.filter((issue) => issue.type !== 'ok').length, 0);
  assert.match(audit.issues[0].message, /#disclosure-homepage-1/);
  assert.match(audit.issues[1].message, /#disclosure-homepage-2/);
});

test('audit follows stable IDs across repeated, grouped, late, and reordered references', () => {
  const html = `<body><main><p><sup>offer</sup><sup>fees,offer</sup>
    <a href="#disclosure-offer"><sup>offer</sup></a>
    <sup><a href="#disclosure-fees">fees</a></sup>
    <sup>missing</sup><sup>fees,missing</sup><sup>1</sup>
    <sup><a href="https://example.com">other</a></sup>
    <a href="#disclosure-offer">Claim <sup>offer</sup></a></p>
    <div class="disclosures"><sup>legal</sup></div></main></body>`;
  const audit = auditReferences(html, entries);
  assert.equal(audit.references, 6);
  assert.equal(audit.issues.filter((issue) => issue.type === 'error').length, 3);
  assert.equal(audit.issues.filter((issue) => issue.type === 'warn').length, 0);
  const changed = auditReferences(html, [...entries].reverse());
  assert.match(changed.issues[0].message, /2 \(#disclosure-2\)/);
  const unknown = auditReferences('<body><main><sup>missing</sup></main></body>', entries);
  assert.equal(unknown.issues.filter((issue) => issue.type === 'warn').length, 2);
  assert.equal(referenceMarkup(['fees', 'offer', 'fees'], entries), '<sup>2,1</sup>');
  assert.throws(() => referenceMarkup(['missing'], entries));
  assert.throws(() => referenceMarkup(['offer<script>'], entries));
});

test('save uses the authenticated multipart Source API and leaves the page alone', async () => {
  const model = parseSetSource(source, path);
  const requests = [];
  const request = async (url, options = {}) => {
    requests.push({ url, options });
    return new Response(options.method === 'POST' ? '' : source);
  };
  const saved = await saveOrder(context, model, [1, 0], request);
  assert.deepEqual(saved.data.disclosures, [...entries].reverse());
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.cache, 'no-store');
  assert.equal(new URL(requests[0].url).pathname, new URL(sourceUrl(context, path)).pathname);
  assert.ok(new URL(requests[0].url).searchParams.has('nocache'));
  assert.equal(requests[1].url, sourceUrl(context, path));
  assert.equal(requests[1].options.method, 'POST');
  assert.equal(requests[1].options.body.get('data').type, 'text/html');
  assert.deepEqual(parseSetSource(await requests[1].options.body.get('data').text(), path).data.disclosures, [...entries].reverse());
});

test('changed sources and failed saves keep the original snapshot and never report success', async () => {
  const model = parseSetSource(source, path);
  let writes = 0;
  await assert.rejects(saveOrder(context, model, [1, 0], async (url, options = {}) => {
    if (options.method) writes += 1;
    return new Response(source.replace('keep me', 'changed'));
  }), /changed since loading/);
  assert.equal(writes, 0);
  await assert.rejects(saveOrder(context, model, [1, 0], async (url, options = {}) => (
    new Response(options.method ? '' : source, { status: options.method ? 403 : 200 })
  )), /403/);
  assert.equal(model.source, source);
  assert.deepEqual(model.data.disclosures, entries);
});

async function uiHarness(query = '', configureSdk = null, clipboard = null) {
  const base = new URL('../', import.meta.url);
  const entry = '/tools/plugins/disclosure-manager/disclosure-manager.js';
  const html = await readFile(new URL(`.${entry.replace(/\.js$/, '.html')}`, base), 'utf8');
  const { document, window } = parseHTML(html);
  window.location = new URL(`http://localhost:3000/tools/plugins/disclosure-manager/disclosure-manager.html?${configureSdk ? 'host=1' : 'demo=1'}${query}`);
  const hostSdk = configureSdk ? await demoSdk(() => {}) : undefined;
  if (hostSdk) { await configureSdk(hostSdk); window.parent = {}; }
  if (clipboard) {
    window.ClipboardItem = function ClipboardItem(types) { return { types }; };
  }
  const contextVm = vm.createContext({
    navigator: { clipboard },
    document,
    window,
    DOMParser: BrowserParser,
    URL,
    URLSearchParams,
    Response,
    FormData,
    Blob,
    structuredClone,
    console,
    crypto: webcrypto,
    TextEncoder,
    setTimeout,
    clearTimeout,
  });
  const modules = new Map();
  const hostModule = new vm.SyntheticModule(['default'], function initialize() {
    this.setExport('default', Promise.resolve(hostSdk));
  }, { context: contextVm });
  const moduleFor = (pathname) => {
    if (!modules.has(pathname)) {
      // Cache creation before reading so parallel imports share one module instance.
      modules.set(pathname, readFile(new URL(`.${pathname}`, base), 'utf8').then((code) => (
        new vm.SourceTextModule(code, {
          context: contextVm,
          identifier: `http://localhost:3000${pathname}`,
          importModuleDynamically: async (specifier, parent) => {
            if (specifier === 'https://da.live/nx/utils/sdk.js') {
              await hostModule.link(() => {});
              await hostModule.evaluate();
              return hostModule;
            }
            const child = await moduleFor(new URL(specifier, parent.identifier).pathname);
            if (child.status === 'unlinked') {
              await child.link((name, ref) => moduleFor(new URL(name, ref.identifier).pathname));
            }
            await child.evaluate();
            return child;
          },
        })
      )));
    }
    return modules.get(pathname);
  };
  const controller = await moduleFor(entry);
  // Let the VM link the static graph instead of linking shared dependencies concurrently.
  await controller.link((specifier, parent) => (
    moduleFor(new URL(specifier, parent.identifier).pathname)
  ));
  await controller.evaluate();
  await controller.namespace.default;
  return { document, window, sdk: hostSdk };
}

async function putSource(sdk, sourcePath, html) {
  const body = new FormData();
  body.append('data', new Blob([html], { type: 'text/html' }), 'source.html');
  await sdk.actions.daFetch(sourceUrl(sdk.context, sourcePath), { method: 'POST', body });
}

async function until(check) {
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (check()) return;
    // Each poll depends on the asynchronous UI operation completing.
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
  assert.fail('The UI did not finish its operation.');
}

test('demo UI reviews all affected sources before migrating and inserting grouped numbers', async () => {
  const { document, window } = await uiHarness();
  const byId = (id) => document.getElementById(id);
  const list = byId('disclosure-list');
  assert.match(byId('status').textContent, /Loaded 4/);
  assert.equal(list.children.length, 4);
  assert.equal(list.children[0].draggable, true);
  assert.match(byId('audit-summary').textContent, /4 matching reference\(s\) · 1 error/);
  const select = (position) => {
    const checkbox = list.children[position].querySelector('input');
    checkbox.checked = true;
    checkbox.dispatchEvent(new window.Event('change'));
  };
  select(1);
  select(0);
  assert.equal(byId('insert').disabled, false);
  list.children[0].querySelector('button[aria-label="Move offer down"]').click();
  assert.equal(list.children[0].querySelector('.entry-id').textContent, 'fees');
  assert.equal(byId('save').disabled, false);
  assert.equal(byId('insert').disabled, true);
  assert.match(byId('audit-summary').textContent, /Proposed order/);
  byId('save').click();
  await until(() => byId('change-review')?.hidden === false && !byId('confirm-save').disabled);
  assert.match(byId('review-paths').textContent, /\/home/);
  assert.match(byId('review-paths').textContent, /\/drafts\/offer/);
  assert.equal(list.children[0].querySelector('.entry-id').textContent, 'fees');
  byId('confirm-save').click();
  await until(() => /Demo changes saved/.test(byId('status').textContent));
  assert.equal(byId('save').disabled, true);
  assert.equal(byId('insert').disabled, false);
  byId('insert').click();
  assert.match(byId('demo-reference').textContent, /<sup>1,2<\/sup>/);
  assert.match(byId('changed-sources').textContent, /Preview/);
  byId('refresh').click();
  await until(() => /Loaded 4/.test(byId('status').textContent));
  assert.equal(list.children[0].querySelector('.entry-id').textContent, '1');
  assert.match(list.children[0].querySelector('.entry-path').textContent, /trading-fees/);
  document.querySelector('[data-panel="audit"]').click();
  assert.equal(byId('audit').hidden, false);
  assert.equal(byId('manage').hidden, true);
  assert.ok(byId('audit-output').querySelector('.error'));
});

test('copying a reference pastes grouped superscripts inline in a heading or paragraph', async () => {
  let copied;
  const clipboard = { write: async ([item]) => { copied = item.types; } };
  const { document, window } = await uiHarness('', (sdk) => {
    sdk.actions.sendHTML = () => assert.fail('Copy must leave the editor selection alone');
  }, clipboard);
  const byId = (id) => document.getElementById(id);
  const boxes = byId('disclosure-list').querySelectorAll('input');
  [1, 0].forEach((index) => {
    boxes[index].checked = true;
    boxes[index].dispatchEvent(new window.Event('change'));
  });
  byId('copy-reference').click();
  await until(() => /Copied/.test(byId('status').textContent));
  assert.equal(await copied['text/plain'].text(), '2,1');
  const markup = await copied['text/html'].text();
  assert.equal(markup, '<sup>2,1</sup>');
  const schema = new Schema({
    nodes: {
      doc: { content: 'block+' }, text: {}, paragraph: { group: 'block', content: 'text*' }, heading: { group: 'block', content: 'text*' },
    },
    marks: { sup: { parseDOM: [{ tag: 'sup' }] } },
  });
  const parser = ProseParser.fromSchema(schema);
  const slice = parser.parseSlice(new BrowserParser().parseFromString(`<body>${markup}</body>`, 'text/html').body);
  ['heading', 'paragraph'].forEach((tag) => {
    const doc = schema.node('doc', null, schema.node(tag, null, schema.text('Claim here')));
    const { tr } = EditorState.create({ doc });
    tr.replaceRange(6, 6, slice);
    assert.equal(tr.doc.childCount, 1);
    assert.equal(tr.doc.firstChild.type.name, tag);
    assert.equal(tr.doc.firstChild.textContent, 'Claim2,1 here');
    assert.equal(tr.doc.firstChild.child(1).marks[0].type.name, 'sup');
  });
  byId('disclosure-list').querySelector('button[aria-label="Move offer down"]').click();
  assert.equal(byId('copy-reference').disabled, true);
});

test('changing a proposed order invalidates its old change review', async () => {
  const { document } = await uiHarness();
  const byId = (id) => document.getElementById(id);
  byId('save').click();
  await until(() => byId('change-review')?.hidden === false && !byId('confirm-save').disabled);
  byId('disclosure-list').children[0].querySelector('button[aria-label="Move offer down"]').click();
  assert.equal(byId('change-review').hidden, true);
  assert.equal(byId('confirm-save').disabled, true);
});

test('compact rows retain full disclosure text and discard never writes the proposed order', async () => {
  let writes = 0;
  const { document, sdk } = await uiHarness('', (host) => {
    const request = host.actions.daFetch;
    host.actions.daFetch = (url, options) => {
      if (options?.method === 'POST') writes += 1;
      return request(url, options);
    };
  });
  const list = document.getElementById('disclosure-list');
  assert.equal(list.children[0].querySelector('.entry-title').textContent, 'Brokerage offer');
  assert.match(list.children[0].querySelector('details .entry-preview').textContent, /Account offer/);
  const preview = document.getElementById('footer-preview').closest('details');
  assert.ok(preview);
  assert.equal(preview.hasAttribute('open'), false);
  const original = await (await sdk.actions.daFetch(sourceUrl(context, '/disclosures/sets/homepage.json'))).text();
  list.children[0].querySelector('button[aria-label="Move offer down"]').click();
  document.getElementById('reset').click();
  assert.equal(list.children[0].querySelector('.entry-title').textContent, 'Brokerage offer');
  assert.equal(document.getElementById('reset').disabled, true);
  assert.equal(writes, 0);
  assert.equal(await (await sdk.actions.daFetch(sourceUrl(context, '/disclosures/sets/homepage.json'))).text(), original);
});

test('the fixed footer reports review, save and verification progress through slow requests', async () => {
  const { document, sdk } = await uiHarness('', () => {});
  const byId = (id) => document.getElementById(id);
  const originalRequest = sdk.actions.daFetch;
  let hold = (url) => new URL(url).pathname.endsWith('/home.html');
  let release;
  sdk.actions.daFetch = async (url, opts) => {
    if (hold?.(url, opts)) {
      hold = undefined;
      await new Promise((resolve) => { release = resolve; });
    }
    return originalRequest(url, opts);
  };

  byId('save').click();
  await until(() => release && Number(byId('activity-bar').getAttribute('value')) > 0);
  assert.match(byId('activity-detail').textContent, /of \d+ sources checked/);
  release();
  await until(() => !byId('confirm-save').disabled);
  assert.equal(byId('activity').hidden, true);

  release = undefined;
  hold = (url, opts) => opts?.method === 'POST' && !url.includes('/.da/');
  byId('confirm-save').click();
  assert.match(byId('status').textContent, /Checking for edits before saving/);
  assert.equal(byId('activity-bar').hasAttribute('value'), false);
  assert.equal(byId('cancel-review').disabled, true);
  await until(() => Boolean(release));
  assert.match(byId('status').textContent, /Saving changes/);
  assert.match(byId('activity-detail').textContent, /Source 1 of \d+ · \//);
  assert.equal(byId('activity-bar').getAttribute('value'), '0');

  document.querySelector('[data-panel="audit"]').click();
  assert.equal(byId('save-controls').hidden, true);
  assert.equal(byId('status').closest('footer').hidden, false);
  hold = () => byId('status').textContent.includes('Verifying saved changes');
  release();
  release = undefined;
  await until(() => Boolean(release));
  assert.equal(byId('activity').hidden, false);
  assert.equal(byId('activity-bar').hasAttribute('value'), false);
  release();
  await until(() => byId('status').classList.contains('success'));
  assert.match(byId('status').textContent, /Changes saved/);
  assert.equal(byId('activity').hidden, true);
});

test('save footer follows review and back without discarding the proposed order', async () => {
  const { document } = await uiHarness();
  const byId = (id) => document.getElementById(id);
  byId('disclosure-list').children[0].querySelector('button[aria-label="Move offer down"]').click();
  byId('save').click();
  await until(() => !byId('change-review').hidden && !byId('confirm-save').disabled);
  assert.equal(byId('order-actions').hidden, true);
  assert.equal(byId('review-actions').hidden, false);
  assert.equal(byId('disclosure-workspace').hidden, true);
  assert.match(byId('order-state').textContent, /Review/);
  byId('cancel-review').click();
  assert.equal(byId('order-actions').hidden, false);
  assert.equal(byId('review-actions').hidden, true);
  assert.equal(byId('disclosure-workspace').hidden, false);
  assert.match(byId('order-state').textContent, /Unsaved/);
  assert.equal(byId('disclosure-list').children[0].querySelector('.entry-id').textContent, 'fees');
});

test('helper selection feedback does not overwrite the manager save status', async () => {
  const { document } = await uiHarness('', (host) => { host.actions.getSelection = async () => ''; });
  const savedStatus = document.getElementById('status').textContent;
  document.getElementById('assistant-check').click();
  await until(() => /Select one superscript/.test(document.getElementById('assistant-status').textContent));
  assert.equal(document.getElementById('status').textContent, savedStatus);
  assert.equal(document.getElementById('disclosure-assistant').hidden, false);
});

test('a host without saveDocument requires acknowledgment before source review', async () => {
  const { document, sdk } = await uiHarness('', (host) => { delete host.actions.saveDocument; });
  const byId = (id) => document.getElementById(id);
  byId('save').click();
  await until(() => !byId('save').disabled);
  assert.equal(byId('saved-page-notice').hidden, false);
  assert.equal(byId('change-review').hidden, true);
  byId('saved-page').checked = true;
  byId('save').click();
  await until(() => byId('change-review').hidden === false);
  assert.equal(byId('confirm-save').disabled, false);
  sdk.demo.addSuperscript();
  assert.equal(byId('saved-page').checked, false);
  assert.equal(byId('change-review').hidden, true);
});

test('editing the page while the site scan runs requires a fresh review', async () => {
  const { document, sdk } = await uiHarness('', () => {});
  const byId = (id) => document.getElementById(id);
  const request = sdk.actions.daFetch;
  let resume;
  sdk.actions.daFetch = async (url, options) => {
    if (!resume && new URL(url).pathname.startsWith('/list/')) {
      await new Promise((resolve) => { resume = resolve; });
    }
    return request(url, options);
  };
  byId('save').click();
  await until(() => Boolean(resume));
  sdk.demo.addSuperscript();
  resume();
  await until(() => !byId('save').disabled);
  assert.equal(byId('change-review').hidden, true);
  assert.equal(byId('confirm-save').disabled, true);
  assert.match(byId('status').textContent, /changed/i);
  byId('save').click();
  await until(() => !byId('change-review').hidden);
});

test('numeric-collision consent approves only the exact reviewed sources and resets on cancel', async () => {
  const { document, window, sdk } = await uiHarness('', async (host) => {
    const current = await (await host.actions.daFetch(sourceUrl(host.context, '/home'))).text();
    await putSource(host, '/home', current.replace('</main>', '<p>Check<sup>1</sup></p></main>'));
  });
  const byId = (id) => document.getElementById(id);
  byId('save').click();
  await until(() => !byId('numeric-confirmation').hidden);
  await putSource(sdk, '/drafts/unseen', '<body><main><p>New<sup>2</sup></p>'
    + '<div class="metadata"><div><div>Disclosures</div><div>/disclosures/sets/homepage.json</div>'
    + '</div></div></main></body>');
  byId('confirm-numeric').checked = true;
  byId('confirm-numeric').dispatchEvent(new window.Event('change'));
  await until(() => !byId('save').disabled);
  assert.equal(byId('confirm-save').disabled, true);
  assert.equal(byId('confirm-numeric').checked, false);
  assert.match(byId('review-issues').textContent, /\/drafts\/unseen.*positional intent/);
  byId('confirm-numeric').checked = true;
  byId('confirm-numeric').dispatchEvent(new window.Event('change'));
  await until(() => !byId('confirm-save').disabled);
  assert.equal(byId('confirm-numeric').checked, true);
  byId('cancel-review').click();
  assert.equal(byId('confirm-numeric').checked, false);
});

test('reopening with an unfinished demo operation offers recovery and blocks a new reorder', async () => {
  const { document } = await uiHarness('&recovery=1');
  const byId = (id) => document.getElementById(id);
  assert.equal(byId('recovery').hidden, false);
  assert.equal(byId('review-current').hidden, true);
  assert.match(byId('recovery-paths').textContent, /edited separately/);
  assert.match(byId('recovery-paths').textContent, /\/home/);
  assert.equal(byId('save').disabled, true);
  assert.equal(byId('resume-operation').disabled, false);
  assert.equal(byId('restore-operation').disabled, false);
});

test('a rolled-back in-order conversion can review the edited homepage and keep its newest text', async () => {
  const set = '/disclosures/sets/homepage.json';
  let interrupted;
  const { document, sdk, window } = await uiHarness('', async ({ actions, context: site }) => {
    const original = await readSource(site, set, actions.daFetch);
    const model = parseSetSource(original, set);
    const plan = await planAffectedSources(site, model, [0, 1, 2, 3], actions.daFetch);
    const result = await applyOperation(site, plan, actions.daFetch, {
      onPrepared: async () => {
        const home = await readSource(site, '/home', actions.daFetch);
        const edited = home.replace('</main>', '<p>Latest edit<sup>1</sup></p></main>');
        await putSource({ context: site, actions }, '/home', edited);
      },
    });
    assert.deepEqual(result.unresolved, ['/home']);
    interrupted = result.operation;
    const fresh = await planAffectedSources(site, model, [0, 1, 2, 3], actions.daFetch, {
      confirmNumeric: true,
    });
    fresh.replacesOperationId = 'previous-job';
    await assert.rejects(applyOperation(site, fresh, actions.daFetch), /interrupted conversion changed/);
    fresh.replacesOperationId = interrupted.id;
    const draft = interrupted.writes.find((write) => write.path === '/drafts/offer');
    await putSource({ context: site, actions }, draft.path, draft.target);
    const partial = await inspectRecovery(site, interrupted, actions.daFetch);
    assert.equal(partial.canReviewCurrent, false);
    await assert.rejects(applyOperation(site, fresh, actions.daFetch), /interrupted conversion changed/);
    await putSource({ context: site, actions }, draft.path, draft.original);
  });
  const byId = (id) => document.getElementById(id);
  assert.equal(byId('review-current').hidden, false);
  byId('review-current').click();
  await until(() => !byId('numeric-confirmation').hidden);
  assert.match(byId('review-issues').textContent, /positional intent/);
  byId('cancel-review').click();
  assert.equal(byId('recovery').hidden, false);
  assert.equal((await readOperation(sdk.context, set, sdk.actions.daFetch)).id, interrupted.id);

  byId('review-current').click();
  await until(() => !byId('numeric-confirmation').hidden);
  byId('confirm-numeric').checked = true;
  byId('confirm-numeric').dispatchEvent(new window.Event('change'));
  await until(() => !byId('confirm-save').disabled);
  byId('confirm-save').click();
  await until(() => byId('status').classList.contains('success'));
  const completed = await readOperation(sdk.context, set, sdk.actions.daFetch);
  assert.equal(completed.status, 'complete');
  assert.notEqual(completed.id, interrupted.id);
  assert.deepEqual(completed.mapping, interrupted.mapping);
  const homepage = await readSource(sdk.context, '/home', sdk.actions.daFetch);
  assert.match(homepage, /Latest edit<sup>1<\/sup>/);
  assert.doesNotMatch(homepage, /<sup>offer<\/sup>/);
});

test('save failures show an author-facing error and preserve the source', async (t) => {
  const cases = [
    {
      name: 'permission denied', response: 403, manifest: false, detail: /403/,
    },
    {
      name: 'successful POST not retained', response: 200, manifest: false, detail: /verify/i,
    },
    {
      name: 'recovery manifest denied', response: 403, manifest: true, detail: /403/,
    },
  ];
  await Promise.all(cases.map((failure) => t.test(failure.name, async () => {
    const { document, sdk } = await uiHarness('', (host) => {
      const request = host.actions.daFetch;
      host.actions.daFetch = (url, options) => {
        const { pathname } = new URL(url);
        const blocked = failure.manifest ? pathname.includes('/.da/') : pathname.endsWith('/home.html');
        if (options?.method === 'POST' && blocked) return Promise.resolve(new Response('', { status: failure.response }));
        return request(url, options);
      };
    });
    const byId = (id) => document.getElementById(id);
    const original = await (await sdk.actions.daFetch(sourceUrl(sdk.context, '/home'))).text();
    byId('save').click();
    await until(() => !byId('change-review').hidden && !byId('confirm-save').disabled);
    byId('confirm-save').click();
    await until(() => byId('status').classList.contains('error') && !byId('refresh').disabled);
    assert.match(byId('status').textContent, /could not (?:save|verify)/i);
    assert.match(byId('status').textContent, failure.detail);
    assert.equal(byId('activity').hidden, true);
    assert.equal(byId('status').classList.contains('success'), false);
    assert.equal(byId('status').getAttribute('role'), 'status');
    assert.equal(byId('status').getAttribute('aria-live'), 'polite');
    assert.equal(byId('changed-sources').hidden, true);
    assert.equal(await (await sdk.actions.daFetch(sourceUrl(sdk.context, '/home'))).text(), original);
  })));
});

test('numeric reorder previews and saves keep selection attached to its original legal text', async () => {
  const { document, window } = await uiHarness();
  const byId = (id) => document.getElementById(id);
  const saveReviewed = async () => {
    byId('save').click();
    await until(() => byId('change-review').hidden === false && !byId('confirm-save').disabled);
    byId('confirm-save').click();
    await until(() => /Demo changes saved/.test(byId('status').textContent));
  };
  await saveReviewed();
  const checkbox = byId('disclosure-list').children[0].querySelector('input');
  checkbox.checked = true;
  checkbox.dispatchEvent(new window.Event('change'));
  byId('disclosure-list').children[0].querySelector('button[aria-label="Move 1 down"]').click();
  const previewDoc = new BrowserParser().parseFromString(byId('footer-preview').srcdoc, 'text/html');
  assert.equal(previewDoc.querySelector('.preview-selected').dataset.disclosureId, '2');
  assert.match(previewDoc.querySelector('.preview-selected').textContent, /Account offer/);
  assert.equal(byId('insert').disabled, true);
  await saveReviewed();
  byId('insert').click();
  assert.match(byId('demo-reference').textContent, /<sup>2<\/sup>/);
  assert.match(byId('disclosure-list').children[1].textContent, /Account offer/);
});

test('the manager assistant suggests a new demo superscript and applies the author’s choice', async () => {
  const { document } = await uiHarness();
  const byId = (id) => document.getElementById(id);
  byId('save').click();
  await until(() => byId('change-review').hidden === false && !byId('confirm-save').disabled);
  byId('confirm-save').click();
  await until(() => /Demo changes saved/.test(byId('status').textContent));
  assert.equal(byId('assistant-demo').hidden, false);
  byId('assistant-demo').click();
  await until(() => !byId('assistant-suggestion').hidden);
  assert.match(byId('assistant-question').textContent, /3/);
  assert.equal(byId('assistant-link').disabled, false);
  byId('assistant-link').click();
  await until(() => /Disclosure linked/.test(byId('assistant-status').textContent));
  byId('assistant-demo').click();
  await until(() => !byId('assistant-suggestion').hidden);
  assert.equal(byId('assistant-link').disabled, true);
  byId('assistant-ordinary').click();
  await until(() => /ordinary superscript/.test(byId('assistant-status').textContent));
});

test('new references and audit use sequence positions during legacy set phaseout', () => {
  assert.equal(referenceMarkup(['fees', 'offer'], entries), '<sup>2,1</sup>');
  const audit = auditReferences('<body><main><p><sup>2,1</sup></p></main></body>', entries, 'homepage');
  assert.equal(audit.references, 2);
  assert.equal(audit.issues.some((issue) => issue.type === 'error'), false);
});

test('legacy helper choices use the same nonempty sequence as the rendered footer', async () => {
  const { document } = await uiHarness('', async (host) => {
    await putSource(host, '/disclosures/fragments/brokerage-offer', '<body><main></main></body>');
    host.actions.getSelection = async () => '<sup>1</sup>';
  });
  document.getElementById('assistant-check').click();
  await until(() => !document.getElementById('assistant-suggestion').hidden);
  assert.match(document.getElementById('assistant-excerpt').textContent, /1 — Trading fees/);
});
