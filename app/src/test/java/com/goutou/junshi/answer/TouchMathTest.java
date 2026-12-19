package com.goutou.junshi.answer;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

/**
 * Pure coordinate math of the native touch tap ({@link Touch}); no Android runtime involved.
 */
public final class TouchMathTest {

    @Test
    public void scalesCssPixelsByDpr() {
        assertEquals(600, Touch.localX(200f, 100f, 3f, 0f));
        assertEquals(900, Touch.localY(300f, 50f, 3f, 0f));
    }

    @Test
    public void jitterStaysInsideTheTargetAndIsCapped() {
        // small target: at most 22% of its device width
        assertTrue(Math.abs(Touch.localX(100f, 20f, 3f, 999f) - 300) <= 13.3f);
        // wide target: the global cap of 24 device pixels applies
        assertTrue(Math.abs(Touch.localX(100f, 2000f, 3f, 999f) - 300) <= 24.1f);
        assertTrue(Math.abs(Touch.localY(100f, 2000f, 3f, -999f) - 300) <= 24.1f);
        // a zero-sized target still gets at least a one-pixel jitter range
        assertTrue(Touch.jitterRange(0f, 3f, 0.22f) >= 1f);
    }

    @Test
    public void clampsToTheView() {
        assertEquals(1, Touch.clamp(-50, 1080));
        assertEquals(1079, Touch.clamp(5000, 1080));
        assertEquals(500, Touch.clamp(500, 1080));
        assertEquals(0, Touch.clamp(40, 0));
    }

    @Test
    public void badDprFallsBackToOne() {
        assertEquals(150, Touch.localX(150f, 10f, 0f, 0f));
        assertEquals(150, Touch.localY(150f, 10f, 99f, 0f));
    }
}
