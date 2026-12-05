package com.mattedhairr.youdo;

import android.graphics.Bitmap;
import android.graphics.BlurMaskFilter;
import android.graphics.Canvas;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import androidx.core.graphics.ColorUtils;

/**
 * Draws the shapes widgets cannot be built from: Dashboard's task arc or goal
 * gauge between its two dials, and the Room widget's lines. Drawn at 1.5 px per dp, which keeps the bitmaps
 * small enough to send to the launcher while staying smooth.
 */
final class ArcPainter {
    static final int OPEN = 0;
    static final int DONE = 1;
    static final int NOW = 2;
    static final int LATE = 3;
    static final int LATE_NOW = 4;

    private static final float SCALE = 1.5f;
    /** The focus dial's amber. */
    static final int FLAME = 0xFFFFA94D;
    private static final int NEEDLE = 0xFFFF6A3D;
    private static final int FUEL = 0xFF7CC4FF;
    /** Narrower or lower than this, the dials step aside and the arc takes the room. */
    private static final int DIALS_MIN_WIDTH_DP = 290;
    private static final int DIALS_MIN_HEIGHT_DP = 92;
    private static final float DIAL_R = 30;
    /** From each side to a dial's centre. */
    private static final float DIAL_X = 40;
    /** The room each side keeps for its dial, from the edge to the arc. */
    private static final float DIAL_SIDE = 98;

    private ArcPainter() {}

    /** The colours to draw with, for the phone's current light or dark mode. */
    static final class Palette {
        final int accent;
        final int dim;
        final int knob;
        final int late;
        final int live;
        /** The dials' second line of text. */
        final int text2;

        Palette(int accent, int dim, int knob, int late, int live, int text2) {
            this.accent = accent;
            this.dim = dim;
            this.knob = knob;
            this.late = late;
            this.live = live;
            this.text2 = text2;
        }
    }

    /** Whether a box this size shows the two dials beside the arc. */
    static boolean hasDials(int widthDp, int heightDp) {
        return widthDp >= DIALS_MIN_WIDTH_DP && heightDp >= DIALS_MIN_HEIGHT_DP;
    }

    /** The middle dial's sweep, as the two small dials': from lower left, over the top, to lower right. */
    private static final float ARC_START = 150;
    private static final float ARC_SWEEP = 240;
    /** The room above the middle dial, under the header. */
    private static final float TOP = 14;

    /**
     * The middle dial, as {centre x, centre y, radius} in px: its two ends
     * (half a radius under the centre) just above the bottom, as large as the
     * height allows, less the dials' room at the sides. The count and its
     * caption sit inside it, between the ends.
     */
    private static float[] frame(int w, int h, boolean dials) {
        float feet = h - 9 * SCALE;
        float side = (dials ? DIAL_SIDE : 16) * SCALE;
        float r = Math.max(10 * SCALE, Math.min(w / 2f - side, (feet - TOP * SCALE) / 1.5f));
        return new float[] { w / 2f, feet - r / 2, r };
    }

    /** The faint track the whole dial runs on, with round ends. */
    private static void track(Canvas canvas, RectF box, Palette palette) {
        canvas.drawArc(box, ARC_START, ARC_SWEEP, false, stroke(ColorUtils.setAlphaComponent(palette.dim, (palette.dim >>> 24) / 2), 12));
    }

    /** A round end on the dial, in the colour of the part that meets it. */
    private static void end(Canvas canvas, float[] f, float degrees, int color) {
        float[] at = point(f, f[2], degrees);
        canvas.drawCircle(at[0], at[1], 3.5f * SCALE, fill(color));
    }

    /**
     * The height the dials need at this width, at most maxHeightDp: the middle
     * dial as wide as the side dials allow, so nothing is left empty above it.
     */
    static int fitHeightDp(int widthDp, int maxHeightDp) {
        float side = hasDials(widthDp, maxHeightDp) ? DIAL_SIDE : 16;
        int need = (int) Math.ceil(1.5f * (widthDp / 2f - side) + 9 + TOP);
        return Math.min(maxHeightDp, Math.max(DIALS_MIN_HEIGHT_DP, need));
    }

    /** The arc's radius in dp at this size, as dayArc and gauge draw it. */
    static float dayArcRadiusDp(int widthDp, int heightDp) {
        return frame(Math.round(widthDp * SCALE), Math.round(heightDp * SCALE), hasDials(widthDp, heightDp))[2] / SCALE;
    }

