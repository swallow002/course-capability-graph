# 能力图谱工作台

面向教研团队的五级能力图谱维护与浏览工具。默认内置《高速铁路桥隧养护维修》种子图谱。

## 本地运行

```powershell
npm install
npm run dev
```

未配置云端时，数据保存于当前浏览器。本地首次打开会载入桥隧图谱；可在页面中导入、编辑和导出 Excel。

## Supabase

复制 `.env.example` 为 `.env` 并填入项目地址与浏览器匿名密钥。执行 `supabase/schema.sql` 创建数据表和基础行级权限策略。当前前端已预留 Supabase 客户端连接；创建 Supabase 项目后，下一步接入 `graphs / nodes / edges` 读写、邮件邀请和 GitHub 登录即可切换为云端协作。

## GitHub Pages

将本目录作为 GitHub 仓库根目录，启用 Pages 的 GitHub Actions 发布源；构建命令为 `npm run build`，发布目录为 `dist`。若仓库名不是 `capability-map-studio`，请同步调整 `vite.config.ts` 中的 `base`。
