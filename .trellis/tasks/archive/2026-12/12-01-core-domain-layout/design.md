# Technical Design: Reorganize packages/core into Domain Subdirectories

## Target Layout

```text
packages/core/src/
├── index.ts
├── domain/
│   ├── dates.ts
│   ├── emoji.ts
│   ├── model.ts
│   ├── notifications.ts
│   ├── recurrence.ts
│   ├── search.ts
│   └── views.ts
├── store/
│   ├── adapter.ts
│   ├── store.ts
│   └── widgetSnapshot.ts
├── sync/
│   ├── cryptoSpec.ts
│   ├── graphImport.ts
│   ├── merge.ts
│   └── syncClient.ts
├── theme/
│   └── themes.ts
└── i18n/
    ├── en.ts
    ├── index.ts
    ├── locale.ts
    ├── types.ts
    └── zh-CN.ts
```

## Module Dependency Direction

- `domain/`：纯数据模型、日期、重复规则、分组排序视图、搜索、通知、emoji 拆分；只依赖 `domain/*` 与 `i18n/*`。
- `theme/`：主题预设元数据与解析；依赖 `domain/model` 与 `i18n/types`。
- `sync/`：合并算法、WebDAV 同步、E2EE 协议常量、Graph 导入；依赖 `domain/*`、`store/adapter`。
- `store/`：平台适配器接口、Zustand store 工厂、小组件快照；依赖 `domain/*`、`sync/*`、`theme/*`。
- `index.ts`：统一 barrel re-export，外部调用方（desktop / mobile / agent-bridge / tests）零改动。

## Compatibility & Rollback

- 仓库内经 `git grep "@dolatodo/core/"` 确认，零代码文件深层引用子路径，全部从 `@dolatodo/core` 导入。
- 全部文件移动使用 `git mv` 保留 Git 历史追踪；单提交可一键 `git revert`。
