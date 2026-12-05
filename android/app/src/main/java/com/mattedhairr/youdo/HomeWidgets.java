package com.mattedhairr.youdo;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.SpannableStringBuilder;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import androidx.annotation.ColorRes;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.ColorUtils;
import java.io.ByteArrayOutputStream;
import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONObject;

/** Draws the Day Arc (UpNextWidget) and Room widgets from HomeWidgetStore and the live session. */
final class HomeWidgets {
    static final String ACTION_CARD = "com.mattedhairr.youdo.WIDGET_CARD";
    static final String EXTRA_ACTION = "widget_action";
    static final String EXTRA_TASK = "widget_task";
    static final String EXTRA_STOP_TASK = "youdo_widget_stop";
    /** Where a tap should land in the app: "task:<id>", "goal:<id>" or "room:<id>". */
    static final String EXTRA_OPEN = "youdo_widget_open";
    /** Day Arc's views, picked by its chips. */
    static final String TAB_SCHEDULED = "scheduled";
    static final String TAB_BACKLOG = "backlog";
    static final String TAB_GOAL = "goal";

    /** A room-mate's dot goes out after this, in case the push that ended it was missed. */
    /** A session older than this reads as over (the app was killed mid-session); as the app's FOCUS_STATUS_MAX_AGE_MS. */
    private static final long LIVE_MAX_MS = 12 * 60 * 60 * 1000L;
    /** YouDO's sand {light, dark}, until the app has sent its accent. */
    private static final int[] DEFAULT_ACCENT = { 0xFF8C6A3A, 0xFFC9A46E };
    /** widget_live {light, dark}, for tints that follow the phone's mode. */
    private static final int[] LIVE = { 0xFF17A04C, 0xFF3EE07A };
    /** The arc shows at most this many tasks. */
    private static final int MAX_SEGMENTS = 24;

    private static final int[] SLOT = { R.id.room_slot0, R.id.room_slot1, R.id.room_slot2, R.id.room_slot3 };
    private static final int[] RING = { R.id.room_ring0, R.id.room_ring1, R.id.room_ring2, R.id.room_ring3 };
    private static final int[] AVATAR = { R.id.room_avatar0, R.id.room_avatar1, R.id.room_avatar2, R.id.room_avatar3 };
    private static final int[] INITIAL = { R.id.room_initial0, R.id.room_initial1, R.id.room_initial2, R.id.room_initial3 };
    private static final int[] MEMBER = { R.id.room_member0, R.id.room_member1, R.id.room_member2, R.id.room_member3 };
    private static final int[] TIME = { R.id.room_time0, R.id.room_time1, R.id.room_time2, R.id.room_time3 };
    private static final int[] AWAY = { R.id.room_away0, R.id.room_away1, R.id.room_away2, R.id.room_away3 };

    private static String lastSessionKey;

    private HomeWidgets() {}

    static void refreshAll(Context ctx) {
        refresh(ctx, UpNextWidget.class);
        refresh(ctx, RoomWidget.class);
    }

    static void refresh(Context ctx, Class<?> provider) {
        AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
        int[] ids = manager.getAppWidgetIds(new ComponentName(ctx, provider));
        if (ids == null || ids.length == 0) return;
        for (int id : ids) render(ctx, manager, provider, id);
    }

    static void render(Context ctx, AppWidgetManager manager, Class<?> provider, int widgetId) {
        manager.updateAppWidget(widgetId, provider == UpNextWidget.class ? dayArc(ctx, widgetId) : room(ctx, widgetId));
        scheduleNewDay(ctx);
    }

    static final String ACTION_NEW_DAY = "com.mattedhairr.youdo.WIDGET_NEW_DAY";

    /**
     * A redraw just after midnight, so the new day (HomeWidgetStore.rollOver)
     * shows without waiting for the half-hourly update. Not a wake-up alarm:
     * with the screen off it waits until the phone is in use.
     */
    static void scheduleNewDay(Context ctx) {
        AlarmManager alarms = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Intent intent = new Intent(ctx, UpNextWidget.class).setAction(ACTION_NEW_DAY);
        PendingIntent newDay = PendingIntent.getBroadcast(ctx, 1, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        Calendar midnight = startOfToday();
        midnight.add(Calendar.DAY_OF_MONTH, 1);
        alarms.set(AlarmManager.RTC, midnight.getTimeInMillis() + 5_000, newDay);
    }

    static int count(Context ctx, Class<?> provider) {
        int[] ids = AppWidgetManager.getInstance(ctx).getAppWidgetIds(new ComponentName(ctx, provider));
        return ids == null ? 0 : ids.length;
    }

    /** Start, pause, resume or stop: Day Arc switches between its views and the timer. */
    static void onSessionChanged(Context ctx) {
        JSONObject session = SessionNotificationStore.sessionObject(ctx);
        String key = sessionKey(session);
        if (key.equals(lastSessionKey)) return;
        lastSessionKey = key;
        refresh(ctx, UpNextWidget.class);
        showSelfInRooms(ctx, session);
        scheduleTick(ctx);
    }

    static final String ACTION_TICK = "com.mattedhairr.youdo.WIDGET_TICK";
    private static final long TICK_MS = 60_000;

    /**
     * Only the timer ticks by itself on a widget; while a session runs, Day
     * Arc's focus line and your Room ring are redrawn each minute. Not a
     * wake-up alarm: with the screen off it waits until the phone is in use.
     */
    static void scheduleTick(Context ctx) {
        AlarmManager alarms = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
        if (alarms == null) return;
        Intent intent = new Intent(ctx, UpNextWidget.class).setAction(ACTION_TICK);
        PendingIntent tick = PendingIntent.getBroadcast(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        JSONObject session = SessionNotificationStore.sessionObject(ctx);
        if (session == null || session.optBoolean("isPaused", false)) alarms.cancel(tick);
        else alarms.set(AlarmManager.RTC, System.currentTimeMillis() + TICK_MS, tick);
    }

    /**
     * Your own seat on this phone's Room widgets, from this phone's session: at
     * once, even offline. The server also tells this phone about sessions on
     * your other devices (the website), so this speaks only for the phone: it
     * shows a session here, and "away" only when a session here has ended. A
     * phone that simply has no session leaves your seat to the server, so it
     * can't hide a session running on the website. Remembered across restarts.
     */
    private static void showSelfInRooms(Context ctx, JSONObject session) {
        String self = HomeWidgetStore.selfId(ctx);
        if (self == null) return;
        String key = sessionKey(session);
        String before = HomeWidgetStore.selfSessionKey(ctx);
        if (key.equals(before)) return;
        HomeWidgetStore.setSelfSessionKey(ctx, key);
        Map<String, String> status = HomeWidgetStore.selfStatus(session);
        if (status == null) {
            // No session here, and none ended here: nothing for this phone to say.
            if (before.isEmpty()) return;
            status = new HashMap<>();
            status.put("state", "idle");
            status.put("started_at", "");
            status.put("paused_ms", "0");
            status.put("updated_at", String.valueOf(System.currentTimeMillis()));
        }
        status.put("member", self);
        if (HomeWidgetStore.applySelfStatus(ctx, status)) refresh(ctx, RoomWidget.class);
    }

    private static String sessionKey(JSONObject session) {
        return session == null ? "" : session.optString("taskId") + "|" + session.optLong("startTime")
            + "|" + session.optBoolean("isPaused") + "|" + session.optLong("pausedDuration");
    }

    /* ---------- accent and colours ---------- */

    /** The app's accent as {light, dark}. */
    static int[] accent(JSONObject snapshot) {
        JSONObject accent = snapshot == null ? null : snapshot.optJSONObject("accent");
        if (accent == null) return DEFAULT_ACCENT;
        return new int[] {
            parseColor(accent.optString("light"), DEFAULT_ACCENT[0]),
            parseColor(accent.optString("dark"), DEFAULT_ACCENT[1]),
        };
    }

    /** A colour pair that follows the phone's light or dark mode (live on Android 12+). */
    static void tint(Context ctx, RemoteViews views, int viewId, String method, int[] pair) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) views.setColorInt(viewId, method, pair[0], pair[1]);
        else views.setInt(viewId, method, isNight(ctx) ? pair[1] : pair[0]);
    }

