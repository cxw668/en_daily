import { defineConfig } from 'vitepress'

export default defineConfig({
  title: 'English Daily / 英语每日练习',
  description: '职场英语学习指南 - 邮件、Teams、会议实用句型',
  lang: 'zh-CN',
  base: '/',

  head: [
    ['link', { rel: 'icon', type: 'image/jpeg', href: '/logo.jpeg' }],
    ['meta', { name: 'viewport', content: 'width=device-width, initial-scale=1.0' }],
  ],

  themeConfig: {
    logo: '/logo.jpeg',
    siteTitle: 'English Daily',

    nav: [
      { text: '首页', link: '/' },
      { text: '学习指南', link: '/EN-Learning-Skill' },
      { text: '核心方法', link: '/Skill' },
      { text: '常见错误', link: '/CommonMistakes' },
    ],

    sidebar: {
      '/': [
        {
          text: '📚 核心学习文档',
          items: [
            { text: '学习方法与进度表', link: '/Skill' },
            { text: '每日练习指南', link: '/EN-Learning-Skill' },
            { text: '常见错误避坑', link: '/CommonMistakes' },
            { text: '完整邮件模板', link: '/CompleteTemplates' },
          ],
        },
        {
          text: '📧 邮件/Teams 实用句型',
          items: [
            { text: 'SMTP 定时邮件设置', link: '/Email-SMTP-Setup' },
            { text: '问候与自我介绍', link: '/GreetingPhrases' },
            { text: '结束语与祝福', link: '/ClosingPhrases' },
            { text: '请假/缺勤/迟到/早退', link: '/AbsencePhrases' },
            { text: '回复晚了/延期交付', link: '/DelayPhrases' },
            { text: '跟进未回复/催进度', link: '/FollowUpPhrases' },
            { text: '抄送/拉人/知会', link: '/LoopInPhrases' },
            { text: '请求帮助/文件/审阅', link: '/RequestPhrases' },
            { text: '任务接收/汇报/卡住/完成', link: '/TaskPrepPhrases' },
          ],
        },
        {
          text: '🗣️ 会议与沟通技巧',
          items: [
            { text: '会议用语大全', link: '/MeetingPhrases' },
            { text: '礼貌表达不同意见', link: '/PoliteDisagreement' },
            { text: '给予/接受反馈', link: '/FeedbackPhrases' },
          ],
        },
      ],
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com' },
    ],

    footer: {
      message: '基于 VitePress 构建 | 专为职场英语学习设计',
      copyright: 'Copyright © 2026 English Daily',
    },

    search: {
      provider: 'local',
      options: {
        locales: {
          zh: {
            translations: {
              button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
              modal: { noResultsText: '无法找到相关结果', resetButtonTitle: '清除查询条件', footer: { selectText: '选择', navigateText: '切换' } },
            },
          },
        },
      },
    },

    outline: {
      level: [2, 3],
      label: '页面大纲',
    },

    lastUpdated: {
      text: '最后更新',
      formatOptions: { dateStyle: 'short', timeStyle: 'short' },
    },

    docFooter: {
      prev: '上一页',
      next: '下一页',
    },

    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '菜单',
    darkModeSwitchLabel: '切换深色模式',
    lightModeSwitchTitle: '切换浅色模式',
    langMenuLabel: '语言',
  },

  markdown: {
    theme: {
      light: 'github-light',
      dark: 'github-dark',
    },
    lineNumbers: true,
    container: {
      tipLabel: '提示',
      warningLabel: '警告',
      dangerLabel: '危险',
      infoLabel: '信息',
      detailsLabel: '详细信息',
    },
  },

  vite: {
    server: {
      port: 5173,
      open: true,
    },
  },
})