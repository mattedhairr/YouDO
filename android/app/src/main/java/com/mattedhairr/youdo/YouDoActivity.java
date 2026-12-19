package com.mattedhairr.youdo;

import android.content.Intent;
import android.graphics.Color;
import android.content.pm.PackageInfo;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

/**
 * The app's single screen. Home-screen entries are activity-aliases pointing
 * here (see AndroidManifest.xml): ".MainActivity" is the default icon and keeps
 * the component name older installs pinned to the home screen.
 */
public class YouDoActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen.installSplashScreen(this);
        registerPlugin(YouDoSessionNotificationPlugin.class);
        registerPlugin(YouDoAppUpdatePlugin.class);
        registerPlugin(YouDoAppIconPlugin.class);
        registerPlugin(YouDoFocusSoundPlugin.class);
        registerPlugin(YouDoWidgetsPlugin.class);
        registerPlugin(YouDoMediaPlugin.class);
        super.onCreate(savedInstanceState);

        // Keep Android system bars and the software keyboard outside the WebView.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        getWindow().setStatusBarColor(Color.rgb(17, 16, 14));
        getWindow().setNavigationBarColor(Color.rgb(17, 16, 14));
        getWindow().getDecorView().setBackgroundColor(Color.rgb(17, 16, 14));
        // A status bar hidden by the ambient screen comes back only for a moment
        // when swiped or the notification shade is opened, then hides again.
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
            .setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(Color.rgb(17, 16, 14));
            keepWebViewClearOfBarsAndKeyboard();
        }
    }

    /** Whether the keyboard is up, for the check after each layout. */
    private boolean keyboardShown;

    /**
     * The keyboard state the padding was last measured for (shown, and where
     * the visible frame ends above the keyboard), and how many times it was changed
     * for it. On WebView 161 the page's own resize lags behind ours, so measuring
     * after every layout chased it: the padding flipped between two values
     * without end and the page jumped up and down (reported by a user, Android
     * 17). Now each keyboard state gets at most two changes: the first, and one
     * correction once the window has resized.
     */
    private String paddedFor = "";
    private int padChanges;
    private static final int MAX_PAD_CHANGES = 2;

    /**
     * The window's padding for the bars (left, top, right, bottom), on WebViews
     * older than 140 only: they cannot draw under the bars, so the window keeps
     * clear of them, as SystemBars does there. Zero on newer ones.
     */
    private Insets barsPadding = Insets.NONE;

    /**
     * BridgeActivity has now loaded Capacitor 8's SystemBars plugin. On WebView
     * 140+ it lets the page draw under the bars and pads the window by the
     * keyboard, but still hands the keyboard on to the page, which then counts
     * it as a bottom safe area too: sheets lifted themselves by a keyboard's
     * height and left a black band above it. Where Android also shrinks the
     * window for the keyboard, it was reserved yet again. On older WebViews
     * (some phones ship 134) it pads the window by the bars and the keyboard
     * but hands the keyboard on to the views inside, which pad for it again:
     * the page became a strip at the top with black down to the keyboard.
     *
     * The same handling, except that nothing inside sees the keyboard, and the
     * window is padded only by what the keyboard really covers on screen
     * (nothing where Android has resized the window already). On older
     * WebViews the window also keeps clear of the bars, as SystemBars did.
     */
    private void keepWebViewClearOfBarsAndKeyboard() {
        boolean underBars = webViewMajorVersion() >= 140;
        View decor = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(decor, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            keyboardShown = insets.isVisible(WindowInsetsCompat.Type.ime());
            barsPadding = underBars ? Insets.NONE : bars;
            padForKeyboard(view);
            return new WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    underBars ? Insets.of(bars.left, bars.top, bars.right, keyboardShown ? 0 : bars.bottom) : Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build();
        });
        // A resize for the keyboard lands after its insets do, so check again once laid out.
        decor.getViewTreeObserver().addOnGlobalLayoutListener(() -> padForKeyboard(decor));
        ViewCompat.requestApplyInsets(decor);
    }

    /**
     * Pads the window so the page ends exactly where the keyboard starts. Some
     * phones also make room for the keyboard inside the window, and not every
     * time, so once laid out, the page's real bottom is measured and only what
     * is still missing is padded; this settles in one more layout. Without the
     * keyboard the window keeps only its padding for the bars (see barsPadding).
     */
    private void padForKeyboard(View view) {
        int bottom = barsPadding.bottom;
        Rect visible = new Rect();
        view.getWindowVisibleDisplayFrame(visible);
        // Not the window's height: if Android resizes it back and forth, that must not reset the count.
        String state = keyboardShown + ":" + visible.bottom;
        if (!state.equals(paddedFor)) {
            paddedFor = state;
            padChanges = 0;
        }
        if (keyboardShown) {
            int[] at = new int[2];
            View page = getBridge() == null ? null : getBridge().getWebView();
            if (page != null && page.isLaidOut() && page.getHeight() > 0) {
                page.getLocationOnScreen(at);
                bottom = Math.max(0, view.getPaddingBottom() + at[1] + page.getHeight() - visible.bottom);
            } else {
                view.getLocationOnScreen(at);
                bottom = Math.max(0, at[1] + view.getHeight() - visible.bottom);
            }
        }
        boolean sides = view.getPaddingLeft() != barsPadding.left || view.getPaddingTop() != barsPadding.top
            || view.getPaddingRight() != barsPadding.right;
        // A pixel or two off is left as it is, so rounding can't start a loop either.
        boolean bottomOff = Math.abs(view.getPaddingBottom() - bottom) > 2;
        if (!sides && !bottomOff) return;
        if (!sides && padChanges >= MAX_PAD_CHANGES) return;
        padChanges++;
        view.setPadding(barsPadding.left, barsPadding.top, barsPadding.right, bottomOff ? bottom : view.getPaddingBottom());
    }

    private int webViewMajorVersion() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return 0;
        PackageInfo info = WebView.getCurrentWebViewPackage();
        if (info == null || info.versionName == null) return 0;
        try {
            return Integer.parseInt(info.versionName.split("\\.")[0]);
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        // BridgeActivity also calls this with the launch intent on a cold start.
        String stopTask = intent == null ? null : intent.getStringExtra(HomeWidgets.EXTRA_STOP_TASK);
        if (stopTask != null) {
            HomeWidgetStore.queueStop(this, stopTask);
            intent.removeExtra(HomeWidgets.EXTRA_STOP_TASK);
        }
        String open = intent == null ? null : intent.getStringExtra(HomeWidgets.EXTRA_OPEN);
        if (open != null) {
            HomeWidgetStore.queueOpen(this, open);
            intent.removeExtra(HomeWidgets.EXTRA_OPEN);
        }
        // An audio file opened with or shared to YouDO: offered for Your sounds.
        IncomingSound.handle(this, intent);
        super.onNewIntent(intent);
    }

    @Override
    public void onStop() {
        super.onStop();
        // Swapping the launcher entry while the app is in front can close it on
        // some phones, so a chosen icon is applied once the app is in the background.
        YouDoAppIconPlugin.applyPending(this);
    }
}
