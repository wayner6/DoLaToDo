const fs = require("node:fs");
const path = require("node:path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const SOURCE_ROOT = path.join(__dirname, "android-widget");
const PACKAGE_IMPORT = "import com.dolatodo.app.widget.TodoWidgetPackage";
const PACKAGE_ADD = "add(TodoWidgetPackage())";

const WIDGETS = [
  {
    receiver: ".widget.TodoWidgetProvider",
    label: "@string/widget_title",
    info: "@xml/todo_widget_info",
  },
  {
    receiver: ".widget.TodoAddWidgetProvider",
    label: "@string/widget_add_title",
    info: "@xml/todo_add_widget_info",
  },
  {
    receiver: ".widget.TodoStatsWidgetProvider",
    label: "@string/widget_stats_title",
    info: "@xml/todo_stats_widget_info",
  },
];

const CONFIG_ACTIVITIES = [
  ".widget.TodoWidgetConfigActivity",
  ".widget.TodoAddWidgetConfigActivity",
  ".widget.TodoStatsWidgetConfigActivity",
];

function copyRecursive(source, destination) {
  const stat = fs.statSync(source);
  if (stat.isDirectory()) {
    fs.mkdirSync(destination, { recursive: true });
    for (const entry of fs.readdirSync(source)) {
      copyRecursive(path.join(source, entry), path.join(destination, entry));
    }
    return;
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

function patchMainApplication(filePath) {
  if (!fs.existsSync(filePath)) return;
  let text = fs.readFileSync(filePath, "utf8");
  const original = text;

  if (!text.includes(PACKAGE_IMPORT)) {
    text = text.replace(
      /(import expo\.modules\.ApplicationLifecycleDispatcher)/,
      `${PACKAGE_IMPORT}\n\n$1`,
    );
  }

  if (!text.includes(PACKAGE_ADD)) {
    text = text.replace(
      /(PackageList\(this\)\.packages\.apply\s*\{)/,
      `$1\n          ${PACKAGE_ADD}`,
    );
  }

  if (text !== original) {
    fs.writeFileSync(filePath, text, "utf8");
  }
}

function withAndroidTodoWidget(config) {
  config = withAndroidManifest(config, (modConfig) => {
    const application = modConfig.modResults.manifest.application?.[0];
    if (!application) return modConfig;

    const receivers = application.receiver ?? (application.receiver = []);
    for (const widget of WIDGETS) {
      if (receivers.some((item) => item.$?.["android:name"] === widget.receiver)) {
        continue;
      }
      receivers.push({
        $: {
          "android:name": widget.receiver,
          "android:exported": "false",
          "android:label": widget.label,
        },
        "intent-filter": [
          {
            action: [
              { $: { "android:name": "android.appwidget.action.APPWIDGET_UPDATE" } },
            ],
          },
        ],
        "meta-data": [
          {
            $: {
              "android:name": "android.appwidget.provider",
              "android:resource": widget.info,
            },
          },
        ],
      });
    }

    const activities = application.activity ?? (application.activity = []);
    for (const activityName of CONFIG_ACTIVITIES) {
      if (activities.some((item) => item.$?.["android:name"] === activityName)) {
        continue;
      }
      activities.push({
        $: {
          "android:name": activityName,
          "android:exported": "true",
          "android:theme": "@android:style/Theme.DeviceDefault.Light.NoActionBar",
          "android:label": "@string/widget_config_title",
          "android:excludeFromRecents": "true",
        },
      });
    }
    return modConfig;
  });

  return withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const mainDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        "app",
        "src",
        "main",
      );
      copyRecursive(path.join(SOURCE_ROOT, "java"), path.join(mainDir, "java"));
      copyRecursive(path.join(SOURCE_ROOT, "res"), path.join(mainDir, "res"));
      patchMainApplication(
        path.join(
          mainDir,
          "java",
          "com",
          "dolatodo",
          "app",
          "MainApplication.kt",
        ),
      );
      return modConfig;
    },
  ]);
}

module.exports = withAndroidTodoWidget;
