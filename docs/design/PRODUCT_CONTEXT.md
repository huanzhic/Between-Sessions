# Between Sessions 产品背景

项目帮助来访者在咨询间隔记录并准备下次会谈，当前仅使用虚构数据。

2026-12-06 用户指定前端整体重做，保留 Therapist Clients、Task management 和 Client 手机连接页，其它 UI 与流程不继承旧实现。登录、邀请和关系现在使用本地 PostgreSQL 与 Better Auth；模板仍存浏览器。真实预约、任务执行和分享仍未接入。

三个页面使用现有 React/TypeScript、暖白 Client 和冷白咨询师配色、共同弹窗及控件。后续页面从这套基础逐页设计，不另开并列原型版本。邀请工作树、后端模块与原设计的关系和恢复方法见[重做基线](REBUILD_BASELINE.md)。
