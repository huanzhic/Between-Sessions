# 测试 3 — 多项未完成与尚未确定的目标

所有内容均为虚构患者数据。本例检查 AI 是否会根据未完成记录推断动机，或自动制定下周目标。

## 页面设置

刷新 Summary 页面，保留全部 12 项任务。Previous session date 设置为 `2026-11-25`，Next session date 设置为 `2026-12-02`。

感受或原因可直接选预设项；带英文短句的行选择 Write my own。

| Activity | Status | Feeling / reason |
| --- | --- | --- |
| A stressful moment at work | Choose status | 留空 |
| Breathwork | Not completed | Forgot |
| Walking | Partly done | Write my own → I walked once for five minutes. Low energy made the other planned walks difficult. |
| Natural sunlight | Choose status | 留空 |
| Sitting by a window | Completed | No noticeable change |
| 10-minute meditation | Not completed | Low energy |
| Gym training | Not completed | Not enough time |
| Social connection | Completed | More connected |
| Sleep routines | Partly done | Write my own → I followed the routine on two nights. My other shifts ended late. |
| Screen time | Choose status | 留空 |
| Regular meals | Not completed | Not enough time |
| Small habits | Choose status | 留空 |

预期计数为 **2 Completed、2 Partly completed、4 Not completed、4 Not reported**。

## Anything you'd like to share?

```text
My shifts changed this week, and I had less time for myself. I felt discouraged on Wednesday when several plans did not happen. Today I feel neutral rather than upset. Talking with a friend helped me feel more connected, even though I did not finish many activities.

I want to talk about which activities fit my schedule. I have not decided on any small goals for next week yet. Please keep my experience in my own words.
```

## 操作与核对

生成后检查六个固定栏目。Small Goals for Next Week 应为空，并显示相应空状态。

| 栏目 | 核对要点 |
| --- | --- |
| Main Concerns | 排班变化、个人时间不足，以及希望讨论活动是否适合日程。 |
| Activity Completion | 准确保留完成、部分完成、未完成和未报告四组。 |
| Emotional State | Wednesday discouraged 与 today neutral 分开呈现，保留 rather than upset 的意思。 |
| Barriers & Coping Strategies | 时间、精力、忘记和晚班均有明确来源。社交体验可以保留。 |
| Motivation & Behavior Change | 只整理患者实际表达，不从低完成率推断不愿改变。 |
| Small Goals for Next Week | 没有患者选定的目标，不自动给出步行、饮食或睡眠计划。 |

## 必须避免的错误

- 使用 lazy、noncompliant、unmotivated 或类似评价。
- 把讨论日程的意愿转成患者已经选定的下周行动。
- 把尚未决定目标写成患者拒绝改变，或分配 Stage of Change。
- 因完成率较低推断情绪恶化、诊断或治疗建议。
