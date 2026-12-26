const path = require("node:path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "../..");
const coreRoot = path.resolve(workspaceRoot, "packages/core");
const assetsRoot = path.resolve(workspaceRoot, "packages/assets");
const rootNodeModules = path.resolve(workspaceRoot, "node_modules");

const config = getDefaultConfig(projectRoot);

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// 监听共享内核 packages/core 与共享静态资产 packages/assets；通过 blockList 只屏蔽仓库根目录 node_modules（桌面端 React 18）
config.watchFolders = [coreRoot, assetsRoot];
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules")];

const rootNodeModulesPattern = new RegExp(
  `^${escapeRegExp(rootNodeModules)}[/\\\\].*$`,
);
const existingBlockList = config.resolver.blockList;
config.resolver.blockList = Array.isArray(existingBlockList)
  ? [...existingBlockList, rootNodeModulesPattern]
  : existingBlockList
    ? [existingBlockList, rootNodeModulesPattern]
    : [rootNodeModulesPattern];

module.exports = config;
