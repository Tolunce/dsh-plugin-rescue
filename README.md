# 插件救援 · Plugin rescue

给 DeepSeek Harness（DSH）用的一块“更新后体检与替代下载”插件。当 DSH 客户端升级后，某些旧插件可能因版本声明不再满足而被停用；插件救援会检查整个已安装插件库，找出：

- 哪些插件当前不兼容或加载异常；
- 哪些插件已有**同名包的兼容新版**；
- 没有兼容新版时，社区目录里有哪些**功能说明相近**的替代插件；
- 每个替代插件的最新可用版本是什么，是否真的能通过当前 DSH 的版本门槛。

找到后，可以直接在插件页里下载安装包和解压后的可安装目录。插件**只下载，不安装、不启用、不卸载、不改 profile**。

## 使用

1. 打开左下角设置 → **插件**。
2. 在顶部标签中打开 **插件救援**。
3. 第一次打开会自动开始检查；也可以随时点 **重新检查**。
4. 在“需处理”列表里：
   - 有“下载更新”的，是按 DSH 自己的版本检查结果选出的兼容新版；
   - 不兼容且没有同名修复版的，会展示已校验兼容性的“同功能替代”；
   - 已兼容的插件也可以点“查找同功能替代”，按需查看更多同类选择。
5. 点 **下载此版本 / 下载更新**。下载完成后，卡片上会出现“已下载”标记和可安装目录（顶部提示和底部下载记录也会列出）；到“插件”页的添加菜单选择该本地目录即可安装。

所有下载都在 `Downloads/DSH-Plugin-Rescue`（Windows 默认 `C:\Users\<你>\Downloads\DSH-Plugin-Rescue`）下，按 `<包名>/<版本>/` 分目录保存：

- `包名-版本.tgz`：原始 npm 发布包；
- `package/`：安全解压后的可安装目录；
- `downloads.json`：下载记录；
- `.cache/`：社区目录与上次检查结果，供离线/快速打开。

## 它如何判断

### 1. 已安装插件的兼容性

调用 `pluginManager.listBundles()` / `listPlugins()` 读取当前 profile 真实运行状态。`incompatible-version`、加载诊断与启用状态都直接来自当前运行的 DSH，而不是插件自己猜测。

### 2. 同名包更新

调用当前 DSH 自己的 `pluginManager.listVersions(name)`，只考虑比已安装版本更新的发布。优先选非预发布、非弃用、声明为 bundle 且没有不兼容标记的版本；如果最新标签不可用，就选其中最新的稳定兼容版。

### 3. 同功能替代

从公开社区目录（`awesome-dsh-plugin.com/plugins.json`，以及发布到 npm 的 `dsh-plugin-catalog` 目录包作独立回退）读取可下载的 npm 插件条目。对已装插件自身的目录说明也参与匹配，减少“原清单描述太短”造成的漏配。

匹配信号是双语的**功能概念**（如桌宠、壁纸联动、MCP 连接器管理、手机远程、CPU/GPU 监控、论文文献、图像理解等）加重合关键词，并按主功能加权；不是单纯的包名相似度。搜索结果会显示“匹配依据”和“匹配度”。

匹配分数只是候选排序，不代表功能等价承诺。下载前还会对候选包实际执行：

