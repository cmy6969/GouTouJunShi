package com.goutou.junshi.answer;

/**
 * Diagnostic JavaScript injected by the native side.
 *
 * <p>The page-structure report lives in {@code probe.js} as {@code __lumen.diag()} so it always
 * reuses the live recognition logic (containers / options / selected marks) instead of keeping a
 * second copy of the selectors here.  This class only holds the tiny expression that calls it.</p>
 *
 * <p>Keep {@link #DUMP} syntactically trivial: {@code test/probe.test.mjs} concatenates its string
 * literals and parses the result with Node, so a stray brace cannot slip back in unnoticed (the old
 * hand-assembled dump had one and silently returned {@code null} on every device).</p>
 */
public final class Js {

    private Js() {
    }

    /** Calls {@code __lumen.diag()} and returns its JSON string, or a JSON error object. */
    public static final String DUMP =
            "(function(){try{return (window.__lumen&&__lumen.diag)?__lumen.diag():'{\"err\":\"no_probe\"}';}"
                    + "catch(e){return '{\"err\":\"'+String(e&&e.message||e)+'\"}';}})()";
}
