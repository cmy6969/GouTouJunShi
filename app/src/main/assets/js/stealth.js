/*
 * Lumen page stealth — automation-marker masking only.
 *
 * Scope note: this script deliberately does NOT fake document visibility, focus state, screen
 * geometry or blur/pagehide listeners.  Those signals belong to the page's own supervision logic
 * and are left untouched.  Only traces that reveal scripted automation are hidden:
 *
 *   - navigator.webdriver -> false
 *   - chromedriver-style "$cdc_*" / "cdc_*" globals removed when present
 *   - the injected helper objects (window.__lumen, window.__lumenStealth) are non-enumerable, so
 *     a page-wide key scan does not see them
 */
(function () {
    'use strict';
    if (window.__lumenStealth) {
        return 'ok';
    }

    function hide(target, name, value) {
        try {
            Object.defineProperty(target, name, {
                value: value,
                enumerable: false,
                configurable: true,
                writable: false
            });
        } catch (e) { /* ignore */ }
    }

    hide(window, '__lumenStealth', 1);

    try {
        Object.defineProperty(navigator, 'webdriver', {
            get: function () { return false; },
            configurable: true
        });
    } catch (e) { /* ignore */ }

    try {
        var keys = [];
        for (var k in window) {
            if (/^\$?cdc_/.test(k)) {
                keys.push(k);
            }
        }
        for (var i = 0; i < keys.length; i++) {
            try {
                delete window[keys[i]];
            } catch (e2) { /* ignore */ }
        }
    } catch (e3) { /* ignore */ }

    return 'ok';
})();
