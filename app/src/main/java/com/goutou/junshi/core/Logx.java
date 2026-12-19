package com.goutou.junshi.core;

/**
 * Small, fixed section of the module's diagnostic log.
 *
 * <p>A rotating file in the host app's private cache directory, plus the Xposed log.  No copy is
 * written to shared storage: the log carries question ids and could otherwise be read by any app
 * with storage access.  The settings screen can ask the host to clear the file through the
 * permission-protected config channel.</p>
 */
public final class Logx {

    public static final String TAG = "Lumen";
    private static final long MAX_BYTES = 256L * 1024L;

    private static java.io.File primary;
    private static volatile boolean ready;
    private static volatile boolean failureReported;

    private Logx() {
    }

    public static void bind(java.io.File cacheDir) {
        if (ready || cacheDir == null) {
            return;
        }
        try {
            // Only the host's private cache: no copy is written to shared storage, so the log can
            // never be read by another app (it also carries question ids, not secrets).
            primary = new java.io.File(cacheDir, "lumen.log");
            ready = true;
        } catch (Throwable ignored) {
            ready = false;
        }
    }

    public static void i(String message) {
        write("I", message, null);
    }

    public static void w(String message) {
        write("W", message, null);
    }

    public static void e(String message, Throwable cause) {
        write("E", message, cause);
    }

    private static void write(String level, String message, Throwable cause) {
        StringBuilder sb = new StringBuilder(160);
        sb.append('[').append(level).append("] ").append(message);
        if (cause != null) {
            sb.append(" :: ").append(cause.getClass().getName());
            if (cause.getMessage() != null) {
                sb.append(": ").append(cause.getMessage());
            }
        }
        String line = sb.toString();
        try {
            de.robv.android.xposed.XposedBridge.log(TAG + " " + line);
        } catch (Throwable ignored) {
        }
        append(primary, line);
    }

    /** Deletes the current log and its rotated copy; called from the config channel. */
    public static void clear() {
        java.io.File file = primary;
        if (file == null) {
            return;
        }
        delete(file);
        delete(new java.io.File(file.getParentFile(), file.getName() + ".1"));
        i("log cleared");
    }

    private static void delete(java.io.File file) {
        if (file == null) {
            return;
        }
        try {
            if (file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        } catch (Throwable ignored) {
        }
    }

    private static void append(java.io.File file, String line) {
        if (file == null) {
            return;
        }
        java.io.FileOutputStream out = null;
        try {
            if (file.length() > MAX_BYTES) {
                rotate(file);
            }
            // FileOutputStream with append=true creates the file when missing.  NOT
            // RandomAccessFile: its mode string only accepts r/rw/rws/rwd — "a" throws
            // IllegalArgumentException, which used to be swallowed here, so the file was
            // never created at all.
            out = new java.io.FileOutputStream(file, true);
            out.write((line + "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        } catch (Throwable t) {
            reportFailure(file, t);
        } finally {
            if (out != null) {
                try {
                    out.close();
                } catch (Throwable ignored) {
                }
            }
        }
    }

    /** Keeps the previous log as {@code lumen.log.1} once the current file gets too big. */
    private static void rotate(java.io.File file) {
        try {
            java.io.File old = new java.io.File(file.getParentFile(), file.getName() + ".1");
            if (old.exists()) {
                //noinspection ResultOfMethodCallIgnored
                old.delete();
            }
            //noinspection ResultOfMethodCallIgnored
            file.renameTo(old);
        } catch (Throwable ignored) {
        }
    }

    /** Reports a write failure through the Xposed log once per process (visible in LSPosed). */
    private static void reportFailure(java.io.File file, Throwable t) {
        if (failureReported) {
            return;
        }
        failureReported = true;
        try {
            de.robv.android.xposed.XposedBridge.log(TAG + " [W] log write failed: " + file
                    + " :: " + t.getClass().getName() + ": " + t.getMessage());
        } catch (Throwable ignored) {
        }
    }
}
