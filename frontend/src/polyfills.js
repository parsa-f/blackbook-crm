// Runtime polyfills for older Android System WebView (Chrome 64-85 / Android 7-10)
// Imported first in main.jsx so they execute before React, Axios, or app modules.

if (typeof globalThis === 'undefined') {
  // eslint-disable-next-line no-undef
  window.globalThis = window;
}

if (typeof queueMicrotask !== 'function') {
  window.queueMicrotask = (cb) => {
    Promise.resolve().then(cb).catch((err) => {
      setTimeout(() => {
        throw err;
      }, 0);
    });
  };
}

if (typeof String.prototype.replaceAll !== 'function') {
  // eslint-disable-next-line no-extend-native
  String.prototype.replaceAll = function replaceAllPolyfill(search, replacement) {
    if (search instanceof RegExp) {
      if (!search.global) {
        throw new TypeError('String.prototype.replaceAll called with a non-global RegExp');
      }
      return this.replace(search, replacement);
    }
    return this.split(String(search)).join(String(replacement));
  };
}

if (typeof Array.prototype.at !== 'function') {
  // eslint-disable-next-line no-extend-native
  Array.prototype.at = function atPolyfill(n) {
    const idx = Math.trunc(n) || 0;
    const realIdx = idx < 0 ? this.length + idx : idx;
    if (realIdx < 0 || realIdx >= this.length) return undefined;
    return this[realIdx];
  };
}

if (typeof Array.prototype.flat !== 'function') {
  // eslint-disable-next-line no-extend-native
  Array.prototype.flat = function flatPolyfill(depth = 1) {
    const d = Number(depth) || 0;
    if (d <= 0) return this.slice();
    return this.reduce(
      (acc, val) => acc.concat(Array.isArray(val) ? val.flat(d - 1) : val),
      []
    );
  };
}

if (typeof Array.prototype.flatMap !== 'function') {
  // eslint-disable-next-line no-extend-native
  Array.prototype.flatMap = function flatMapPolyfill(callback, thisArg) {
    return this.map(callback, thisArg).flat(1);
  };
}

if (typeof Object.hasOwn !== 'function') {
  Object.hasOwn = (obj, prop) => Object.prototype.hasOwnProperty.call(obj, prop);
}

if (typeof Object.fromEntries !== 'function') {
  Object.fromEntries = (iterable) => {
    const out = {};
    for (const [k, v] of iterable) {
      out[k] = v;
    }
    return out;
  };
}

if (typeof Promise.allSettled !== 'function') {
  Promise.allSettled = (promises) =>
    Promise.all(
      Array.from(promises).map((p) =>
        Promise.resolve(p).then(
          (value) => ({ status: 'fulfilled', value }),
          (reason) => ({ status: 'rejected', reason })
        )
      )
    );
}
