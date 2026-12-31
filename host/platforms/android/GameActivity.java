package org.threeblood.app;

import android.content.pm.ApplicationInfo;
import android.os.Bundle;
import org.libsdl.app.SDLActivity;

// SDL's activity with the program of tools/native/build. A debug package also takes the test settings of the
// host: am start -e STRESS_MODE capture.
public class GameActivity extends SDLActivity {
    @Override protected String[] getLibraries() { return new String[] { "SDL3", "wgpu_native", "threeblood_sound", "main" }; }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Bundle extras = getIntent().getExtras();
        if (extras == null || (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0) return;
        for (String name : extras.keySet()) if (name.startsWith("STRESS_")) nativeSetenv(name, extras.getString(name));
    }
}
