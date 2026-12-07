# UI 资源清单

来源：2026-12-03 提供的 UI 资源清单。下表按项目用途归类。当前页面使用 React、CSS 和原生控件。

| 用途 | 候选 | 适用方式 |
| --- | --- | --- |
| 可复用组件 | HeroUI、shadcn/ui | 若原生控件难以满足已确认的复杂组件需求，再挑一套评估；首个页面先复用现有表单和 CSS。 |
| 可复用组件 | 21st.dev、Uiverse | 按单件查看代码和交互思路。仅在有具体缺口时评估，无需接入生成服务。 |
| 布局参考 | BoardUI、Watermelon UI | 参考工作台的侧栏、列表与详情信息密度；用本项目的真实任务组织页面。 |
| 流程参考 | 所给目录没有直接覆盖该场景的候选 | 现有任务、私密保存和审阅流程作为起点，补充下方官方表单与导航参考。 |
| 图标 | Lucide | 功能图标首选候选，例如任务、信件和返回。页面有需要时检查具体版本和版权声明。 |
| 图标 | Phosphor、Heroicons、Tabler Icons、Remix Icon、Radix Icons、Bootstrap Icons、Iconoir、Solar Icons、MingCute、Hugeicons、Material Symbols、Fluent UI Icons、Carbon Icons、Ant Design Icons、Atlassian Icons、Font Awesome | 功能图标备选。仅在首选无法满足明确设计需求时重新选型。 |
| 图标 | Iconify、shadcn Icons、React Icons、iconfont、Icons8、The Noun Project、Simple Icons | 浏览和查找来源；核对单个资产的原始许可证，品牌标志另核对商标条件。 |
| 暂不需要 | HeroUI Pro、beUI Pro、Libraries.dev | 现有页面缺口无需付费模板或动画效果。 |
| 暂不需要 | ShipSwift、Apple SF Symbols | 等原生平台和技术路线确认后再评估；本轮按手机 Web 做基线。 |
| 暂不需要 | Shopify Polaris | 商家工作台与本项目任务不同，归档版条款也需另查。 |

## 补充官方参考

- **来访者创建及邀请**：参考 Stripe 先提供名称和创建入口，再紧邻显示生成值和复制操作；参考 GitHub 将邀请与对方接受后建立关联作为不同状态。采用 Between Sessions 自己的页面布局和用语。 [Stripe API keys](https://docs.stripe.com/keys#create-a-secret-api-key) · [GitHub 组织邀请](https://docs.github.com/en/organizations/managing-membership-in-your-organization/inviting-users-to-join-your-organization)
- **长表单与错误反馈**：反思的逐题进度、选填与跳过，以及保存错误就近说明和宣布状态。 [W3C WAI 多页表单](https://www.w3.org/WAI/tutorials/forms/multi-page/) · [W3C WAI 表单通知](https://www.w3.org/WAI/tutorials/forms/notifications/)
- **移动导航**：一级入口采用稳定、带文字标签的导航，保存和发送作为当前页动作。用于评估手机 Web 导航层级。 [Apple HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)
- **手机 Web 安全区域与交互验收**：底部导航、输入和焦点处理；对比度、目标大小和状态检查。 [W3C CSS 环境变量](https://www.w3.org/TR/css-env-1/) · [W3C WCAG 2.2](https://www.w3.org/TR/WCAG22/)

## 实际引入时核验

资源目录中的商用标签仅供初筛。本轮未审核单件许可证。确定要用的组件、图标或资产后，在上游官方仓库或发布页核对具体文件、版本、依赖与授权条款。记录来源、版本和所需署名，保留相应版权及许可证通知。参考结构时用虚构示例；真实来访者资料、内容和截图不传到外部 UI 服务。
