const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

const MARKER = "# dolatodo: cmake-version-long-paths";
const STAGING_MARKER = "// dolatodo: cmake-short-staging";
const CMAKE_VERSION = "3.31.6";
const OBJECT_PATH_MAX = "220";

const STAGING_SNIPPET = `
${STAGING_MARKER}
// Keep .cxx build dirs short so CMake's hashed object paths stay under MAX_PATH.
def mhtCxxRoot = System.getProperty("os.name").toLowerCase().contains("windows")
  ? new File("C:/mht-cxx")
  : new File(System.getProperty("java.io.tmpdir"), "dolatodo-cxx")
subprojects { subproject ->
  ["com.android.library", "com.android.application"].each { pluginId ->
    subproject.plugins.withId(pluginId) {
      try {
        subproject.android.externalNativeBuild.cmake.buildStagingDirectory =
          new File(mhtCxxRoot, Integer.toHexString(subproject.name.hashCode()))
      } catch (ignored) {
      }
    }
  }
}
`;

function withAndroidCmakeVersion(config) {
  config = withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const gradlePropertiesPath = path.join(
        modConfig.modRequest.platformProjectRoot,
        "gradle.properties",
      );
      const current = fs.existsSync(gradlePropertiesPath)
        ? fs.readFileSync(gradlePropertiesPath, "utf8")
        : "";
      if (!current.includes(MARKER)) {
        const lines = current.split(/\r?\n/).filter(
          (line) =>
            !line.trim().startsWith("android.cmakeVersion=") &&
            !line.trim().startsWith("expo.android.cmakeObjectPathMax="),
        );
        lines.push(
          MARKER,
          "# Newer CMake than AGP's 3.22.1 default; 220 makes CMake hash long object paths",
          "# into the short staging directory, keeping Windows paths under MAX_PATH (260).",
          `android.cmakeVersion=${CMAKE_VERSION}`,
          `expo.android.cmakeObjectPathMax=${OBJECT_PATH_MAX}`,
        );
        fs.writeFileSync(gradlePropertiesPath, `${lines.join("\n")}\n`, "utf8");
      }
      return modConfig;
    },
  ]);

  return withDangerousMod(config, [
    "android",
    async (modConfig) => {
      const buildGradlePath = path.join(
        modConfig.modRequest.platformProjectRoot,
        "build.gradle",
      );
      const current = fs.existsSync(buildGradlePath)
        ? fs.readFileSync(buildGradlePath, "utf8")
        : "";
      if (!current.includes(STAGING_MARKER)) {
        fs.writeFileSync(
          buildGradlePath,
          `${current.trimEnd()}\n${STAGING_SNIPPET}`,
          "utf8",
        );
      }
      return modConfig;
    },
  ]);
}

module.exports = withAndroidCmakeVersion;
