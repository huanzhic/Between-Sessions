# 重做基线 · 2026-12-06

**后续真实连接更新**：保留三页的决定不变。登录、邀请兑换和关系读取现已接入当前工作树的本地 PostgreSQL；此前“纯浏览器邀请”和“后端未整合”的描述记录的是清理当时的快照。改名/归档等缺少后端契约的按钮现为禁用。当前状态以 [进度](PROGRESS.md) 和 [启动说明](../../README.md) 为准。

## 用户决定

整个前端从三个已修改的页面开始重做：咨询师 Clients、Task management 和 Client 手机连接页。其它页面可以删除，先保留备份。本决定替代此前“保留所有旧功能并整合新页面”的要求；旧功能不再是当前运行版本的验收范围。

## 保留

- `apps/web/src/TherapistClients.tsx`：名单、新建、改名、菜单、浏览器内发码/换码、复制链接回退、归档恢复、删除虚构记录。个人档案与分配按钮暂不可用。
- `apps/web/src/TaskLibrary.tsx`：只负责模板管理。保留 Presets、My tasks、分类搜索和模板增改删。AI generation 保留原有未接入提示。
- `apps/web/src/ClientHome.tsx`：保留手机连接码表单、错误、核对咨询师和确认成功。移除连接后的旧首页模块和旧任务/信件导航。
- 共用 `App.tsx`、`workspace-demo.ts`、`WorkspaceDialog.tsx`、字体和清理后的样式。导航只列保留页面。

## 移出运行代码

旧 Client / Therapist 外壳、个人任务页、清单分配/记录、反思、AI 总结与审阅、信件、概览、设置、独立 SOS 页面及相应前端测试和样式。连接页仍保留原来的 SOS 服务边界说明，无外部联络功能。独立 HTML/JS 原型也已备份移除，避免出现并列版本。旧路由显示清楚的未提供页面，不重定向到旧功能。

## 备份

备份目录位于仓库同级：`../Between-Sessions-backups/rebuild-2026-12-06-396fdf79/`。

- `Between-Sessions.zip`：当前工作树清理前 134 个源码文件，含未提交及未跟踪成果。
- `Between-Sessions-invitations.zip`：真实邀请工作树 120 个源码文件。
- `Between-Sessions-pr33-review.zip`：PR33 评审工作树 136 个源码文件。
- `history.bundle`、每个工作树的 `.patch` 与 `.status.txt`、`manifest.json` 及 `RESTORE.md`。

390 个归档文件均在清理前通过 ZIP 完整性和 SHA-256 校验。依赖、构建产物、本地浏览器配置及被忽略的环境凭据未打入源码备份，也没有被本次清理删除。恢复应先解压到独立空目录，按 `RESTORE.md` 执行，不覆盖后续的新成果。

两个同级工作树未改动。API、contracts 与数据库资料保留用于后续评估；保留代码不代表新版页面已接入对应能力。当前三个页面仍为虚构数据浏览器预览。

## 后续顺序

先确定保留页面的状态及边界，再从同一视觉和组件基础设计 Client 连接后的首页与咨询师个人档案。预约、任务分配和 Client 执行页、会谈前分享分别独立设计与验收；旧代码只能按需参考，不直接恢复旧页面。
