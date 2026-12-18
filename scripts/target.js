import { getMetadata } from './aem.js';

const TARGET_CONFIG = {
  clientCode: 'ags489',
  serverDomain: 'ags489.tt.omtrdc.net',
  imsOrgId: '523BF0605768FF0E7F000101@AdobeOrg',
  bodyHidingEnabled: false,
  cookieDomain: window.location.hostname,
  pageLoadEnabled: false,
  secureOnly: true,
  viewsEnabled: false,
  withWebGLRenderer: false,
};

// longest the first section waits for offers before rendering anyway
const OFFERS_TIMEOUT = 1000;

function addPreconnect(href) {
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = href;
  link.crossOrigin = 'use-credentials';
  document.head.append(link);
}

function toCssSelector(selector) {
  return selector.replace(/(\.\S+)?:eq\((\d+)\)/g, (_, clss, i) => `:nth-child(${Number(i) + 1}${clss ? ` of ${clss})` : ''}`);
}

// true once the element an offer or metric targets exists, i.e. it has been applied
function isApplied(item) {
  const selector = item.cssSelector || (item.selector && toCssSelector(item.selector));
  if (!selector) return true;
  try {
    return !!document.querySelector(selector);
  } catch {
    return false;
  }
}

function onDecoratedElement(fn) {
  if (document.querySelector('[data-block-status="loaded"],[data-section-status="loaded"]')) {
    fn();
  }
  const observer = new MutationObserver((mutations) => {
    if (mutations.some((m) => m.target.tagName === 'BODY'
      || m.target.dataset.sectionStatus === 'loaded'
      || m.target.dataset.blockStatus === 'loaded')) {
      fn();
    }
  });
  observer.observe(document.querySelector('main'), {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-block-status', 'data-section-status'],
  });
  observer.observe(document.body, { childList: true });
}

async function getAndApplyOffers() {
  const response = await window.adobe.target.getOffers({ request: { execute: { pageLoad: {} } } });
  const { options = [], metrics = [] } = response.execute?.pageLoad || {};
  onDecoratedElement(() => {
    window.adobe.target.applyOffers({ response });
    // drop what is already on the page so later decoration passes don't re-apply it
    options.forEach((o) => {
      if (Array.isArray(o.content)) o.content = o.content.filter((c) => !isApplied(c));
    });
    for (let i = metrics.length - 1; i >= 0; i -= 1) {
      if (isApplied(metrics[i])) metrics.splice(i, 1);
    }
  });
}

/**
 * Loads at.js and requests page load offers. Opt a page out with `Target: off` metadata.
 * @returns {Promise<void>} resolves once offers arrive, at.js fails, or the timeout passes
 */
export default function initTarget() {
  if (['off', 'false', 'no'].includes(getMetadata('target').toLowerCase())) {
    return Promise.resolve();
  }
  window.targetGlobalSettings = TARGET_CONFIG;
  addPreconnect(`https://${TARGET_CONFIG.serverDomain}`);

  const offers = new Promise((resolve) => {
    document.addEventListener('at-library-loaded', () => {
      getAndApplyOffers()
        .catch((error) => {
          // eslint-disable-next-line no-console
          console.warn('Adobe Target offers failed', error);
        })
        .finally(resolve);
    }, { once: true });
    import('./at.min.js').catch((error) => {
      // eslint-disable-next-line no-console
      console.warn('Adobe Target failed to load', error);
      resolve();
    });
  });
  const timeout = new Promise((resolve) => { setTimeout(resolve, OFFERS_TIMEOUT); });
  return Promise.race([offers, timeout]);
}
