# CraterTV

<div align="center">
  <img src="public/logo.png" alt="CraterTV Logo" width="120">
</div>

CraterTV 是一个基于 Next.js 的影视聚合与播放管理工具。项目不内置任何播放源或直播源，部署后需要站长自行配置采集源、用户和站点信息。

CraterTV 使用独立的语义化版本号，当前版本为 `1.5.0`。查看[近期更新](#近期更新)或[完整更新日志](CHANGELOG)。

## 相对上游的调整

上游同步基线为 [LunaTV v100.1.3](https://github.com/MoonTechLab/LunaTV)。下表列出 CraterTV 的主要调整。

| 范围         | CraterTV 调整                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 部署         | 支持 Vercel 和普通 Node.js 部署；上游当前主要提供 Docker 部署。                                                                                                                                     |
| 权限         | 站长不受用户组和个人采集源限制；用户组作为普通用户的采集源上限，个人采集源与用户组取交集；不存在或已封禁用户不能继续取得采集源。管理员不能操作站长和其他管理员。                                    |
| 安全搜索     | 用户组可启用影视库安全搜索。带有效豆瓣 ID 的条目可直接显示，其余条目按标题交给豆瓣和 TMDB 验证。                                                                                                    |
| 配置保护     | 数据库或 Redis 读取失败时返回错误，不把读取异常当成空配置，不写回默认配置。                                                                                                                         |
| 搜索与源检测 | 流式搜索优先请求电影天堂，最多同时查询 16 个采集源，有空位就继续请求。每页请求超时为 8 秒，搜索响应不缓存。视频可播且搜索结束后，再检测其他线路。                                                   |
| 播放衔接     | 从搜索结果进入播放页时，复用已校验的结果和进行中的搜索。后续结果补入换源列表，不打断播放。                                                                                                          |
| 首页与动漫   | 首页各推荐区独立加载，单个接口失败不影响其他区域。动漫页保留番剧和剧场版，默认进入番剧。                                                                                                            |
| 播放器       | ArtPlayer 从 5.2.5 升至 5.4.0，HLS.js 从 1.6.10 升至 1.7.1；普通点播关闭低延迟模式，并启用 SourceBuffer 写入超时检测。                                                                              |
| 广告处理     | 移除会删除 `#EXT-X-DISCONTINUITY` 的实验性去广告逻辑，保留原始 HLS 时间线。目前不自动过滤广告。                                                                                                     |
| 播放诊断     | 连续 8 秒播放时间不增长、HLS 致命错误或播放器错误发生时，将最近的分片、缓冲区和媒体状态上报到 [Vercel Runtime Logs](https://vercel.com/docs/logs/runtime)。播放地址会移除查询参数、锚点和账号信息。 |
| 测试         | 增加权限、配置缓存、安全搜索、源检测、首页容错、播放衔接、广告过滤回归和播放诊断测试。                                                                                                              |

## 近期更新

### 1.5.0 · 2026-12-20

- **支持边搜边播**，首批结果通过校验后就能点开，其他片源会陆续出现在换源列表里。想等全部结果一起显示，可在「用户菜单 → 设置」中关闭「流式搜索输出」。
- **自动选源优先电影天堂**。已找到匹配的备用源时，如果电影天堂还没返回，最多再等 1.2 秒就用已有线路。没有匹配结果时会继续搜索。手动选定的线路不会被后到的片源替换。
- **手机搜索更准确**。用中文输入法选词时不会提前提交搜索。搜索建议优先显示完整匹配的片名，保留数字和季数。
- **滑动海报时防误触**。上下滚动或长按后松手不会触发播放，轻点仍可播放。
- **播放页显示找源进度**。选好线路后，视频加载约 6 秒仍未就绪会提示手动换源。HLS.js 不可用时，播放器会尝试使用浏览器的原生 HLS 支持。

### 2026-08-30

- **安全搜索优先使用豆瓣 ID**：来源返回正整数豆瓣 ID 时直接放行，ID 缺失或无效时继续执行原有标题精确验证，避免来源季名与影视库规范名称不同导致误过滤。
- **搜索结果不再缓存**：成功、空结果、403 和超时响应都不会复用，下次搜索重新请求对应采集源；单个源继续保留 8 秒超时。
- **电影天堂来源优先**：搜索时优先请求电影天堂；播放候选中存在电影天堂资源时优先使用该来源。
- **修正新增用户即时登录**：配置缓存缺少刚新增用户时回源刷新，避免跨实例误判用户不存在并退出登录。
- **首页播放优先使用豆瓣 ID**：首页把豆瓣 ID 传到播放页；来源返回相同有效 ID 时直接视为同一影片，ID 缺失或不一致时保留原有标题、年份和类型规则。

### 2026-08-22

- **恢复安全标题精确匹配**：只忽略空格、大小写和常见标点，不再单独放行版本后缀或续集。
- **修正部署环境验证**：豆瓣验证优先使用可部署的 CDN，失败时回退豆瓣直连。

### 2026-08-21

- **升级播放器依赖**：ArtPlayer 升至 5.4.0，HLS.js 升至 1.7.1；普通点播关闭 `lowLatencyMode`，设置 `appendTimeout: 10000`。
- **增加远端播放诊断**：记录 HLS 错误、分片加载、缓冲区和媒体状态；连续 8 秒没有播放进度时向服务端上报 `playback_stall_detected`。
- **保护播放地址**：浏览器和服务端分别清理日志中的播放地址，移除查询参数、锚点和账号信息。
- **保持原始 HLS 清单**：不删除广告分片和 `#EXT-X-DISCONTINUITY`，本次更新不包含自动去广告。

### 2026-08-16

- **配置读取保护**：数据库或 Redis 短暂读取失败时直接返回错误，不再把读取异常当成“尚未初始化”并写回默认配置，避免用户、用户组和站点配置被意外覆盖。
- **同步上游 v100.1.3**：番剧日历改由服务端代理请求，规避 `bgm.tv` 的 CORS 限制；同时避免番剧接口失败连带导致首页热门电影、剧集和综艺全部空白。
- **提升 HLS 播放稳定性**：移除会删除 `#EXT-X-DISCONTINUITY` 标签的“去广告”开关和过滤逻辑，保留 HLS 原始时间线与媒体切换边界，降低播放中途卡住的风险。
- **修正安全搜索权限**：安全搜索继续只由用户组控制；站长、未分配用户组或已解除全部用户组的账号不受限制，并在判断策略时刷新配置，避免旧进程缓存继续套用已解除的分组策略。
- **增强搜索与源检测容错**：采集源按批次并发请求，单个源超时或失败不再影响其他源结果；源有效性检测同样分批执行，减少源数量较多时因并发压力产生的误判。
- **减少点击播放时的重复搜索**：从搜索结果进入播放页时，短期复用已经取得并完成校验的源结果；完整搜索直接开始播放，流式搜索尚未完成时在后台补充换源列表且不覆盖当前播放状态。刷新页面、直接打开链接或缓存失效时仍使用原有完整搜索流程。

<div align="center">

![Next.js](https://img.shields.io/badge/Next.js-14-000?logo=nextdotjs)
![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3-38bdf8?logo=tailwindcss)
![TypeScript](https://img.shields.io/badge/TypeScript-4.x-3178c6?logo=typescript)
![License](https://img.shields.io/badge/License-CC_BY--NC--SA_4.0-green)

</div>

## 功能

- 多采集源聚合搜索，搜索结果按当前用户可用源过滤。
- 在线播放、详情页、收藏、播放记录和搜索历史。
- 后台管理站点配置、采集源、直播源、自定义分类、用户和用户组。
- 三层权限：站长、管理员、用户。
- 用户组作为采集源权限上限，用户个人采集源只能在用户组允许范围内选择。
- 用户组可启用影视库安全搜索。有效豆瓣 ID 只适用于当前条目，其他结果按标题验证。
- 豆瓣电影、电视剧、综艺、动漫推荐；动漫仅保留番剧和剧场版。
- 播放异常自动上报到服务端日志，记录脱敏后的分片、缓冲区和媒体状态。
- PWA 支持，移动端和桌面端自适应。

## 权限模型

### 站长

站长由环境变量 `USERNAME` 和 `PASSWORD` 指定，拥有最高权限：

- 可管理站点配置、配置文件、订阅、数据导入导出、重置、用户、管理员、采集源、直播源和分类。
- 不受用户组和个人采集源权限限制。
- 站长账号不会保存用户组或个人采集源限制。

### 管理员

管理员由站长在后台授予：

- 可进入后台管理。
- 可管理普通用户、普通用户的采集源权限和用户组。
- 可管理站点配置、采集源、分类和直播源。
- 不能提升或取消管理员，不能操作其他管理员，不能修改站长。

### 用户

普通用户仅用于观看和个人数据同步：

- 不能访问后台管理接口。
- 搜索、详情、资源列表只在自己的可用采集源内生效。
- 如果用户属于用户组，用户组的采集源是上限。
- 如果同时配置了用户组和个人采集源，最终可用源为二者交集。
- 被封禁用户不能继续通过旧登录态获得采集源权限。

## 部署

推荐使用 Vercel 部署，也可以使用普通 Node.js 环境运行。

### Vercel

1. Fork 本仓库，或将本仓库推送到自己的 GitHub 账号。
2. 登录 [Vercel](https://vercel.com/)，选择 **Add New → Project** 并导入仓库。
3. Framework Preset 保持 **Next.js**，其余构建设置使用默认值。
4. 至少配置 `USERNAME`、`PASSWORD` 和存储服务相关环境变量；需要 TMDB 兜底时再配置 `TMDB_API_READ_TOKEN`。
5. 点击 **Deploy**。部署完成后，用 `USERNAME` 和 `PASSWORD` 登录站长后台。
6. 在后台导入或填写采集源，并按需建立用户组、启用影视库安全搜索。

推荐在 Vercel 上使用 Upstash Redis 存储，以保留后台配置、用户、收藏和播放记录。

推荐的 Vercel 环境变量组合：

```env
USERNAME=你的站长用户名
PASSWORD=高强度随机密码
NEXT_PUBLIC_STORAGE_TYPE=upstash
UPSTASH_URL=你的 Upstash REST URL
UPSTASH_TOKEN=你的 Upstash REST Token
TMDB_API_READ_TOKEN=你的 TMDB API Read Access Token
NEXT_PUBLIC_SITE_NAME=CraterTV
```

所有变量建议同时应用到 Production、Preview 和 Development。修改服务端环境变量后需要重新部署才会生效。不要为密码、Redis Token 或 TMDB Token 添加 `NEXT_PUBLIC_` 前缀。

### Vercel 播放日志

播放页只在以下情况调用 `/api/playback-diagnostics`：

- 连续 8 秒播放时间没有增长。
- HLS.js 发生致命错误。
- ArtPlayer 发生播放器错误。

进入 Vercel 项目的 **Logs**，搜索 `playback-diagnostic`，或按路由 `/api/playback-diagnostics` 筛选。日志包含来源、集数、浏览器、播放位置、缓冲范围和最近的 HLS 分片事件，不包含播放地址的查询参数。

Vercel Hobby 计划的 Runtime Logs 当前保留 1 小时，发生问题后需要在保留期内查看。日志上报请求也依赖当前网络；完全断网时无法送达。

### Node.js

本地或自有服务器需要 Node.js 与 pnpm：

```bash
corepack enable
corepack pnpm install --frozen-lockfile
corepack pnpm run build
corepack pnpm start
```

开发模式：

```bash
corepack pnpm run dev
```

## 版本发布

每次正式发布都要递增 CraterTV 版本号。修复问题升补丁号，新增兼容功能升次版本号，不兼容的改动升主版本号。上游同步基线单独维护。

1. 在 [CHANGELOG](CHANGELOG) 顶部按 `## [X.Y.Z] - YYYY-MM-DD` 添加发布记录，在本页「近期更新」顶部用相同的版本号和日期写明用户可见的变化。
2. 运行 `pnpm version:sync`，将最新记录同步到本页的当前版本、`package.json`、`VERSION.txt`、`src/lib/version.ts` 和站内更新日志 `src/lib/changelog.ts`。
3. 运行 `pnpm version:check`，确认版本号、日期和更新日志一致。核对变更并完成测试和构建后，将上述文件一起提交。

## 环境变量

| 变量                                  | 必填           | 说明                                                                  |
| ------------------------------------- | -------------- | --------------------------------------------------------------------- |
| `USERNAME`                            | 是             | 站长用户名                                                            |
| `PASSWORD`                            | 是             | 站长密码，也是登录签名密钥                                            |
| `NEXT_PUBLIC_STORAGE_TYPE`            | 建议           | 存储方式：`localstorage`、`upstash`、`redis`、`kvrocks`               |
| `UPSTASH_URL`                         | Upstash 时必填 | Upstash Redis REST URL，也兼容 Vercel KV 注入的 `KV_REST_API_URL`     |
| `UPSTASH_TOKEN`                       | Upstash 时必填 | Upstash Redis REST Token，也兼容 Vercel KV 注入的 `KV_REST_API_TOKEN` |
| `REDIS_URL`                           | Redis 时必填   | Redis 连接地址                                                        |
| `KVROCKS_URL`                         | Kvrocks 时必填 | Kvrocks 连接地址                                                      |
| `NEXT_PUBLIC_SITE_NAME`               | 否             | 站点名称，默认 `CraterTV`                                             |
| `ANNOUNCEMENT`                        | 否             | 站点公告                                                              |
| `SITE_BASE`                           | 否             | 站点外部访问地址，用于部分播放地址重写                                |
| `NEXT_PUBLIC_SEARCH_MAX_PAGE`         | 否             | 搜索接口最大拉取页数，默认 `5`                                        |
| `TMDB_API_READ_TOKEN`                 | 安全搜索建议   | TMDB API 读访问令牌，豆瓣未精确命中返回标题时用于过滤成人内容         |
| `NEXT_PUBLIC_DOUBAN_PROXY_TYPE`       | 否             | 豆瓣数据代理类型，默认 `cmliussss-cdn-tencent`                        |
| `NEXT_PUBLIC_DOUBAN_PROXY`            | 否             | 自定义豆瓣数据代理 URL                                                |
| `NEXT_PUBLIC_DOUBAN_IMAGE_PROXY_TYPE` | 否             | 豆瓣图片代理类型，默认 `cmliussss-cdn-tencent`                        |
| `NEXT_PUBLIC_DOUBAN_IMAGE_PROXY`      | 否             | 自定义豆瓣图片代理 URL                                                |
| `NEXT_PUBLIC_FLUID_SEARCH`            | 否             | 是否启用流式搜索，默认启用；设为 `false` 可关闭                       |

`localstorage` 适合临时体验，不适合正式使用。该模式下用户数据和部分配置只保存在浏览器本地，无法多端同步，后台配置也不能可靠持久化。

TMDB 令牌应写入部署平台的服务端环境变量或本地 `.env.local`，不要使用
`NEXT_PUBLIC_` 前缀，也不要提交到版本库。为用户组启用影视库安全搜索后，系统将
用户原始关键词分别发送给该组允许的播放源。播放源结果带正整数豆瓣 ID 时直接放行；
ID 缺失或无效时，再按返回标题查询豆瓣，未精确匹配则由 TMDB 排除成人内容。两个
影视库都不能确认合规的结果不显示。

## 安全搜索策略

安全搜索按用户组启用，不影响站长账号：

```text
用户原始关键词 → 查询允许的播放源 → 对标题有效的结果逐条判断
  ├─ 带正整数豆瓣 ID → 显示该条
  └─ ID 缺失或无效 → 用返回标题查询豆瓣
       ├─ 精确匹配 → 显示
       └─ 未精确匹配 → 查询 TMDB
            ├─ 精确匹配且非成人 → 显示
            └─ 成人或无法确认 → 隐藏
```

- 原始关键词不会先经过影视库纠正，也不会生成多个名称重复搜索播放源。
- 影视库验证使用播放源返回的标题，而不是用户原始关键词。
- 正整数豆瓣 ID 只对当前条目生效。其他播放源即使返回同名、同年的条目，也不能借用这个 ID。
- 对需要按标题验证的条目，同一次搜索中相同的规范化标题和年份只查一次影视库。
- 豆瓣或 TMDB 返回的候选标题必须与播放源标题规范化后完全一致。
- 标题规范化会忽略大小写、空格和常见中英文标点。
- 豆瓣和 TMDB 都无法确认合规时隐藏该条结果，不影响其他结果继续返回。

## 采集源配置

项目默认不提供任何影视采集源。站长需要在后台配置文件中导入采集源，或在后台手动添加。

配置示例：

```json
{
  "cache_time": 7200,
  "api_site": {
    "demo": {
      "api": "https://example.com/api.php/provide/vod",
      "name": "示例资源",
      "detail": "https://example.com"
    }
  },
  "custom_category": [
    {
      "name": "华语",
      "type": "movie",
      "query": "华语"
    }
  ],
  "live": {
    "demo-live": {
      "name": "示例直播",
      "url": "https://example.com/live.m3u"
    }
  }
}
```

说明：

- `cache_time`：接口缓存时间，单位秒。
- `api_site`：影视采集源，要求兼容常见 CMS V10 JSON API。
- `api_site.*.api`：采集源 API 地址。
- `api_site.*.name`：前端展示名称。
- `api_site.*.detail`：可选，部分源需要网页详情地址辅助解析。
- `custom_category`：自定义豆瓣分类。
- `live`：直播源配置。

配置订阅支持将完整配置文件进行 base58 编码后，通过 HTTP URL 提供给后台拉取。

## 使用建议

1. 部署后先设置强密码。
2. 不要公开分享自己的实例地址。
3. 不要将第三方采集源配置提交到公开仓库。
4. 使用用户组作为权限上限，再给用户分配个人采集源。
5. 修改用户组采集源后，用户个人采集源会被裁剪到用户组允许范围内。

## 安全与声明

- 本项目仅作为学习和个人使用工具。
- 本项目不提供、不存储、不分发任何影视资源。
- 所有采集源、直播源和播放内容均由部署者自行配置并承担责任。
- 请遵守所在地法律法规，不要将实例用于公开服务、商业用途或侵权用途。
- 请不要在公开社交平台传播项目实例、采集源或订阅链接。

## Android TV

项目保留 OrionTV 兼容接口，可作为 Android TV 客户端的后端使用。可用资源同样受当前登录用户的采集源权限限制。

## 致谢

感谢前序项目和开源作者的工作，本项目是在这些基础上继续调整和维护：

- [MoonTV](https://github.com/MoonTechLab/LunaTV) 与原项目贡献者。
- [LibreTV](https://github.com/LibreSpark/LibreTV) 的启发。
- [ts-nextjs-tailwind-starter](https://github.com/theodorusclarence/ts-nextjs-tailwind-starter) 提供的初始工程思路。
- [ArtPlayer](https://github.com/zhw2590582/ArtPlayer) 提供网页播放器能力。
- [HLS.js](https://github.com/video-dev/hls.js/) 提供 HLS 播放支持。
- [Zwei](https://github.com/bestzwei) 提供豆瓣 cors proxy。
- [CMLiussss](https://github.com/cmliu) 提供豆瓣 CDN 服务。
- 感谢所有为相关生态提供工具、文档和问题反馈的开发者。

## 许可与上游归属

CraterTV 修改自 [MoonTechLab/LunaTV](https://github.com/MoonTechLab/LunaTV)，当前上游基线为 LunaTV `v100.1.3`。CraterTV 与其维护者不代表 MoonTechLab 或 LunaTV，也未获得其背书。

本项目依照 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 许可：使用或分享时须保留原作者和项目归属、提供许可链接并注明修改；不得将授权材料用于商业目的；分享改编材料时须采用相同许可。完整法律文本见 [LICENSE](LICENSE)，来源和修改说明见 [NOTICE](NOTICE)。

第三方依赖、字体、图标及其他材料继续适用各自的许可条款。