    private static Paint stroke(int color, float widthDp) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeWidth(widthDp * SCALE);
        paint.setColor(color);
        return paint;
    }

    private static Paint fill(int color) {
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(color);
        return paint;
    }

    private static Paint glow(Paint base, float radiusDp, int alpha) {
        Paint paint = new Paint(base);
        paint.setMaskFilter(new BlurMaskFilter(radiusDp * SCALE, BlurMaskFilter.Blur.NORMAL));
        paint.setAlpha(alpha);
        return paint;
    }

    private static Bitmap bitmap(int widthDp, int heightDp) {
        return Bitmap.createBitmap(Math.max(1, Math.round(widthDp * SCALE)), Math.max(1, Math.round(heightDp * SCALE)), Bitmap.Config.ARGB_8888);
    }

    private static float[] point(float[] f, float radius, float degrees) {
        double a = Math.toRadians(degrees);
        return new float[] { (float) (f[0] + radius * Math.cos(a)), (float) (f[1] + radius * Math.sin(a)) };
    }

    private static float[] point(float cx, float cy, float radius, float degrees) {
        return point(new float[] { cx, cy }, radius, degrees);
    }

    /** The knob that marks where you are: a disc with a hole the arc shows through. */
    private static void knob(Canvas canvas, float[] at, int color, int centre) {
        canvas.drawCircle(at[0], at[1], 6 * SCALE, fill(color));
        canvas.drawCircle(at[0], at[1], 2.6f * SCALE, fill(centre));
    }

    private static RectF circle(float cx, float cy, float r) {
        return new RectF(cx - r, cy - r, cx + r, cy + r);
    }

    /** Tick marks just inside a dial's rim, from start through sweep, count + 1 of them. */
    private static void ticks(Canvas canvas, float cx, float cy, float r, float start, float sweep, int count, int major,
                              float litTo, int lit, int unlit) {
        for (int i = 0; i <= count; i++) {
            float a = start + sweep * i / count;
            boolean big = i % major == 0;
            float[] from = point(cx, cy, r - 6 * SCALE, a);
            float[] to = point(cx, cy, r - (big ? 11 : 9) * SCALE, a);
            Paint tick = stroke(a <= litTo + 0.01f ? lit : unlit, big ? 1.6f : 1f);
            tick.setStrokeCap(Paint.Cap.BUTT);
            canvas.drawLine(from[0], from[1], to[0], to[1], tick);
        }
    }

    private static void needle(Canvas canvas, float cx, float cy, float r, float at, Palette palette) {
        float[] tip = point(cx, cy, r - 3 * SCALE, at);
        float[] tail = point(cx, cy, 6 * SCALE, at + 180);
        canvas.drawLine(tail[0], tail[1], tip[0], tip[1], stroke(NEEDLE, 2.2f));
        canvas.drawCircle(cx, cy, 4.6f * SCALE, fill(palette.knob));
        canvas.drawCircle(cx, cy, 1.8f * SCALE, fill(palette.dim));
    }

    private static Paint label(int color, float sizeDp) {
        Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
        text.setTextSize(sizeDp * SCALE);
        text.setTextAlign(Paint.Align.CENTER);
        text.setTypeface(Typeface.DEFAULT_BOLD);
        text.setColor(color);
        return text;
    }

    /**
     * The two dials in the upper corners, a little above the top of the arc:
     * on the left today's focus toward the bar (focus, its share; 1 or more
     * once reached), ending at a flame that glows with the dial once the bar
     * is hit; on the right what is left of the day (dayLeft, 1 at 6:00 to 0 at
     * midnight), red in its last two hours. Under each, its reading
     * (readings: focus, its label, the day left, its label), drawn here so it
     * stays centred under its dial however the launcher scales the picture.
     */
    private static void dials(Canvas canvas, float[] f, int w, int h, float focus, float dayLeft, String[] readings, Palette palette) {
        float r = DIAL_R * SCALE;
        float cy = Math.max((DIAL_R + 4) * SCALE, Math.min(f[1] - f[2] + (DIAL_R + 1) * SCALE, h - (DIAL_R / 2 + 43) * SCALE));
        int tick = ColorUtils.blendARGB(palette.dim, palette.knob, 0.35f);
        float start = 150;
        float sweep = 240;

        // Focus toward the bar.
        float cx = DIAL_X * SCALE;
        boolean hit = focus >= 1;
        float at = start + sweep * Math.max(0f, Math.min(1f, focus));
        canvas.drawArc(circle(cx, cy, r), start, sweep, false, stroke(palette.dim, 3.5f));
        if (focus > 0) {
            if (hit) canvas.drawArc(circle(cx, cy, r), start, at - start, false, glow(stroke(FLAME, 6), 4, 150));
            canvas.drawArc(circle(cx, cy, r), start, at - start, false, stroke(FLAME, 3.5f));
        }
        ticks(canvas, cx, cy, r, start, sweep, 8, 4, at, FLAME, tick);
        float[] tip = point(cx, cy, r + 9 * SCALE, start + sweep);
        if (hit) canvas.drawCircle(tip[0], tip[1], 7 * SCALE, glow(fill(FLAME), 5, 120));
        Paint flame = label(0xFFFFFFFF, hit ? 13 : 11);
        canvas.drawText("🔥", tip[0], tip[1] + (hit ? 4.5f : 4) * SCALE, flame);
        needle(canvas, cx, cy, r, at, palette);

        // What is left of the day.
        cx = (w / SCALE - DIAL_X) * SCALE;
        float left = Math.max(0f, Math.min(1f, dayLeft));
        boolean low = left < 2f / 18;
        at = start + sweep * left;
        canvas.drawArc(circle(cx, cy, r), start, sweep, false, stroke(palette.dim, 3.5f));
        canvas.drawArc(circle(cx, cy, r), start, sweep * 2 / 18, false, stroke(ColorUtils.setAlphaComponent(palette.late, 130), 3.5f));
        if (left > 0) canvas.drawArc(circle(cx, cy, r), start, at - start, false, stroke(low ? palette.late : FUEL, 3.5f));
        ticks(canvas, cx, cy, r, start, sweep, 4, 2, -1, tick, tick);
        float[] empty = point(cx, cy, r + 9 * SCALE, start);
        float[] full = point(cx, cy, r + 9 * SCALE, start + sweep);
        canvas.drawText("E", empty[0], empty[1] + 3.5f * SCALE, label(low ? palette.late : tick, 9));
        canvas.drawText("F", full[0], full[1] + 3.5f * SCALE, label(tick, 9));
        needle(canvas, cx, cy, r, at, palette);

        if (readings == null) return;
        reading(canvas, DIAL_X * SCALE, cy, w, readings[0], readings[1], hit ? FLAME : palette.knob, palette);
        reading(canvas, w - DIAL_X * SCALE, cy, w, readings[2], readings[3], low ? palette.late : palette.knob, palette);
    }

    /** A dial's reading, centred under it, kept inside the picture when it is wide. */
    private static void reading(Canvas canvas, float cx, float cy, int w, String value, String key, int color, Palette palette) {
        Paint top = label(color, 13.5f);
        Paint under = label(palette.text2, 10);
        float half = Math.max(top.measureText(value), under.measureText(key)) / 2 + SCALE;
        float x = Math.max(half, Math.min(w - half, cx));
        float baseline = cy + (DIAL_R / 2 + 26) * SCALE;
        canvas.drawText(value, x, baseline, top);
        canvas.drawText(key, x, baseline + 14 * SCALE, under);
    }

    /**
     * Dashboard: the middle dial, one part per task (OPEN, DONE, NOW, LATE or
     * LATE_NOW), between the two small dials (focus and dayLeft, see dials).
     * The parts lie on a faint track with thin gaps; done and overdue ones
     * glow. While focusing, nowFill (0..1) fills the current part in green as
     * its steps are done; it is below 0 otherwise.
     */
    static Bitmap dayArc(int widthDp, int heightDp, int[] segments, float nowFill, float focus, float dayLeft,
                         String[] readings, Palette palette) {
        Bitmap bitmap = bitmap(widthDp, heightDp);
        Canvas canvas = new Canvas(bitmap);
        boolean withDials = hasDials(widthDp, heightDp);
        float[] f = frame(bitmap.getWidth(), bitmap.getHeight(), withDials);
        if (withDials) dials(canvas, f, bitmap.getWidth(), bitmap.getHeight(), focus, dayLeft, readings, palette);
        RectF box = new RectF(f[0] - f[2], f[1] - f[2], f[0] + f[2], f[1] + f[2]);
        track(canvas, box, palette);
        int n = segments.length;
        if (n == 0) return bitmap;
        float gap = n == 1 ? 0 : Math.min(2.4f, 60f / n);
        float per = (ARC_SWEEP - (n - 1) * gap) / n;
        float[] marker = null;
        int markerColor = palette.accent;
        int firstColor = 0;
        int lastColor = 0;
        for (int i = 0; i < n; i++) {
            float start = ARC_START + i * (per + gap);
            float length = Math.max(0.5f, per);
            int state = segments[i];
            boolean late = state == LATE || state == LATE_NOW;
            boolean now = state == NOW || state == LATE_NOW;
            int color = state == OPEN ? palette.dim : late ? palette.late : palette.accent;
            if (state == DONE || late) {
                Paint halo = glow(stroke(color, 11), 4, 90);
                halo.setStrokeCap(Paint.Cap.BUTT);
                canvas.drawArc(box, start, length, false, halo);
            }
            int shade = now ? ColorUtils.setAlphaComponent(color, 90) : late ? ColorUtils.setAlphaComponent(color, 215) : color;
            Paint segment = stroke(shade, 7);
            segment.setStrokeCap(Paint.Cap.BUTT);
            canvas.drawArc(box, start, length, false, segment);
            if (i == 0) firstColor = shade;
            if (i == n - 1) lastColor = shade;
            if (now) {
                float done = nowFill >= 0 ? length * Math.min(1f, nowFill) : 0;
                if (nowFill >= 0 && done > 0) {
                    Paint progress = stroke(palette.live, 7);
                    progress.setStrokeCap(Paint.Cap.BUTT);
                    canvas.drawArc(box, start, done, false, progress);
                    if (i == 0) firstColor = palette.live;
                }
                marker = point(f, f[2], start + done);
                markerColor = nowFill >= 0 ? palette.live : color;
            }
        }
        end(canvas, f, ARC_START, firstColor);
        end(canvas, f, ARC_START + ARC_SWEEP, lastColor);
        if (marker != null) knob(canvas, marker, palette.knob, markerColor);
        return bitmap;
    }

    /** The goal gauge: the share of the goal done, along the middle dial, glowing; the dials beside it. */
    static Bitmap gauge(int widthDp, int heightDp, float pct, float focus, float dayLeft, String[] readings, Palette palette) {
        Bitmap bitmap = bitmap(widthDp, heightDp);
        Canvas canvas = new Canvas(bitmap);
        boolean withDials = hasDials(widthDp, heightDp);
        float[] f = frame(bitmap.getWidth(), bitmap.getHeight(), withDials);
        if (withDials) dials(canvas, f, bitmap.getWidth(), bitmap.getHeight(), focus, dayLeft, readings, palette);
        RectF box = new RectF(f[0] - f[2], f[1] - f[2], f[0] + f[2], f[1] + f[2]);
        track(canvas, box, palette);
        float sweep = ARC_SWEEP * Math.max(0f, Math.min(1f, pct));
        int faded = ColorUtils.setAlphaComponent(palette.accent, 130);
        if (sweep > 0) {
            Paint halo = glow(stroke(palette.accent, 11), 4, 90);
            halo.setStrokeCap(Paint.Cap.BUTT);
            canvas.drawArc(box, ARC_START, sweep, false, halo);
            Paint fill = stroke(palette.accent, 7);
            fill.setStrokeCap(Paint.Cap.BUTT);
            fill.setShader(new LinearGradient(f[0] - f[2], 0, f[0] + f[2], 0, faded, palette.accent, Shader.TileMode.CLAMP));
            canvas.drawArc(box, ARC_START, sweep, false, fill);
        }
        end(canvas, f, ARC_START, sweep > 0 ? faded : palette.dim);
        end(canvas, f, ARC_START + ARC_SWEEP, sweep >= ARC_SWEEP ? palette.accent : palette.dim);
        knob(canvas, point(f, f[2], ARC_START + sweep), palette.knob, palette.accent);
        return bitmap;
    }

    /**
     * The Room widget's lines, from each member's avatar to the room tile in the
     * middle: glowing green for whoever is focusing, dotted otherwise; the room
     * glows while anyone is. Each line leaves the avatar's edge toward the gap
     * between the two rows and curves into the tile's side, clear of the names.
     * Seats are avatar centres {x, y} in dp, in the order top left, top right,
     * bottom left, bottom right; null for an empty seat. centre is the tile's.
     */
    static Bitmap roomLines(int widthDp, int heightDp, float[][] seats, boolean[] live, float[] centre, Palette palette) {
        Bitmap bitmap = bitmap(widthDp, heightDp);
        Canvas canvas = new Canvas(bitmap);
        float cx = centre[0] * SCALE;
        float cy = centre[1] * SCALE;
        boolean anyLive = false;
        for (int i = 0; i < seats.length; i++) {
            if (seats[i] == null) continue;
            float dx = i % 2 == 0 ? 1 : -1;
            float dy = i < 2 ? 1 : -1;
            float edge = 24 * SCALE * 0.72f;
            float sx = seats[i][0] * SCALE + dx * edge;
            float sy = seats[i][1] * SCALE + dy * edge;
            float ex = cx - dx * 27 * SCALE;
            float ey = cy + (dy > 0 ? 2 : 12) * SCALE;
            Path path = new Path();
            path.moveTo(sx, sy);
            path.quadTo(cx - dx * 72 * SCALE, sy + dy * 3 * SCALE, ex, ey);
            if (live[i]) {
                anyLive = true;
                Paint line = stroke(palette.live, 2);
                canvas.drawPath(path, glow(line, 4, 160));
                canvas.drawPath(path, line);
            } else {
                Paint line = stroke(palette.dim, 1.4f);
                line.setPathEffect(new DashPathEffect(new float[] { 3 * SCALE, 5 * SCALE }, 0));
                canvas.drawPath(path, line);
            }
        }
        if (anyLive) canvas.drawCircle(cx, cy, 34 * SCALE, glow(fill(palette.live), 18, 90));
        return bitmap;
    }

    /**
     * The lines of a room of 2 or 3: an open ring over the room tile (in the app's
     * accent, green while anyone focuses, doubled while everyone does) and a bond
     * from each member's avatar to it. A focusing member's bond glows from their
     * own colour into green and ends in bright dots; the others are dotted.
     * seats are avatar centres in dp, null for an empty seat; ends are where each
     * bond stops; radius is how far from a seat's centre it starts.
     */
    static Bitmap roomBonds(int widthDp, int heightDp, float[][] seats, float[][] ends, float radius, boolean[] live, int[] tones, float[] centre, Palette palette) {
        Bitmap bitmap = bitmap(widthDp, heightDp);
        Canvas canvas = new Canvas(bitmap);
        float cx = centre[0] * SCALE;
        float cy = centre[1] * SCALE;
        int people = 0;
        int liveCount = 0;
        for (int i = 0; i < seats.length; i++) {
            if (seats[i] == null) continue;
            people++;
            if (live[i]) liveCount++;
            float ex = ends[i][0] * SCALE;
            float ey = ends[i][1] * SCALE;
            float dx = ex - seats[i][0] * SCALE;
            float dy = ey - seats[i][1] * SCALE;
            float length = Math.max(1, (float) Math.hypot(dx, dy));
            float sx = seats[i][0] * SCALE + dx / length * (radius + 1) * SCALE;
            float sy = seats[i][1] * SCALE + dy / length * (radius + 1) * SCALE;
            // A slight bow, so the bond reads as drawn rather than ruled.
            float bow = Math.min(6 * SCALE, length * 0.12f);
            float side = dx < 0 ? -1 : 1;
            Path path = new Path();
            path.moveTo(sx, sy);
            path.quadTo((sx + ex) / 2 - dy / length * bow * side, (sy + ey) / 2 + dx / length * bow * side, ex, ey);
            if (live[i]) {
                canvas.drawPath(path, glow(stroke(palette.live, 2.4f), 5, 170));
                Paint line = stroke(palette.live, 2.4f);
                line.setShader(new LinearGradient(sx, sy, ex, ey, tones[i], palette.live, Shader.TileMode.CLAMP));
                canvas.drawPath(path, line);
                canvas.drawCircle(sx, sy, 2.6f * SCALE, fill(tones[i]));
                canvas.drawCircle(ex, ey, 2.6f * SCALE, fill(palette.live));
            } else {
                Paint line = stroke(palette.dim, 1.4f);
                line.setPathEffect(new DashPathEffect(new float[] { 3 * SCALE, 5 * SCALE }, 0));
                canvas.drawPath(path, line);
                canvas.drawCircle(ex, ey, 1.8f * SCALE, fill(palette.dim));
            }
        }
        // Open at the bottom, where the room's name sits.
        RectF ring = new RectF(cx - 36 * SCALE, cy - 36 * SCALE, cx + 36 * SCALE, cy + 36 * SCALE);
        if (liveCount > 0) {
            canvas.drawCircle(cx, cy, 34 * SCALE, glow(fill(palette.live), 18, 110));
            Paint arc = stroke(palette.live, 1.6f);
            canvas.drawArc(ring, 150, 240, false, glow(arc, 3, 170));
            canvas.drawArc(ring, 150, 240, false, arc);
            if (liveCount == people && people > 1) {
                ring.inset(-5 * SCALE, -5 * SCALE);
                Paint outer = stroke(palette.live, 1);
                outer.setAlpha(120);
                canvas.drawArc(ring, 165, 210, false, outer);
            }
        } else {
            Paint arc = stroke(palette.accent, 1.2f);
            arc.setAlpha(90);
            canvas.drawArc(ring, 150, 240, false, arc);
        }
        return bitmap;
    }
}
