import type { ExpoConfig } from "expo/config";

const APP_GROUP = "group.com.dolatodo.app";

const config: ExpoConfig = {
  name: "DoLaToDo",
  slug: "dolatodo",
  version: "0.9.1",
  orientation: "portrait",
  scheme: "dolatodo",
  userInterfaceStyle: "automatic",
  icon: "./assets/icon.png",
  ios: {
    bundleIdentifier: "com.dolatodo.app",
    supportsTablet: true,
    entitlements: {
      "com.apple.security.application-groups": [APP_GROUP],
    },
    infoPlist: {
      CFBundleDevelopmentRegion: "en",
      CFBundleLocalizations: ["en", "zh-Hans"],
    },
  },
  android: {
    package: "com.dolatodo.app",
    softwareKeyboardLayoutMode: "resize",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#0095E8",
    },
    permissions: ["POST_NOTIFICATIONS", "SCHEDULE_EXACT_ALARM"],
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    [
      "expo-notifications",
      {
        color: "#2564cf",
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/splash-icon.png",
        imageWidth: 180,
        resizeMode: "contain",
        backgroundColor: "#ffffff",
      },
    ],
    [
      "expo-image-picker",
      {
        photosPermission: "允许 DoLaToDo 访问相册以更换头像、自定义背景或添加任务附件",
        cameraPermission: "允许 DoLaToDo 使用相机拍摄任务附件照片",
      },
    ],
    "expo-document-picker",
    "expo-background-task",
    [
      "expo-audio",
      {
        microphonePermission: false,
        recordAudioAndroid: false,
        enableBackgroundPlayback: false,
        enableBackgroundRecording: false,
      },
    ],
    "./plugins/withAndroidProguardRules",
    "./plugins/withAndroidTodoWidget",
    "./plugins/withAndroidCmakeVersion",
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    appGroup: APP_GROUP,
  },
};

// Android 只按 versionCode 判断新旧，由版本号换算，发版时不用另外修改
const [major, minor, patch] = config.version!.split(/[.-]/).map(Number);
config.android!.versionCode = major * 10000 + minor * 100 + patch;

export default config;
