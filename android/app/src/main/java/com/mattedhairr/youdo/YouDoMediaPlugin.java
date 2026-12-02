package com.mattedhairr.youdo;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;

/**
 * Saves a picture (the journey poster) into Photos, under Pictures/YouDO.
 * A save with the same file name replaces YouDO's earlier copy, so edits
 * never pile up. Android 10 and later only (no storage permission needed);
 * older phones get "UNSUPPORTED" and the app offers Share instead.
 */
@CapacitorPlugin(name = "YouDoMedia")
public class YouDoMediaPlugin extends Plugin {

    @PluginMethod
    public void saveImage(PluginCall call) {
        String data = call.getString("data");
        String fileName = call.getString("fileName");
        if (data == null || data.isEmpty() || fileName == null || fileName.isEmpty()) {
            call.reject("Missing picture");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("Saving to Photos needs Android 10 or later", "UNSUPPORTED");
            return;
        }
        ContentResolver resolver = getContext().getContentResolver();
        Uri collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
        String folder = Environment.DIRECTORY_PICTURES + "/YouDO";

        // Replace an earlier copy YouDO saved under the same name (only YouDO's own files can go).
        try {
            resolver.delete(
                collection,
                MediaStore.Images.Media.DISPLAY_NAME + "=? AND " + MediaStore.Images.Media.RELATIVE_PATH + " LIKE ?",
                new String[] { fileName, folder + "%" }
            );
        } catch (Exception ignored) {
            // A copy from before a reinstall belongs to no one we can delete; the new one is saved beside it.
        }

        Uri uri = null;
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
            values.put(MediaStore.Images.Media.RELATIVE_PATH, folder);
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            uri = resolver.insert(collection, values);
            if (uri == null) {
                call.reject("Could not save the picture");
                return;
            }
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) throw new IllegalStateException("No output stream");
                out.write(bytes);
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(uri, done, null, null);
            JSObject result = new JSObject();
            result.put("uri", uri.toString());
            call.resolve(result);
        } catch (Exception e) {
            if (uri != null) {
                try {
                    resolver.delete(uri, null, null);
                } catch (Exception ignored) {
                    // Nothing more to clean up.
                }
            }
            call.reject("Could not save the picture", e);
        }
    }
}
