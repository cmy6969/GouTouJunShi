package com.goutou.junshi.core;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;

/**
 * Live configuration channel.
 *
 * <p>The settings activity lives in the module package and the hooks live in the host process, so a
 * freshly saved configuration is pushed over an explicit ordered broadcast.  When the host is not
 * running the same JSON is picked up from the host's private copy or from XSharedPreferences on
 * its next start.</p>
 *
 * <p>The receiver is exported (the sender is another app) but requires
 * {@link #PERMISSION}, a signature-level permission owned by the module package.  Only the module
 * itself holds it, so other local apps can neither inject a configuration nor query the active
 * one (which contains the question-bank token and the model API key).</p>
 */
public final class ConfigChannel {

    /** Signature permission declared in the module manifest; required from every broadcast sender. */
    public static final String PERMISSION = "com.goutou.junshi.permission.CONFIG";

    public interface Listener {
        void onConfigChanged();
    }

    private static volatile boolean installed;
    private static volatile Listener listener;

    private ConfigChannel() {
    }

    public static void setListener(Listener l) {
        listener = l;
    }

    public static void install(Application app) {
        if (installed || app == null) {
            return;
        }
        installed = true;
        try {
            BroadcastReceiver receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null) {
                        return;
                    }
                    // "Pull" request from the settings screen: hand back what is actually running so
                    // the UI can show the real mode instead of its own older copy.
                    if (Cfg.ACTION_PULL.equals(intent.getAction())) {
                        try {
                            String current = Cfg.readConfigText();
                            if (current != null) {
                                setResultData(Cfg.withRuntimeMode(current,
                                        com.goutou.junshi.answer.Engine.modeOverrideForConfig()));
                            }
                        } catch (Throwable t) {
                            Logx.w("config pull failed: " + t.getClass().getSimpleName());
                        }
                        return;
                    }
                    if (Cfg.ACTION_CLEAR_LOG.equals(intent.getAction())) {
                        Logx.clear();
                        try {
                            setResultCode(1);
                        } catch (Throwable ignored) {
                        }
                        return;
                    }
                    String json = intent.getStringExtra(Cfg.EXTRA_JSON);
                    try {
                        if (json != null && json.length() > 1) {
                            Cfg.applyInline(json);
                        } else {
                            Cfg.reload(true);
                        }
                        Logx.i("config channel: refreshed " + Cfg.digest());
                        // Tells the settings screen that a live host consumed the push
                        // (only meaningful for ordered broadcasts).
                        try {
                            setResultCode(1);
                        } catch (Throwable ignored) {
                        }
                        Listener l = listener;
                        if (l != null) {
                            l.onConfigChanged();
                        }
                    } catch (Throwable t) {
                        Logx.e("config channel apply", t);
                    }
                }
            };
            IntentFilter filter = new IntentFilter(Cfg.ACTION_PUSH);
            filter.addAction(Cfg.ACTION_PULL);
            filter.addAction(Cfg.ACTION_CLEAR_LOG);
            // minSdk 26: the five-argument overload with broadcastPermission exists since API 26.
            // RECEIVER_EXPORTED is required from API 33 for cross-app broadcasts; the permission
            // argument is what actually restricts the senders to the module package.
            app.registerReceiver(receiver, filter, PERMISSION, null, Context.RECEIVER_EXPORTED);
            Logx.i("config channel: listening (permission=" + PERMISSION + ")");
        } catch (Throwable t) {
            Logx.e("config channel install", t);
        }
    }
}