    /** Progress rings take a tint on Android 12+ only; older phones keep the drawable's colour. */
    static void tintProgress(RemoteViews views, int viewId, int[] pair) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            views.setColorStateList(viewId, "setProgressTintList", ColorStateList.valueOf(pair[0]), ColorStateList.valueOf(pair[1]));
        }
    }

    /** A widget colour resource, resolved for the phone's light or dark mode. */
    private static void color(Context ctx, RemoteViews views, int viewId, String method, @ColorRes int res) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) views.setColor(viewId, method, res);
        else views.setInt(viewId, method, ContextCompat.getColor(ctx, res));
    }

    private static boolean isNight(Context ctx) {
        return (ctx.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /**
     * The Dashboard's dials for both looks, {light, dark}. Both pictures go to
     * the widget and its layout shows the one for the phone's mode
     * (layout-night/widget_dial_pair.xml), so switching dark and light needs
     * no redraw: a picture drawn for one mode stayed in it until YouDO opened.
     */
    private static ArcPainter.Palette[] dialPalettes(Context ctx, int[] accent) {
        return new ArcPainter.Palette[] { palette(inMode(ctx, false), accent), palette(inMode(ctx, true), accent) };
    }

    private static Context inMode(Context ctx, boolean night) {
        Configuration config = new Configuration(ctx.getResources().getConfiguration());
        config.uiMode = (config.uiMode & ~Configuration.UI_MODE_NIGHT_MASK)
            | (night ? Configuration.UI_MODE_NIGHT_YES : Configuration.UI_MODE_NIGHT_NO);
        return ctx.createConfigurationContext(config);
    }

    /** A dial drawn with one look's colours. */
    private interface Dial {
        Bitmap draw(ArcPainter.Palette palette);
    }

    /** Both looks of a dial, sent as PNGs so the pair stays small enough for the widget. */
    private static void setDial(RemoteViews views, Dial dial, ArcPainter.Palette[] palettes) {
        views.setImageViewIcon(R.id.day_arc, png(dial.draw(palettes[0])));
        views.setImageViewIcon(R.id.day_arc_night, png(dial.draw(palettes[1])));
    }

    private static Icon png(Bitmap bitmap) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out);
        bitmap.recycle();
        byte[] data = out.toByteArray();
        return Icon.createWithData(data, 0, data.length);
    }

    /** The drawn parts (arc, gauge, lines) in the phone's current mode; they redraw with the widget. */
    private static ArcPainter.Palette palette(Context ctx, int[] accent) {
        return new ArcPainter.Palette(
            isNight(ctx) ? accent[1] : accent[0],
            ContextCompat.getColor(ctx, R.color.widget_track),
            ContextCompat.getColor(ctx, R.color.widget_text),
            ContextCompat.getColor(ctx, R.color.widget_overdue),
            ContextCompat.getColor(ctx, R.color.widget_live),
            ContextCompat.getColor(ctx, R.color.widget_text2));
    }

    /**
     * The widget's size in dp, {width, height}, as the launcher reports it. Android 12+
     * launchers list the exact size for each orientation; older ones (and launchers that
     * list none) give a range, read as portrait. Some launchers' range is taller than the
     * real space, which shrank the drawn arc under its number and line.
     */
    private static int[] size(Context ctx, int widgetId, int fallbackW, int fallbackH) {
        Bundle options = AppWidgetManager.getInstance(ctx).getAppWidgetOptions(widgetId);
        int[] exact = exactSize(ctx, options);
        if (exact != null) return exact;
        int w = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH);
        int h = options == null ? 0 : options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT);
        return new int[] { w > 0 ? w : fallbackW, h > 0 ? h : fallbackH };
    }

    /** The launcher's exact size for the current orientation (the narrowest upright, the widest sideways), or null. */
    @SuppressWarnings("deprecation")
    private static int[] exactSize(Context ctx, Bundle options) {
        if (options == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return null;
        java.util.ArrayList<android.util.SizeF> sizes;
        try {
            sizes = options.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
        } catch (RuntimeException e) {
            return null;
        }
        if (sizes == null || sizes.isEmpty()) return null;
        boolean landscape = ctx.getResources().getConfiguration().orientation == Configuration.ORIENTATION_LANDSCAPE;
        android.util.SizeF pick = null;
        for (android.util.SizeF s : sizes) {
            if (s == null || s.getWidth() <= 0 || s.getHeight() <= 0) continue;
            if (pick == null || (landscape ? s.getWidth() > pick.getWidth() : s.getWidth() < pick.getWidth())) pick = s;
        }
        return pick == null ? null : new int[] { Math.round(pick.getWidth()), Math.round(pick.getHeight()) };
    }

    /* ---------- Day Arc ---------- */

    private static RemoteViews dayArc(Context ctx, int widgetId) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_up_next);
        JSONObject snapshot = HomeWidgetStore.snapshot(ctx);
        JSONObject session = SessionNotificationStore.sessionObject(ctx);
        JSONArray scheduled = list(snapshot, "today");
        JSONArray overdue = list(snapshot, "backlog");
        JSONArray goals = list(snapshot, "goals");
        int done = snapshot == null ? 0 : snapshot.optInt("todayDone");
        int[] accent = accent(snapshot);
        ArcPainter.Palette[] palette = dialPalettes(ctx, accent);
        // The dials get what the header, card and chips leave of the widget, less a
        // margin (drawn too tall they are shrunk to fit, under a caption that is
        // not), and only the height they need at this width; the card takes the
        // rest. Too short for both (4 x 2), the card steps aside for the dials.
        int[] size = size(ctx, widgetId, 330, 260);
        String tab = HomeWidgetStore.tab(ctx, widgetId);
        boolean goalTab = session == null && TAB_GOAL.equals(tab) && goals.length() > 0;
        int room = size[1] - 26 - 16 - 2 - 38 - 12;
        int cardHeight = goalTab ? 72 : 84;
        boolean compact = room - cardHeight < COMPACT_ARC_DP;
        int space = Math.max(60, compact ? room : room - cardHeight);
        int[] arc = { size[0] - 30, ArcPainter.fitHeightDp(size[0] - 30, space) };
        int spare = space - arc[1];
        String upNext = compact || session != null || goalTab || spare < 24 ? null
            : upNext(ctx, widgetId, TAB_BACKLOG.equals(tab) ? overdue : scheduled);
        if (upNext != null) spare -= 20;
        // The card grows into what is left; otherwise the dials sit in its middle.
        int toCard = compact || goalTab ? 0 : spare;
        stripExtraDp = toCard / 2;
        float dp = ctx.getResources().getDisplayMetrics().density;
        views.setViewPadding(R.id.day_arc_text, 0, 0, 0, Math.round((spare - toCard) / 2f * dp));
        views.setViewVisibility(R.id.day_upnext, upNext == null ? View.GONE : View.VISIBLE);
        if (upNext != null) views.setTextViewText(R.id.day_upnext, upNext);

        streakBadge(ctx, views, snapshot);
        fitSub(ctx, views, arc);
        JSONObject front;
        if (session != null) {
            front = focusView(ctx, views, snapshot, session, scheduled, overdue, done, accent, palette, arc);
        } else if (TAB_GOAL.equals(tab) && goals.length() > 0) {
            front = goalView(ctx, views, widgetId, snapshot, goals, palette, arc);
        } else {
            if (TAB_GOAL.equals(tab)) tab = TAB_SCHEDULED;
            front = taskView(ctx, views, widgetId, snapshot, TAB_BACKLOG.equals(tab) ? overdue : scheduled, done,
                TAB_BACKLOG.equals(tab), accent, palette, arc);
        }
        chips(ctx, views, widgetId, session != null ? "" : tab, done, scheduled, overdue, goals, front);
        if (compact) {
            views.setViewVisibility(R.id.day_strip, View.GONE);
            views.setViewVisibility(R.id.day_stats, View.GONE);
        }
        return views;
    }

    /** The dials' height under which the card steps aside (a 4 x 2 widget). */
    private static final int COMPACT_ARC_DP = 110;

    /** Extra padding above and below the card, from the room the dials leave (set by dayArc). */
    private static int stripExtraDp;

    /** The card after the one in front, for the card's third line when there is room. */
    private static String upNext(Context ctx, int widgetId, JSONArray cards) {
        int n = cards.length();
        int index = clamp(HomeWidgetStore.index(ctx, widgetId), n);
        JSONObject next = index + 1 < n ? cards.optJSONObject(index + 1) : null;
        return next == null ? null : "Up next · " + next.optString("title");
    }

    /** The streak in the header, or the amber countdown while a broken one can still be restored. */
    private static void streakBadge(Context ctx, RemoteViews views, JSONObject snapshot) {
        JSONObject streak = snapshot == null ? null : snapshot.optJSONObject("streak");
        JSONObject save = streak == null ? null : streak.optJSONObject("save");
        long left = save == null ? 0 : save.optLong("endsAt") - System.currentTimeMillis();
        if (left > 0) {
            views.setTextViewText(R.id.day_badge, "🔥 SAVE " + save.optInt("days") + " · " + timeLeft(left));
            color(ctx, views, R.id.day_badge, "setTextColor", R.color.widget_save);
            return;
        }
        int days = streak == null ? 0 : streak.optInt("days");
        views.setTextViewText(R.id.day_badge, days > 0 ? "🔥 " + days + (days == 1 ? " day" : " days") : "");
        color(ctx, views, R.id.day_badge, "setTextColor", R.color.widget_text2);
    }

    /** Scheduled or Backlog: a segment per task, the card in front in the strip. */
    private static JSONObject taskView(Context ctx, RemoteViews views, int widgetId, JSONObject snapshot, JSONArray cards,
                                       int done, boolean backlog, int[] accent, ArcPainter.Palette[] palette, int[] arc) {
        int n = cards.length();
        int index = clamp(HomeWidgetStore.index(ctx, widgetId), n);
        int[] segments = segments(backlog, backlog ? 0 : done, n, index);
        long[] focusToday = focusToday(snapshot, 0);
        setDial(views, p -> ArcPainter.dayArc(arc[0], arc[1], segments, -1, share(focusToday), dayLeftShare(),
            readings(focusToday, false), p), palette);
        String where = n > 0 ? " · " + (index + 1) + " OF " + n : "";
        views.setTextViewText(R.id.day_title, (backlog ? "TODAY · BACKLOG" : "TODAY") + where);
        color(ctx, views, R.id.day_title, "setTextColor", R.color.widget_text2);

        views.setViewVisibility(R.id.day_big, View.VISIBLE);
        views.setViewVisibility(R.id.day_timer, View.GONE);
        if (backlog) {
            views.setTextViewText(R.id.day_big, bold(String.valueOf(n)));
            color(ctx, views, R.id.day_big, "setTextColor", n > 0 ? R.color.widget_overdue : R.color.widget_text);
            JSONObject streak = snapshot == null ? null : snapshot.optJSONObject("streak");
            JSONObject save = streak == null ? null : streak.optJSONObject("save");
            boolean saving = save != null && save.optLong("endsAt") > System.currentTimeMillis();
            views.setTextViewText(R.id.day_sub, n == 0 ? "nothing overdue"
                : saving ? save.optString("hint") + "\nsaves your " + save.optInt("days") + "-day streak"
                : "overdue · oldest first");
        } else {
            SpannableStringBuilder big = bold(String.valueOf(done));
            big.append("/").append(String.valueOf(done + n));
            views.setTextViewText(R.id.day_big, big);
            color(ctx, views, R.id.day_big, "setTextColor", R.color.widget_text);
            views.setTextViewText(R.id.day_sub, done + n == 0 ? "nothing scheduled today"
                : ArcPainter.hasDials(arc[0], arc[1]) ? "tasks done" : "tasks done\n" + focusLine(focusToday));
        }
        views.setOnClickPendingIntent(R.id.day_arc_area, openApp(ctx));

        views.setViewVisibility(R.id.day_strip, View.VISIBLE);
        views.setViewVisibility(R.id.day_stats, View.GONE);
        views.setViewVisibility(R.id.day_pause, View.GONE);
        views.setViewVisibility(R.id.day_stop, View.GONE);
        if (n == 0) {
            emptyCard(ctx, views, backlog ? "Nothing overdue" : done > 0 ? "All done for today" : "Nothing scheduled");
            return null;
        }
        JSONObject card = cards.optJSONObject(index);
        fillCard(ctx, views, card, accent);
        arrows(ctx, views, n > 1);
        views.setOnClickPendingIntent(R.id.day_prev, dayAction(ctx, widgetId, "prev", null));
        views.setOnClickPendingIntent(R.id.day_next_btn, dayAction(ctx, widgetId, "next", null));
        views.setViewVisibility(R.id.day_play, View.VISIBLE);
        tint(ctx, views, R.id.day_play_bg, "setColorFilter", accent);
        views.setOnClickPendingIntent(R.id.day_play, dayAction(ctx, widgetId, "start", card.optString("id")));
        return card;
    }

    /** The arc's segments: Scheduled lights the finished ones, then the open ones with the one in front marked. */
    private static int[] segments(boolean backlog, int done, int open, int index) {
        int total = Math.min(MAX_SEGMENTS, done + open);
        int[] segments = new int[total];
        for (int i = 0; i < total; i++) {
            int card = i - done;
            if (card < 0) segments[i] = ArcPainter.DONE;
            else if (card == index) segments[i] = backlog ? ArcPainter.LATE_NOW : ArcPainter.NOW;
            else segments[i] = backlog ? ArcPainter.LATE : ArcPainter.OPEN;
        }
        return segments;
    }

    /**
     * The words inside the middle dial follow its size, so long ones never
     * reach the ring at any widget size: the count or timer is sized from the
     * radius and kept to one line ("…" past it); the line under it is as wide
     * as the opening between the dial's two ends, less their stroke and a
     * margin, three lines at most ("…" after), fewer on a small dial. Each
     * caption puts what matters first and a name last, so only a name is cut.
     * The words are sized in dp, so a large system font cannot push them out.
     */
    private static void fitSub(Context ctx, RemoteViews views, int[] arc) {
        float radius = ArcPainter.dayArcRadiusDp(arc[0], arc[1]);
        float density = ctx.getResources().getDisplayMetrics().density;
        float bigDp = Math.max(20, Math.min(34, radius * 0.46f));
        views.setTextViewTextSize(R.id.day_big, TypedValue.COMPLEX_UNIT_DIP, bigDp);
        views.setInt(R.id.day_big, "setMaxWidth", Math.round(1.5f * radius * density));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // The timer shrinks itself to fit its box (autoSize), so the box follows the dial.
            views.setViewLayoutWidth(R.id.day_timer, 1.5f * radius, TypedValue.COMPLEX_UNIT_DIP);
            views.setViewLayoutHeight(R.id.day_timer, bigDp + 6, TypedValue.COMPLEX_UNIT_DIP);
        }
        views.setTextViewTextSize(R.id.day_sub, TypedValue.COMPLEX_UNIT_DIP, 11);
        views.setInt(R.id.day_sub, "setMaxWidth", Math.round(Math.max(56, 1.73f * radius - 14) * density));
        views.setInt(R.id.day_sub, "setMaxLines", radius < 56 ? 1 : radius < 64 ? 2 : 3);
    }

    /** The strip's card: due day, goal path as on Today's cards, title, and the next step to do. */
    private static void fillCard(Context ctx, RemoteViews views, JSONObject card, int[] accent) {
        Calendar due = card.isNull("due") ? null : localDate(card.optString("due"));
        views.setViewVisibility(R.id.day_due, due == null ? View.GONE : View.VISIBLE);
        if (due != null) views.setTextViewText(R.id.day_due, "Due " + new SimpleDateFormat("MMM d", Locale.getDefault()).format(due.getTime()));
        // Two goal levels in a chip, the rest under the title; or "Quick task".
        boolean quick = card.isNull("origin");
        String origin = quick ? "" : card.optString("origin");
        views.setViewVisibility(R.id.day_origin, origin.isEmpty() ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.day_origin_text, origin);
        tint(ctx, views, R.id.day_origin_text, "setTextColor", accent);
        tint(ctx, views, R.id.day_origin_icon, "setColorFilter", accent);
        views.setTextViewText(R.id.day_eyebrow, quick ? "Quick task" : "");
        color(ctx, views, R.id.day_eyebrow, "setTextColor", R.color.widget_text2);
        views.setTextViewText(R.id.day_card_title, card.optString("title"));
        String path = card.optString("context");
        views.setTextViewText(R.id.day_path, path);
        views.setViewVisibility(R.id.day_path, path.isEmpty() ? View.GONE : View.VISIBLE);
        int done = card.optInt("done");
        int total = card.optInt("total");
        boolean open = total > 0 && done < total && !card.isNull("next");
        views.setViewVisibility(R.id.day_next_dot, open ? View.VISIBLE : View.GONE);
        views.setTextViewText(R.id.day_next, open ? card.optString("next") + " · " + (done + 1) + " of " + total
            : total == 0 ? "No steps" : "All steps done");
        views.setOnClickPendingIntent(R.id.day_card, openTarget(ctx, "task", card.optString("id")));
    }

    /** ‹ and › beside the card; without them the card keeps its usual margin. */
    private static void arrows(Context ctx, RemoteViews views, boolean show) {
        views.setViewVisibility(R.id.day_prev, show ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.day_next_btn, show ? View.VISIBLE : View.GONE);
        float dp = ctx.getResources().getDisplayMetrics().density;
        int vertical = Math.round((9 + stripExtraDp) * dp);
        views.setViewPadding(R.id.day_strip, Math.round((show ? 2 : 14) * dp), vertical, Math.round(9 * dp), vertical);
    }

    private static void emptyCard(Context ctx, RemoteViews views, String text) {
        views.setViewVisibility(R.id.day_due, View.GONE);
        views.setViewVisibility(R.id.day_origin, View.GONE);
        views.setViewVisibility(R.id.day_path, View.GONE);
        views.setTextViewText(R.id.day_eyebrow, "");
        views.setTextViewText(R.id.day_card_title, text);
        views.setViewVisibility(R.id.day_next_dot, View.GONE);
        views.setTextViewText(R.id.day_next, "Open YouDO to plan");
        arrows(ctx, views, false);
        views.setViewVisibility(R.id.day_play, View.GONE);
        views.setOnClickPendingIntent(R.id.day_card, openApp(ctx));
    }

    /** Goal: the gauge, days left, and your focus today, over the last 30 days and on the best of them. */
    private static JSONObject goalView(Context ctx, RemoteViews views, int widgetId, JSONObject snapshot, JSONArray goals,
                                       ArcPainter.Palette[] palette, int[] arc) {
        int n = goals.length();
        int index = clamp(HomeWidgetStore.index(ctx, widgetId), n);
        JSONObject goal = goals.optJSONObject(index);
        if (goal == null) goal = new JSONObject();
        int pct = Math.max(0, Math.min(100, goal.optInt("pct")));
        String title = goal.optString("title");
        long[] focusToday = focusToday(snapshot, 0);
        setDial(views, p -> ArcPainter.gauge(arc[0], arc[1], pct / 100f, share(focusToday), dayLeftShare(),
            readings(focusToday, false), p), palette);
        views.setTextViewText(R.id.day_title, "GOAL · " + (index + 1) + " OF " + n);
        color(ctx, views, R.id.day_title, "setTextColor", R.color.widget_text2);

        views.setViewVisibility(R.id.day_big, View.VISIBLE);
        views.setViewVisibility(R.id.day_timer, View.GONE);
        color(ctx, views, R.id.day_big, "setTextColor", R.color.widget_text);
        Calendar deadline = goal.isNull("deadline") ? null : localDate(goal.optString("deadline"));
        if (deadline != null) {
            long days = daysFromToday(deadline);
            views.setTextViewText(R.id.day_big, bold(String.valueOf(Math.abs(days))));
            views.setTextViewText(R.id.day_sub, (days < 0 ? (days == -1 ? "day overdue" : "days overdue") : days == 1 ? "day left" : "days left") + "\n" + title);
        } else {
            views.setTextViewText(R.id.day_big, bold(pct + "%"));
            views.setTextViewText(R.id.day_sub, "no deadline\n" + title);
        }

        // Only your focus here: a pace for the goal needs a fully planned goal to be honest.
        JSONObject focus = snapshot == null ? null : snapshot.optJSONObject("focus");
        long todayMs = focus == null ? 0 : focus.optLong("todayMs");
        long bestMs = focus == null ? 0 : focus.optLong("bestMs");
        Calendar bestDay = focus == null || focus.isNull("bestDate") ? null : localDate(focus.optString("bestDate"));
        // Past the best of the last 30 days: today's number turns amber.
        boolean newBest = bestDay != null && todayMs > bestMs;
        views.setTextViewText(R.id.day_stat_today, duration(todayMs));
        views.setTextColor(R.id.day_stat_today, newBest ? ArcPainter.FLAME : ContextCompat.getColor(ctx, R.color.widget_text));
        views.setTextViewText(R.id.day_stat_today_key, newBest ? "today · new best" : "today");
        views.setTextViewText(R.id.day_stat1, duration(focus == null ? 0 : focus.optLong("avgMs")));
        views.setTextViewText(R.id.day_stat_best, duration(bestMs));
        views.setTextViewText(R.id.day_stat_best_key, bestDay == null ? "best day"
            : "best · " + new SimpleDateFormat("MMM d", Locale.getDefault()).format(bestDay.getTime()));

        views.setViewVisibility(R.id.day_strip, View.GONE);
        views.setViewVisibility(R.id.day_stats, View.VISIBLE);
        views.setViewVisibility(R.id.day_goal_nav, n > 1 ? View.VISIBLE : View.GONE);
        views.setOnClickPendingIntent(R.id.day_goal_prev, dayAction(ctx, widgetId, "prev", null));
        views.setOnClickPendingIntent(R.id.day_goal_next, dayAction(ctx, widgetId, "next", null));
        PendingIntent openGoal = openTarget(ctx, "goal", goal.optString("id"));
        views.setOnClickPendingIntent(R.id.day_arc_area, openGoal);
        views.setOnClickPendingIntent(R.id.day_stats, openGoal);
        return goal;
    }

    /** Focusing: the timer in the arc's middle, its segment filling green with the task's steps. */
    private static JSONObject focusView(Context ctx, RemoteViews views, JSONObject snapshot, JSONObject session, JSONArray scheduled,
                                        JSONArray overdue, int done, int[] accent, ArcPainter.Palette[] palette, int[] arc) {
        boolean paused = session.optBoolean("isPaused", false);
        String taskId = session.optString("taskId");
        int inBacklog = indexOf(overdue, taskId);
        boolean backlog = inBacklog >= 0;
        JSONArray cards = backlog ? overdue : scheduled;
        int index = backlog ? inBacklog : indexOf(scheduled, taskId);
        JSONObject card = index >= 0 ? cards.optJSONObject(index) : null;
        int stepsDone = card == null ? 0 : card.optInt("done");
        int steps = card == null ? 0 : card.optInt("total");
        int[] segments = segments(backlog, backlog ? 0 : done, cards.length(), index);
        long focused = SessionNotificationStore.elapsedFocusMs(session, paused);
        long[] focusToday = focusToday(snapshot, focused);
        setDial(views, p -> ArcPainter.dayArc(arc[0], arc[1], segments,
            // Redrawn each minute while running (scheduleTick), so the readings can be exact.
            steps > 0 ? stepsDone / (float) steps : 0f, share(focusToday), dayLeftShare(), readings(focusToday, !paused), p), palette);

        views.setTextViewText(R.id.day_title, paused ? "❚❚ PAUSED" : "● FOCUSING");
        if (paused) tint(ctx, views, R.id.day_title, "setTextColor", accent);
        else color(ctx, views, R.id.day_title, "setTextColor", R.color.widget_live);
        String since = session.optString("wallClockStart", "");
        if (!since.isEmpty()) {
            views.setTextViewText(R.id.day_badge, "since " + since);
            color(ctx, views, R.id.day_badge, "setTextColor", R.color.widget_text3);
        }

        views.setViewVisibility(R.id.day_big, View.GONE);
        views.setViewVisibility(R.id.day_timer, View.VISIBLE);
        views.setChronometer(R.id.day_timer, SystemClock.elapsedRealtime() - focused, null, !paused);
        String title = SessionNotificationStore.title(ctx);
        views.setTextViewText(R.id.day_sub, ArcPainter.hasDials(arc[0], arc[1]) ? title : focusLine(focusToday) + "\n" + title);

        // The strip: the step being worked on, with pause or resume and stop.
        String next = card == null || card.isNull("next") ? "" : card.optString("next");
        views.setViewVisibility(R.id.day_strip, View.VISIBLE);
        views.setViewVisibility(R.id.day_stats, View.GONE);
        views.setViewVisibility(R.id.day_due, View.GONE);
        views.setViewVisibility(R.id.day_origin, View.GONE);
        views.setViewVisibility(R.id.day_path, View.GONE);
        views.setTextViewText(R.id.day_eyebrow, "NOW");
        color(ctx, views, R.id.day_eyebrow, "setTextColor", R.color.widget_live);
        views.setTextViewText(R.id.day_card_title, next.isEmpty() ? title : next);
        views.setViewVisibility(R.id.day_next_dot, View.GONE);
        views.setTextViewText(R.id.day_next, next.isEmpty() ? "since " + since : title);
        arrows(ctx, views, false);
        views.setViewVisibility(R.id.day_play, View.GONE);
        views.setViewVisibility(R.id.day_pause, View.VISIBLE);
        views.setViewVisibility(R.id.day_stop, View.VISIBLE);
        views.setImageViewResource(R.id.day_pause, paused ? R.drawable.ic_widget_resume : R.drawable.ic_widget_pause);
        views.setContentDescription(R.id.day_pause, paused ? "Resume focus" : "Pause focus");
        views.setOnClickPendingIntent(R.id.day_pause, SessionNotificationStore.actionIntent(ctx,
            paused ? SessionNotificationStore.ACTION_RESUME : SessionNotificationStore.ACTION_PAUSE));
        views.setOnClickPendingIntent(R.id.day_stop, stopIntent(ctx, taskId));
        PendingIntent openTask = openTarget(ctx, "task", taskId);
        views.setOnClickPendingIntent(R.id.day_card, openTask);
        views.setOnClickPendingIntent(R.id.day_arc_area, openTask);
        return card;
    }

    /** The chips: Scheduled, Backlog and the goal of what is in front, the view shown filled in. */
    private static void chips(Context ctx, RemoteViews views, int widgetId, String tab, int done,
                              JSONArray scheduled, JSONArray overdue, JSONArray goals, JSONObject front) {
        views.setTextViewText(R.id.chip_scheduled, "Scheduled " + done + "/" + (done + scheduled.length()));
        views.setTextViewText(R.id.chip_backlog, overdue.length() == 0 ? "No backlog" : overdue.length() + " overdue");

        // "Goal 42%" with one goal, "2 goals" with more (‹ › go through them). It opens on
        // the goal of the card in front, or the one shown.
        JSONObject goal = null;
        if (front != null && front.has("pct")) goal = front;
        else if (front != null && !front.isNull("goal")) goal = HomeWidgetStore.find(snapshotOf(ctx), "goals", front.optString("goal"));
        if (goal == null) goal = goals.optJSONObject(0);
        views.setViewVisibility(R.id.chip_goal, goal == null ? View.GONE : View.VISIBLE);
        if (goal != null) {
            views.setTextViewText(R.id.chip_goal, goals.length() > 1 ? goals.length() + " goals" : "Goal " + goal.optInt("pct") + "%");
            views.setOnClickPendingIntent(R.id.chip_goal, dayAction(ctx, widgetId, TAB_GOAL, goal.optString("id")));
        }

        boolean onScheduled = TAB_SCHEDULED.equals(tab);
        boolean onBacklog = TAB_BACKLOG.equals(tab);
        boolean onGoal = TAB_GOAL.equals(tab);
        views.setInt(R.id.chip_scheduled, "setBackgroundResource", onScheduled ? R.drawable.widget_chip_on : R.drawable.widget_box_bg);
        color(ctx, views, R.id.chip_scheduled, "setTextColor", onScheduled ? R.color.widget_tab_on_text : R.color.widget_text2);
        views.setInt(R.id.chip_backlog, "setBackgroundResource", onBacklog ? R.drawable.widget_chip_late : R.drawable.widget_box_bg);
        if (onBacklog) views.setTextColor(R.id.chip_backlog, Color.WHITE);
        else color(ctx, views, R.id.chip_backlog, "setTextColor", overdue.length() > 0 ? R.color.widget_overdue : R.color.widget_text2);
        views.setInt(R.id.chip_goal, "setBackgroundResource", onGoal ? R.drawable.widget_chip_on : R.drawable.widget_box_bg);
        color(ctx, views, R.id.chip_goal, "setTextColor", onGoal ? R.color.widget_tab_on_text : R.color.widget_text2);
        views.setOnClickPendingIntent(R.id.chip_scheduled, dayAction(ctx, widgetId, TAB_SCHEDULED, null));
        views.setOnClickPendingIntent(R.id.chip_backlog, dayAction(ctx, widgetId, TAB_BACKLOG, null));
    }

    private static JSONObject snapshotOf(Context ctx) {
        return HomeWidgetStore.snapshot(ctx);
    }

    /** ‹ or ›: the next or previous card or goal, looping round at either end. */
    static void step(Context ctx, int widgetId, boolean forward) {
        if (SessionNotificationStore.sessionObject(ctx) != null) return;
        String tab = HomeWidgetStore.tab(ctx, widgetId);
        JSONObject snapshot = HomeWidgetStore.snapshot(ctx);
        int count = list(snapshot, TAB_GOAL.equals(tab) ? "goals" : TAB_BACKLOG.equals(tab) ? "backlog" : "today").length();
        if (count < 2) return;
        int current = clamp(HomeWidgetStore.index(ctx, widgetId), count);
        HomeWidgetStore.setPlace(ctx, widgetId, tab, Math.floorMod(current + (forward ? 1 : -1), count));
        render(ctx, AppWidgetManager.getInstance(ctx), UpNextWidget.class, widgetId);
    }

    /** A goal chip: the goal view, on that goal. */
    static void showGoal(Context ctx, int widgetId, String goalId) {
        JSONArray goals = list(HomeWidgetStore.snapshot(ctx), "goals");
        HomeWidgetStore.setPlace(ctx, widgetId, TAB_GOAL, Math.max(0, indexOf(goals, goalId)));
        render(ctx, AppWidgetManager.getInstance(ctx), UpNextWidget.class, widgetId);
    }

    /**
     * Today's focus and the daily bar, {focusMs, barMs}: what the app last sent,
     * plus the session in progress (inProgressMs), which it has not counted yet.
     */
    private static long[] focusToday(JSONObject snapshot, long inProgressMs) {
        JSONObject focus = snapshot == null ? null : snapshot.optJSONObject("focus");
        long today = focus == null ? 0 : focus.optLong("todayMs");
        long bar = focus == null ? 0 : focus.optLong("barMs");
        return new long[] { Math.max(0, today) + Math.max(0, inProgressMs), bar > 0 ? bar : 4 * 3_600_000L };
    }

    /** The focus dial's share of the bar. */
    private static float share(long[] focus) {
        return focus[0] / (float) focus[1];
    }

    /** "1h 40m of 4h focus", or "4h 12m · focus bar hit 🔥" (a widget too narrow for the dials). */
    private static String focusLine(long[] focus) {
        if (focus[0] >= focus[1]) return duration(focus[0]) + " · focus bar hit 🔥";
        return duration(focus[0]) + " of " + barText(focus[1]) + " focus";
    }

    /** "4h", or "4h 30m" for a bar off the hour. */
    private static String barText(long barMs) {
        long minutes = barMs / 60_000;
        return minutes % 60 == 0 ? minutes / 60 + "h" : duration(barMs);
    }

    /** The fuel dial's day: full at 6:00, empty at midnight. */
    private static final int DAY_START_HOUR = 6;
    private static final long DAY_LENGTH_MS = (24 - DAY_START_HOUR) * 3_600_000L;

    /** What is left of the day until midnight, as the morning briefing counts it. */
    private static long dayLeftMs() {
        Calendar midnight = Calendar.getInstance();
        midnight.set(Calendar.HOUR_OF_DAY, 0);
        midnight.set(Calendar.MINUTE, 0);
        midnight.set(Calendar.SECOND, 0);
        midnight.set(Calendar.MILLISECOND, 0);
        midnight.add(Calendar.DAY_OF_MONTH, 1);
        return Math.max(0, midnight.getTimeInMillis() - System.currentTimeMillis());
    }

    /** The fuel dial's needle: full until 6:00 (its reading still counts to midnight). */
    private static float dayLeftShare() {
        return Math.min(DAY_LENGTH_MS, dayLeftMs()) / (float) DAY_LENGTH_MS;
    }

    /** "9½h", or "40m" in the last hour: a reading that may be up to half an hour old. */
    private static String roughly(long ms) {
        long halves = Math.round(ms / 1_800_000.0);
        if (ms < 3_600_000L) return Math.max(5, Math.round(ms / 300_000.0) * 5) + "m";
        return halves / 2 + (halves % 2 == 1 ? "\u00BD" : "") + "h";
    }

    /**
     * The readings under the dials: {focus today, its label, what is left of
     * the day, its label}. exact: redrawn each minute (a session is running);
     * otherwise the widget may wait half an hour to be redrawn, so what is
     * left of the day is given to the half hour.
     */
    private static String[] readings(long[] focus, boolean exact) {
        boolean hit = focus[0] >= focus[1];
        long over = focus[0] - focus[1];
        long left = dayLeftMs();
        return new String[] {
            duration(focus[0]),
            hit ? (over >= 60_000 ? "bar hit · +" + duration(over) : "bar hit") : "of " + barText(focus[1]) + " bar",
            left <= 0 ? "0m" : exact ? duration(left) : roughly(left),
            left <= 0 ? "day's done" : "left today",
        };
    }

    private static SpannableStringBuilder bold(String text) {
        SpannableStringBuilder out = new SpannableStringBuilder(text);
        out.setSpan(new StyleSpan(Typeface.BOLD), 0, text.length(), 0);
        return out;
    }

    /** "1h 40m", "40m" or "0m". */
    private static String duration(long ms) {
        long minutes = Math.max(0, ms) / 60_000;
        return minutes >= 60 ? minutes / 60 + "h " + String.format(Locale.US, "%02d", minutes % 60) + "m" : minutes + "m";
    }

    /** "4h", or "1.5h". */
    private static String hoursLabel(double hours) {
        return (hours == Math.rint(hours) ? String.valueOf((long) hours) : String.valueOf(hours)) + "h";
    }

    /** "43:33", or "1:13:44" from an hour on, like the live timer. */
    private static String clock(long ms) {
        long seconds = Math.max(0, ms) / 1000;
        long hours = seconds / 3600;
        return hours > 0
            ? String.format(Locale.US, "%d:%02d:%02d", hours, (seconds % 3600) / 60, seconds % 60)
            : String.format(Locale.US, "%02d:%02d", seconds / 60, seconds % 60);
    }

    /** "14h", or "40m" in the last hour. */
    private static String timeLeft(long ms) {
        long minutes = ms / 60_000;
        return minutes >= 60 ? minutes / 60 + "h" : Math.max(1, minutes) + "m";
    }

    private static int clamp(int index, int count) {
        return count == 0 ? 0 : Math.max(0, Math.min(index, count - 1));
    }

    private static int indexOf(JSONArray items, String id) {
        if (id == null) return -1;
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.optJSONObject(i);
            if (item != null && id.equals(item.optString("id"))) return i;
        }
        return -1;
    }

    private static JSONArray list(JSONObject snapshot, String key) {
        JSONArray items = snapshot == null ? null : snapshot.optJSONArray(key);
        return items != null ? items : new JSONArray();
    }

    /** A Scheduled or Backlog card by task id. */
    static JSONObject findTask(JSONObject snapshot, String taskId) {
        JSONObject card = HomeWidgetStore.find(snapshot, "today", taskId);
        return card != null ? card : HomeWidgetStore.find(snapshot, "backlog", taskId);
    }

    private static long daysFromToday(Calendar day) {
        return Math.round((day.getTimeInMillis() - startOfToday().getTimeInMillis()) / 86_400_000.0);
    }

    private static Calendar localDate(String iso) {
        try {
            String[] parts = iso.split("-");
            Calendar day = startOfToday();
            day.set(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]) - 1, Integer.parseInt(parts[2].substring(0, 2)));
            return day;
        } catch (Exception e) {
            return null;
        }
    }

    private static Calendar startOfToday() {
        Calendar day = Calendar.getInstance();
        day.set(Calendar.HOUR_OF_DAY, 0);
        day.set(Calendar.MINUTE, 0);
        day.set(Calendar.SECOND, 0);
        day.set(Calendar.MILLISECOND, 0);
        return day;
    }

    /* ---------- Room ---------- */

    private static RemoteViews room(Context ctx, int widgetId) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_room);
        JSONObject snapshot = HomeWidgetStore.snapshot(ctx);
        String roomId = HomeWidgetStore.choice(ctx, widgetId);
        JSONObject room = HomeWidgetStore.find(snapshot, "rooms", roomId);
        JSONArray rooms = snapshot == null ? null : snapshot.optJSONArray("rooms");
        if (room == null && roomId == null && rooms != null && rooms.length() == 1) {
            // In just one room: nothing to choose.
            room = rooms.optJSONObject(0);
            roomId = room == null ? null : room.optString("id");
            if (roomId != null) HomeWidgetStore.setChoice(ctx, widgetId, roomId);
        }
        if (room == null) {
            boolean noRooms = rooms == null || rooms.length() == 0;
            views.setTextViewText(R.id.room_message, rooms == null ? "Open YouDO to load your rooms"
                : rooms.length() == 0 ? "No rooms yet · create one in YouDO"
                : roomId == null ? "Tap to choose a room" : "Room left · tap to choose");
            views.setViewVisibility(R.id.room_content, View.GONE);
            views.setViewVisibility(R.id.room_canvas, View.GONE);
            views.setViewVisibility(R.id.room_message, View.VISIBLE);
            views.setOnClickPendingIntent(R.id.widget_root, noRooms ? openApp(ctx) : configure(ctx, widgetId));
            return views;
        }

        JSONArray members = room.optJSONArray("members");
        // The room's size, though never fewer seats than people in it.
        int seats = Math.max(2, Math.min(SLOT.length, Math.max(room.optInt("seats", SLOT.length), members == null ? 0 : members.length())));
        if (seats < SLOT.length) views = new RemoteViews(ctx.getPackageName(), seats == 2 ? R.layout.widget_room_duo : R.layout.widget_room_trio);

        views.setViewVisibility(R.id.room_message, View.GONE);
        views.setViewVisibility(R.id.room_content, View.VISIBLE);
        views.setViewVisibility(R.id.room_canvas, View.VISIBLE);
        int[] accent = accent(snapshot);
        double barHours = room.optDouble("barHours", 4);
        views.setTextViewText(R.id.room_icon, room.optString("icon", "🔥"));
        views.setTextViewText(R.id.room_name, room.optString("name"));
        views.setTextViewText(R.id.room_bar, hoursLabel(barHours) + " a day");

        long now = System.currentTimeMillis();
        boolean[] live = new boolean[SLOT.length];
        boolean[] seated = new boolean[SLOT.length];
        int[] tones = new int[SLOT.length];
        int liveCount = 0;
        int pausedCount = 0;
        int people = 0;
        int hitBar = 0;
        long together = 0;
        for (int i = 0; i < seats; i++) {
            JSONObject member = members == null ? null : members.optJSONObject(i);
            if (member == null) {
                // A free seat asks for a friend.
                views.setViewVisibility(RING[i], View.GONE);
                views.setImageViewResource(AVATAR[i], R.drawable.widget_invite);
                views.setInt(AVATAR[i], "setColorFilter", 0);
                views.setTextViewText(INITIAL[i], "+");
                color(ctx, views, INITIAL[i], "setTextColor", R.color.widget_text3);
                views.setTextViewText(MEMBER[i], "Invite");
                color(ctx, views, MEMBER[i], "setTextColor", R.color.widget_text3);
                views.setViewVisibility(TIME[i], View.GONE);
                views.setViewVisibility(AWAY[i], View.VISIBLE);
                views.setTextViewText(AWAY[i], "a friend");
                continue;
            }
            people++;
            seated[i] = true;
            String state = member.optString("state", "idle");
            long startedAt = member.isNull("startedAt") ? 0 : member.optLong("startedAt");
            boolean inSession = !"idle".equals(state) && startedAt > 0 && now - startedAt < LIVE_MAX_MS;
            boolean paused = inSession && "paused".equals(state);
            boolean focusing = inSession && !paused;
            // Each person's own bar, as the room shows it; the room's until theirs is known.
            double ownBar = member.optDouble("barHours", barHours);
            if (!(ownBar > 0)) ownBar = barHours;
            long barMs = Math.round(ownBar * 3_600_000);
            long todayMs = Math.max(0, member.optLong("todayMs"));
            if (inSession) {
                // The session in progress counts too: its focus so far.
                long end = paused ? Math.max(startedAt, member.optLong("updatedAt", now)) : now;
                todayMs += Math.max(0, end - startedAt - Math.max(0, member.optLong("pausedMs")));
            }
            together += todayMs;
            if (barMs > 0 && todayMs >= barMs) hitBar++;
            int tone = parseColor(member.optString("color"), 0xFF8A68C8);
            tones[i] = tone;

            views.setImageViewResource(AVATAR[i], R.drawable.widget_avatar);
            views.setInt(AVATAR[i], "setColorFilter", inSession ? tone : ColorUtils.blendARGB(tone, 0xFF8E8E93, 0.55f));
            views.setTextViewText(INITIAL[i], member.optString("initial", "?"));
            views.setTextColor(INITIAL[i], Color.WHITE);
            views.setTextViewText(MEMBER[i], member.optString("name", member.optString("initial", "?")));
            color(ctx, views, MEMBER[i], "setTextColor", R.color.widget_text);
            // The ring: today's focus against their bar.
            views.setViewVisibility(RING[i], View.VISIBLE);
            views.setProgressBar(RING[i], 100, barMs > 0 ? (int) Math.min(100, todayMs * 100 / barMs) : 0, false);
            tintProgress(views, RING[i], focusing ? LIVE : accent);
            views.setViewVisibility(TIME[i], focusing ? View.VISIBLE : View.GONE);
            views.setViewVisibility(AWAY[i], focusing ? View.GONE : View.VISIBLE);
            if (focusing) {
                live[i] = true;
                liveCount++;
                long focused = Math.max(0, now - startedAt - Math.max(0, member.optLong("pausedMs")));
                views.setChronometer(TIME[i], SystemClock.elapsedRealtime() - focused, "● %s", true);
            } else if (paused) {
                pausedCount++;
                // Plain text: a stopped Chronometer still recalculates from its base
                // whenever the launcher redraws it, so a paused time would creep up.
                // The clock stops where the pause began (its last update).
                long end = Math.max(startedAt, member.optLong("updatedAt", now));
                views.setTextViewText(AWAY[i], "Paused " + clock(end - startedAt - Math.max(0, member.optLong("pausedMs"))));
            } else {
                views.setTextViewText(AWAY[i], todayMs > 0 ? duration(todayMs) + " / " + hoursLabel(ownBar) : "away");
            }
        }
        boolean everyone = seats < SLOT.length && liveCount == seats;
        views.setTextViewText(R.id.room_live, liveCount == 0 ? (pausedCount > 0 ? pausedCount + " paused" : "nobody focusing")
            : everyone ? (seats == 2 ? "● both focusing" : "● all 3 focusing")
            : "● " + liveCount + " focusing");
        color(ctx, views, R.id.room_live, "setTextColor", liveCount == 0 ? R.color.widget_text3 : R.color.widget_live);
        // The triangle's bottom line shares its height with the third member, so it is shorter.
        views.setTextViewText(R.id.room_together, together == 0 ? "no focus yet today"
            : seats == 3 ? duration(together) + " together" : "together " + duration(together) + " today");
        views.setTextViewText(R.id.room_hit, people == 0 ? "" : hitBar + " of " + people + " hit the bar");

        // The lines, from each avatar to the room tile (its centre: the middle of
        // the content, less half the name and status under the tile).
        int[] size = size(ctx, widgetId, 330, 170);
        if (seats < SLOT.length) {
            smallRoomLines(views, size, seats, seated, live, tones, palette(ctx, accent));
            views.setOnClickPendingIntent(R.id.widget_root, openTarget(ctx, "room", roomId));
            return views;
        }
        float topY = 14 + 14 + 4 + 24;
        float bottomY = size[1] - 12 - 14 - 4 - 24;
        float leftX = 16 + 24;
        float rightX = size[0] - leftX;
        float[][] spots = {
            seated[0] ? new float[] { leftX, topY } : null,
            seated[1] ? new float[] { rightX, topY } : null,
            seated[2] ? new float[] { leftX, bottomY } : null,
            seated[3] ? new float[] { rightX, bottomY } : null,
        };
        float[] centre = { size[0] / 2f, size[1] / 2f - 17.5f };
        views.setImageViewBitmap(R.id.room_canvas, ArcPainter.roomLines(size[0], size[1], spots, live, centre, palette(ctx, accent)));
        views.setOnClickPendingIntent(R.id.widget_root, openTarget(ctx, "room", roomId));
        return views;
    }

    /** The lines of a room of 2 or 3, placed to match widget_room_duo and widget_room_trio. */
    private static void smallRoomLines(RemoteViews views, int[] size, int seats, boolean[] seated, boolean[] live, int[] tones, ArcPainter.Palette palette) {
        float w = size[0];
        float h = size[1];
        float cx = w / 2f;
        float cy;
        float radius;
        float[][] spots;
        float[][] ends;
        if (seats == 2) {
            cy = h / 2f - 17.5f;
            float seatY = h / 2f - 14.25f;
            radius = 28;
            spots = new float[][] { { 64, seatY }, { w - 64, seatY } };
            ends = new float[][] { { cx - 38, cy }, { cx + 38, cy } };
        } else {
            // On a very low widget the room gives up its status line to keep the third member in view.
            boolean low = h < 165;
            if (low) views.setViewVisibility(R.id.room_live, View.GONE);
            float block = low ? 73 : 87;
            float top = 14 + Math.max(0, h - 26 - 48 - block) / 5f;
            cy = top + 25;
            radius = 24;
            spots = new float[][] { { 54, 54 }, { w - 54, 54 }, { cx, h - 36 } };
            ends = new float[][] { { cx - 38, cy }, { cx + 38, cy }, { cx, top + block + 2 } };
        }
        for (int i = 0; i < spots.length; i++) {
            if (!seated[i]) spots[i] = null;
        }
        views.setImageViewBitmap(R.id.room_canvas, ArcPainter.roomBonds(size[0], size[1], spots, ends, radius, live, tones, new float[] { cx, cy }, palette));
    }

    private static int parseColor(String hex, int fallback) {
        try {
            return Color.parseColor(hex);
        } catch (Exception e) {
            return fallback;
        }
    }

    /* ---------- intents ---------- */

    private static int immutable() {
        return PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M ? PendingIntent.FLAG_IMMUTABLE : 0);
    }

    /** A tap on Day Arc, back to UpNextWidget. Each chip, arrow and card gets its own. */
    private static PendingIntent dayAction(Context ctx, int widgetId, String action, String id) {
        Intent intent = new Intent(ctx, UpNextWidget.class).setAction(ACTION_CARD);
        intent.setData(Uri.parse("youdo-widget://day/" + widgetId + "/" + action + (id == null ? "" : "/" + Uri.encode(id))));
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        intent.putExtra(EXTRA_ACTION, action);
        if (id != null) intent.putExtra(EXTRA_TASK, id);
        return PendingIntent.getBroadcast(ctx, 36100 + widgetId, intent, immutable());
    }

    static PendingIntent openApp(Context ctx) {
        Intent intent = new Intent(ctx, YouDoActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(ctx, 36001, intent, immutable());
    }

    /** Opens YouDO on a task, goal or room (YouDoActivity hands it to the app). */
    private static PendingIntent openTarget(Context ctx, String kind, String id) {
        if (id == null || id.isEmpty()) return openApp(ctx);
        Intent intent = new Intent(ctx, YouDoActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        // Its own data, so each target keeps its own PendingIntent.
        intent.setData(Uri.parse("youdo-widget://open/" + kind + "/" + Uri.encode(id)));
        intent.putExtra(EXTRA_OPEN, kind + ":" + id);
        return PendingIntent.getActivity(ctx, 36003, intent, immutable());
    }

    private static PendingIntent stopIntent(Context ctx, String taskId) {
        Intent intent = new Intent(ctx, YouDoActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        intent.putExtra(EXTRA_STOP_TASK, taskId);
        return PendingIntent.getActivity(ctx, 36002, intent, immutable());
    }

    private static PendingIntent configure(Context ctx, int widgetId) {
        Intent intent = new Intent(ctx, WidgetConfigActivity.class);
        intent.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId);
        intent.setData(Uri.parse("youdo-widget://configure/" + widgetId));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(ctx, 36200 + widgetId, intent, immutable());
    }
}