1. 读取 npm 注册表的完整 manifest；
2. 只保留声明了 `dsh.bundle` 的版本；
3. 按当前 DSH 版本判断：有 `engines.dsh` 就只看它；否则检查所有 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` peerDependencies（含 prerelease，支持 `workspace:*` 等声明；其它 workspace 范围视为不满足）；
4. 优先 `latest` 标签；不可用则取最新稳定兼容版；没有稳定版才取兼容的预发布版；弃用的版本不选。

所以界面上显示的是“经兼容性校验的候选”，不是仅凭目录里写的版本号。

### 4. 下载校验

每次下载都会重新向注册表确认包名、版本、bundle 声明与兼容性；拒绝同版本或降级；然后：

- 下载 npm 发布 tarball（默认最大 128 MiB，可配置；超时 120 秒）；
- 校验发布清单的 `dist.integrity`（优先 SHA-512，其次 SHA-384/SHA-256/SHA-1；旧包无 integrity 时用 shasum，两者都没有则拒绝保存）；
- 仅解压普通的 `package/...` 文件，拒绝路径穿越、绝对路径、链接条目与重复条目，默认解压上限 512 MiB；
- 核对解压出的 `package.json` 的包名与版本；
- 先写临时目录，完整成功后再原子改名到最终目录，失败会清理临时内容。

## Agent 工具

插件同时注册 Host 工具 `plugin_rescue`，参数：

- `action: "scan"`：检查全部已安装的 profile 插件；
- `action: "alternatives", packageName: "..."`：为某个已安装插件重新匹配并校验替代（可带 `limit` 1–5）；
- `action: "download", packageName: "...", version: "...", requestedFor?: "..."`：下载一个已经由上述步骤确认的精确版本；`requestedFor` 用于在下载记录里注明替代的是哪个已安装插件，省略时会从上次扫描的候选关系推断。

它和界面共用同一个 Host `RescueService`，不会出现两个入口规则不一致。

## 本地 API（供本插件页面使用）

路由前缀 `/plugin-rescue`，要求 DSH 的浏览器登录态（`auth: 'required'`）；POST 还会检查同源/Origin。不开放 CORS。

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/plugin-rescue/api/state` | 当前检查进度、报告、下载记录 |
| POST | `/plugin-rescue/api/scan` | `{force?: boolean}` 启动后台检查；立即返回，由 state 轮询进度 |
| POST | `/plugin-rescue/api/download` | `{packageName, version, requestedFor?}` 校验并下载 |
| POST | `/plugin-rescue/api/alternatives` | `{packageName, limit?}` 按需验证替代 |

## 配置（可选）

插件不提供自己的独立设置页面；`cordis.patch.yml` 中 `dsh-plugin-rescue` 行的 `config` 可覆盖：

```yaml
- id: dsh-plugin-rescue
  config:
    downloadDir: "D:\\DSH-Downloads"   # 默认 <用户主目录>/Downloads/DSH-Plugin-Rescue
    catalogUrl: "https://awesome-dsh-plugin.com/plugins.json"
    maxDownloadBytes: 134217728
    maxUnpackedBytes: 536870912
```

可用但不常用的项还有 `registries`（优先尝试的注册表数组）、`catalogUrl` 数组、`maxDownloadBytes`、`maxUnpackedBytes`。`DSH_PLUGIN_RESCUE_DIR` 环境变量也可指定下载根目录。

## 兼容性与边界

- 当前版本要求 `engines.dsh: "^0.3.0-rc.4"`，即本插件自身也只声明支持它编写时验证过的 DSH 版本线；如果之后 DSH 升级越过了这个范围，它也可能像其他插件一样被停用，需要先升级本插件。
- 不联网就无法检查新版或替代；已有缓存/上次报告仍会显示，但会明确提示过期或不可用，不会把缓存说成实时结果。
- 目录匹配只依据公开文本（中英文）、包名和可下载性，不理解插件内部实现；**替代候选不是功能等价的保证**，安装前请阅读说明与权限提示。
- 只检查 `availability === 'profile' && installed === true` 的用户安装插件；DSH 自带的 `installation` bundle 与官方插件不列入这个列表。
- 目前只自动下载 npm 注册表上可发布的 bundle；社区目录里只提供 Git/本地安装方式的条目会被排除在替代候选之外。
- 不处理从 `file:`/`link:` 或 Git 安装的插件的自动升级检查（界面会标为本地/Git）。它们仍会参与兼容性检查与替代匹配。
- 不自动解决旧插件与新替代插件同时存在时的 patch 冲突；下载后的安装动作交给你。

## 开发与测试

```sh
pnpm install --prod --ignore-scripts
node --test tests/*.test.mjs
```

`tests/core.test.mjs` 覆盖版本范围、候选版本选择与双语功能匹配；`tests/service.test.mjs` 使用本地 HTTP 注册表/test tarball 做完整扫描、下载、完整性失败与目录回退的集成测试。

主要文件：

- `index.js`：Host 入口、认证 HTTP 路由、`plugin_rescue` 工具；
- `lib/core.js`：DSH 版本门槛、版本选择、功能概念与排序；
- `lib/service.js`：DSH 版本检查、社区目录、校准替代、下载/缓存/历史；
- `lib/tar.js`：安全 tarball 解压；
- `client.js`：插件页的“插件救援”标签；
- `locale/*.json`、`icon.svg`：管理器展示信息与图标。

## 许可

MIT
