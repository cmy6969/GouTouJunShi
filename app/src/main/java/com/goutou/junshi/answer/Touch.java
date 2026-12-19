package com.goutou.junshi.answer;

import android.os.SystemClock;
import android.view.InputDevice;
import android.view.MotionEvent;
import android.view.View;

/**
 * Dispatches a real touch-screen tap to the host WebView.
 *
 * <p>Script-generated DOM events ({@code el.click()}, synthetic MouseEvent/PointerEvent) are
 * untrusted: {@code isTrusted} is false and pages that look at the pointer pipeline can tell them
 * apart from a finger.  This class builds {@link MotionEvent}s with source
 * {@link InputDevice#SOURCE_TOUCHSCREEN} and hands them to the WebView's own
 * {@code dispatchTouchEvent}, so the page is tapped through the same input path a real touch
 * uses — the browser turns DOWN/UP into trusted pointer / touch / click events.</p>
 *
 * <p>Coordinates are WebView-local pixels.  {@link #localX} / {@link #localY} convert the CSS
 * pixel box reported by {@code getBoundingClientRect()} (scaled by {@code devicePixelRatio}) and
 * apply a small random jitter inside the target so consecutive taps never land on the exact same
 * pixel.  Must be called on the UI thread.</p>
 */
public final class Touch {

    /** Upper bound of the horizontal jitter, in device pixels. */
    private static final float MAX_JITTER_PX = 24f;

    private Touch() {
    }

    /** Jitter half-range for a target of {@code cssWidth} CSS px, capped and scaled to device px. */
    static float jitterRange(float cssWidth, float dpr, float frac) {
        float half = cssWidth * dpr * frac;
        if (half < 1f) {
            half = 1f;
        }
        return half > MAX_JITTER_PX ? MAX_JITTER_PX : half;
    }

    /** View-local x for a tap at CSS-pixel centre {@code cx} with CSS width {@code w}. */
    static int localX(float cx, float w, float dpr, float jitter) {
        if (dpr <= 0.2f || dpr > 6f) {
            dpr = 1f;
        }
        float half = jitterRange(w, dpr, 0.22f);
        float j = Math.max(-half, Math.min(half, jitter));
        return Math.round(cx * dpr + j);
    }

    /** View-local y for a tap at CSS-pixel centre {@code cy} with CSS height {@code h}. */
    static int localY(float cy, float h, float dpr, float jitter) {
        if (dpr <= 0.2f || dpr > 6f) {
            dpr = 1f;
        }
        float half = jitterRange(h, dpr, 0.22f);
        float j = Math.max(-half, Math.min(half, jitter));
        return Math.round(cy * dpr + j);
    }

    /** Keeps a coordinate inside the view (at least one pixel away from the edges). */
    static int clamp(int value, int size) {
        if (size <= 2) {
            return Math.max(0, size / 2);
        }
        if (value < 1) {
            return 1;
        }
        return value > size - 1 ? size - 1 : value;
    }

    /**
     * Sends ACTION_DOWN.  Returns the down time to pass to {@link #up} (or {@code -1} on failure).
     * The caller has to send the matching {@link #up} on the UI thread a short delay later; that
     * delay is what turns the two events into a tap gesture (and keeps it below the long-press
     * timeout).
     */
    public static long down(View view, int x, int y) {
        if (view == null) {
            return -1L;
        }
        try {
            long now = SystemClock.uptimeMillis();
            MotionEvent ev = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, x, y, 0);
            ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            view.dispatchTouchEvent(ev);
            ev.recycle();
            return now;
        } catch (Throwable t) {
            return -1L;
        }
    }

    /** Sends the matching ACTION_UP at the same point. */
    public static void up(View view, long downTime, int x, int y) {
        if (view == null || downTime < 0) {
            return;
        }
        try {
            long now = SystemClock.uptimeMillis();
            MotionEvent ev = MotionEvent.obtain(downTime, now, MotionEvent.ACTION_UP, x, y, 0);
            ev.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            view.dispatchTouchEvent(ev);
            ev.recycle();
        } catch (Throwable ignored) {
        }
    }
}
