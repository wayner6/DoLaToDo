const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

const MARKER = "# dolatodo-r8-workmanager-keep";

const EXTRA_PROGUARD_RULES = `
${MARKER}
# Keep RoomDatabase, WorkManager, and AndroidX Startup classes instantiated via reflection
# under R8 full mode (required by expo-background-task in Android release builds).
-keep class * extends androidx.room.RoomDatabase {
    <init>();
}
-keep class androidx.work.impl.WorkDatabase_Impl {
    <init>(...);
}
-keep class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}
-keep class * implements androidx.startup.Initializer {
    <init>();
}
# Keep native Android Home Widget bridge module and providers under R8 full mode.
-keep class com.dolatodo.app.widget.** {
    *;
}
`;

function withAndroidProguardRules(config) {
  return withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const proguardPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        "app",
        "proguard-rules.pro",
      );
      const current = fs.existsSync(proguardPath)
        ? fs.readFileSync(proguardPath, "utf8")
        : "";
      if (!current.includes(MARKER)) {
        const next = `${current.trimEnd()}\n${EXTRA_PROGUARD_RULES.trimStart()}`;
        fs.writeFileSync(proguardPath, next, "utf8");
      }
      return modConfig;
    },
  ]);
}

module.exports = withAndroidProguardRules;
