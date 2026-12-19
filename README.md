# 狗头军师（GouTouJunShi）

一个只作用于「学习通」（`com.chaoxing.mobile`）的 Xposed 模块，内部代号 **Lumen**。提供题库/AI 自动答题、检测器对抗、开屏广告拦截和设置界面。适用于已解锁 Xposed/LSPosed 环境、并仅用于个人学习辅助的场景。

- 包名：`com.goutou.junshi`
- 版本：1.5.0（versionCode 12）
- 作用域：仅 `com.chaoxing.mobile`
- 要求：Android 8.0+（minSdk 26），Xposed API 82+（LSPosed 等）


> 1.5.0 变更：**音量加键 = 重新向 AI 请求**。在答题页按音量＋ 会忽略结果缓存、跳过题库（AXE/本地/自定义），直接让 AI 模型重新回答当前页题目并用新答案覆盖填写；音量− 仍是原来的答题键。若把 `volume_key` 设为 `up`/`both`，音量＋ 仍按答题键处理。相关日志：`volume key: re-ask AI current page`、`answer: re-ask — bypassing cache and banks, asking AI again`、`ai: re-ask hit <qid>`。
>
> 1.4.0 变更：选择题改为**模拟真实用户触屏点击**——答题前页面先给出每个待选选项的可点击区域（`__lumen.tapPlan()`），原生侧在 WebView 上注入 `SOURCE_TOUCHSCREEN` 的 `MotionEvent`（DOWN → 55-95ms 后 UP，落点为选项框中心加小范围随机抖动），经 WebView 自己的触摸分发链路产生受信任的 pointer/touch/click 事件；之后仍由 `fill()` 回读校验，触摸没点中的选项再由脚本模拟点击兜底。开关为 `answer.touch_tap`（默认开，设置页「触屏点击选项（更接近真人）」）。
>
> 1.3.0 变更：修复页面结构诊断——原 `Js.DUMP` 拼接字符串多了一个 `}`，脚本解析失败导致自动导出/双击音量键导出永远返回 `null`；现在结构报告改由 `probe.js` 的 `__lumen.diag()` 生成（复用扫描同一套识别逻辑），`Js.DUMP` 只保留一行调用，并加入回归测试验证该表达式可解析。同时修复：`answerField()` 不再误匹配同名的选项 radio；iframe 内的 `<label for>` 改用所属文档查找；单选改选时不再对旧 radio 做无效点击；重装/清数据后设置页采纳学习通配置会同步写回本地；`__lumen` 版本升至 v4 并允许同页重新注入。
>
> 1.2.2 变更：修复「手机端考试」页面（`exm-mayuan-ans.chaoxing.com` 的 `reVersionTestStartNew`，prettyCheckboxes 风格）不显示选中的问题——该页原生单选被隐藏、可见控件是 `<label for>`，页面自己的点击处理会给 label 加 `zpchecked` 类；现在脚本优先点击关联 label、默认选择器包含 `.zm_key li label` / `.zpchecked`，并且状态检测区分「真实 input:checked」与「视觉标记」，遇到“radio 已勾选但页面无任何标记”的错位状态会重新点击把视觉同步过来。
>
> 1.2.1 变更：修复宿主私有日志 `cache/lumen.log` 从未真正创建的问题——`RandomAccessFile` 的 mode 只接受 `r/rw/rws/rwd`，`"a"` 会抛异常并被静默吞掉，现改用 `FileOutputStream(file, true)` 追加并在失败时向 Xposed 日志报告一次。
>
> 1.2.0 变更：答题链路加入**页面改版自动适配**——题目/选项/题型优先用原生控件与隐藏字段锚点识别（类名选择器降级为补充信号），可从点击结果自动学习未知的选中样式，支持运行时下发选择器规则，扫描/填写失败自动导出 DOM，并在结构无法识别时用截图视觉兜底。详见下文「页面改版自动适配」。
>
> 1.1.0 变更：已移除所有监考对抗功能（人脸采集停用、屏幕监控上报屏蔽、监考事件拦截、防截屏解除、网页可见性/焦点伪造）。保留的「反检测」只针对**避免宿主检测模块、Root、Xposed 环境**本身，以及隐藏注入脚本的自动化标记。是否在考试中使用由用户自行判断并承担相应合规责任。

## 功能

### 答题（默认开启，手动/自动两种模式）
- 同时适配平台 WebView 与腾讯 X5 WebView，页面加载完成后注入 `probe.js` 提取题目。
- 解析顺序：**AXE 题库 3.0 → 本地题库（精确 + 模糊匹配）→ 自定义 HTTP 接口 → AI 兜底（OpenAI 兼容接口）**。
- 题干或选项是图片时，自动滚动截取整道题交给视觉模型（`vision_on`）。
- 支持单选、多选、判断、填空，以及简答/论述/计算题。
- 自动答题通过**模拟用户操作**完成：选择题优先用**真实触屏事件**——原生侧向 WebView 注入 `MotionEvent`（`SOURCE_TOUCHSCREEN`，DOWN/UP 间隔 55–95ms，落点在选项框中心带随机偏移），由 WebView 的触摸分发链路产生受信任的 pointer/touch/click；注入失败或某个选项没被选中时再回退到脚本模拟点击（pointer/mouse 按下抬起 + click）。填空与简答题模拟聚焦、全选并通过编辑命令键入文本。两种方式都只由页面自身的点击/输入处理逻辑更新状态，不直接写隐藏字段或选中类名；已有选项会被再次点击取消，已选中的不会重复点击。填完后回读校验；「自动下一题」可开，整卷提交仍需手动确认。
- **页面改版自动适配**：题目容器、选项、题型优先从原生控件（`input[type=radio|checkbox]`、`textarea`、`contenteditable`）和隐藏字段锚点（`questionId` / `type<id>` / `qid`）识别，类名选择器只是补充信号；选项的选中状态除了常见 class 与 `input:checked`，还会从一次点击引起的 DOM 变化中自动学习新类名；选择器规则可以在运行时下发（`answer.probe_rules`），改版时不必重装模块。
- 悬浮球「答」：点击答当前页；长按切换自动/手动模式。音量键可绑定为答题触发器（同一按键连按两次会导出当前页面结构到日志）。**音量＋**：在答题页上重新向 AI 发送请求（忽略缓存与题库，新答案覆盖旧答案），适合对同一道简答/论述题多要几个不同版本。
- 扫描不到题目或回填失败时会自动把页面结构导出到日志（每 30 秒最多一次）；页面结构无法识别但仍能在正文里看到题型、页面上有原生单选/多选题组时，若配置了视觉模型且开启 `blind_vision`，会截图交给视觉模型并按其给出的字母直接点击选项。
- 未命中时可查看运行日志定位解析或题库问题。

### 页面改版自动适配（1.2.0）

学习通改版时最先变化的是混淆类名与隐藏字段名，`probe.js` 因此按「稳定信号优先」的顺序识别页面：

| 环节 | 主要信号（稳定） | 备用信号 |
|---|---|---|
| 题目容器 | `input[name=questionId\|qid]` 锚点向上找含作答控件且有题干文字的块 | 规则选择器（类名）→ 结构启发式：同名单选/多选组的最小公共祖先、文本输入/编辑器控件向上合并、`A.`/`B.` 序号开头的同级选项组 |
| 选项与字母 | 原生 `radio/checkbox` 的 `value`/`orichoice`/`choice_name`，或选项原文前缀 `A.` | ARIA `role=radio/checkbox/option` → 文本序号选项 → 按同级位置 A/B/C 推断 |
| 题型 | 隐藏 `type<qid>` 字段、`data-type`、题干中的题型字样 | 控件推断：≥2 checkbox→多选，≥2 radio→判断/单选，仅文本控件→填空/简答 |
| 选中状态 | `input:checked`、常见选中 class、`aria-checked/selected`、`data-selected` | 点击前后 DOM 差分：自动登记本次点击里唯一出现的新类名作为选中信号 |
| 点击目标 | 选项元素本体、内部原生 input、`.Answer`/`label`/`li` | 最近的可交互祖先（`role`、`onclick`、`tabindex`、`cursor:pointer`） |
| 题干 | `STEM_SEL` 规则 | 克隆题目块并剥除输入框/选项/编辑器后的文本 |

其他兜底：
- **运行时规则**：配置项 `answer.probe_rules`（JSON 字符串）会在注入 `probe.js` 后立即调用 `__lumen.setRules(...)` 追加规则，格式 `{"roots":[...],"options":[...],"stems":[...],"selected":[...]}`，也可在页面里用 `window.__lumenRules = {...}` 预置。规则只追加，不会清空内置项。
- **失败自诊断**：扫描结果为空或回填后没有任何写入时，自动执行 `Js.DUMP` 把页面结构写入日志（同一页面 30 秒内只导一次），便于针对新版页面补规则。
- **截图视觉兜底**（`answer.ai.blind_vision`，默认开启，需已配置视觉模型）：页面正文含题型字样、页面上存在一组原生单选/复选控件但结构无法识别时，截图 → 视觉模型 → 按返回字母调用 `blindFill` 模拟点击对应选项。仅处理选择题组，不支持的页面只提示「没有发现题目」。

> 边界：合成事件的 `isTrusted` 为 `false`，如果页面专门校验事件可信度或完全用 Canvas 绘制题目，前端适配无法覆盖；这类情况只能靠截图兜底或提示人工处理。

### 反检测（避免宿主发现模块/Xposed/Root）
- **检测器对抗**（`detect_guard`）：接管学习通内置及第三方加固的环境检测入口（梆梆 everisk、百度 mshield、coralline sea01、study.util 等），并拦截检测线程触发的 `Runtime.exit/halt` 查杀。
- **隐藏页面自动化标记**（`webview_stealth`）：注入脚本中隐藏 `navigator.webdriver`、`cdc_*` 全局变量，并让注入的辅助对象（`window.__lumen`、`window.__lumenStealth`）不可枚举。
- **深度环境伪装（高级，默认关闭）**（`hide_env`）：屏蔽 su/Magisk 路径、Root 管理应用包名、Xposed 框架调用栈。会全局影响宿主的文件与包名查询，仅在需要时开启。
- 不再包含：人脸采集/截屏监控停用、监控上报拦截、防截屏解除、持久化 `visibilityState`/焦点伪造。学习通通过 `FLAG_SECURE` 实现的防截屏会被保留，因此图片题截图在启用了防截屏的页面上可能无法取得画面。

### 去广告
- 拦截开屏广告落地页 Activity、跳过广告预加载、丢弃广告对象（`ads.on` / `ads.block_activity`）。

### 设置界面
- 程序化自绘 UI（无需资源框架），改动自动保存并推送给正在运行的学习通。
- AXE Token 注册/查询剩余次数、AI 连接测试。
- 配置只保存在：模块私有 SharedPreferences（经 `xposedsharedprefs` 供宿主读取）+ 宿主私有目录 `files/lumen_config.json`。**不写入公共存储**（配置包含 Token 和 API Key）。
- 配置广播通道使用模块自定义的签名级权限 `com.goutou.junshi.permission.CONFIG`，只有同一签名的模块本尊可以推送/拉取配置或请求清空日志，其他本机应用无法注入配置或窃取 Token/Key。

## 配置项（JSON 结构）

模块会生成/读写如下结构的配置（设置界面保存时会保留界面未管理的键，如 `bank_inline`、`debug_dump`、`max_tokens` 等）：

```json
{
  "v": 1,
  "stealth": {
    "on": true,
    "detect_guard": true,
    "webview_stealth": true,
    "hide_env": false
  },
  "ads": { "on": true, "block_activity": true },
  "answer": {
    "on": true,
    "mode": "auto",
    "bank_enabled": true,
    "auto_fill": true,
    "touch_tap": true,
    "auto_next": false,
    "ball": true,
    "toast": true,
    "volume_key": "down",
    "delay_ms": 900,
    "banks": [],
    "bank_file": "",
    "bank_inline": [],
    "axe_token": "",
    "axe_base": "https://tk.wanjuantiku.com",
    "axe_course": "",
    "axe_ai": false,
    "ai": {
      "on": false,
      "base": "https://api.deepseek.com",
      "path": "/chat/completions",
      "model": "deepseek-chat",
      "key": "",
      "timeout_ms": 20000,
      "max_tokens": 2048,
      "vision_on": true,
      "vision_base": "",
      "vision_model": "",
      "vision_key": "",
      "vision_prompt": "",
      "system": "",
      "effort": "low",
      "blind_vision": true
    },
    "probe_rules": ""
  }
}
```

旧版本配置中的 `stealth.proctor`、`stealth.unblock_capture` 会被忽略，并在下一次从设置界面保存时丢弃。

- 本地题库文件：每行「题干 TAB 答案」，路径需是宿主进程能读取的位置；更推荐用配置里的 `bank_inline` 字符串数组，在设备上不依赖存储权限。
- 自定义题库接口 URL 模板：`{q}` 题干（必填）、`{type}` 题型代码、`{mtype}` 题型名称、`{opts}` 选项列表。返回 JSON 中包含 `answer` / `result` / `data.answer` 任一字段即可。

## 构建

项目是标准 Android Gradle 工程（Android Gradle Plugin 8.7.3 + Gradle 8.11.1），可以直接用 Android Studio 打开，也可以用命令行构建。

要求：
- JDK 17 或更高（推荐 JDK 17/21）。
- Android SDK Platform 35（`compileSdk 35`，`targetSdk 34`，`minSdk 26`）。
- 首次构建需要联网下载 Gradle 发行包与 AGP 依赖；之后可离线构建。

```bash
# Linux / macOS
./gradlew assembleDebug     # 调试包
./gradlew assembleRelease   # 发布包（需要签名，见下）

# Windows
gradlew.bat assembleDebug
gradlew.bat assembleRelease
```

如果所在文件系统没有保留可执行位，可以把 `./gradlew` 换成 `sh gradlew`（首次运行会下载 Gradle 8.11.1 发行包并校验 SHA-256）。

产物位于：
- `app/build/outputs/apk/debug/app-debug.apk`
- `app/build/outputs/apk/release/app-release.apk`

Android SDK 路径可以通过环境变量 `ANDROID_HOME` / `ANDROID_SDK_ROOT` 指定，或按 Android Studio 惯例写在项目根目录的 `local.properties`（`sdk.dir=...`，已加入 `.gitignore`）。

### 版本号

版本号只在 `app/build.gradle` 维护：

```groovy
versionCode 12
versionName '1.5.0'
```

### 发布签名

`app/build.gradle` 按以下顺序读取签名配置，**不会**把密码写进仓库：

1. 项目根目录 `keystore.properties`（参考 `keystore.properties.example`，已加入 `.gitignore`）：
   ```properties
   storeFile=keystore/release.jks
   storePassword=...
   keyAlias=...
   keyPassword=...
   ```
2. 环境变量：`KEYSTORE_FILE`、`KEYSTORE_PASSWORD`、`KEY_ALIAS`、`KEY_PASSWORD`（适合 CI）。
3. 都没有时，`assembleRelease` 会回退到 debug 签名密钥，仅用于本地验证；正式分发请配置自己的签名。

可以用 JDK 自带工具生成密钥：

```bash
keytool -genkeypair -keystore keystore/release.jks -alias goutoujunshi \
  -keyalg RSA -keysize 2048 -validity 10000
```

### Xposed API 依赖

`xposed-stub/` 是 Xposed API 82 的编译期桩（`compileOnly`，不会打进 APK），作为本地 Gradle 子模块存在，因此构建不依赖 `api.xposed.info` 是否可访问。若想改用官方 Maven 依赖，可在 `app/build.gradle` 中把 `compileOnly project(':xposed-stub')` 替换为：

```groovy
compileOnly 'de.robv.android.xposed:api:82'
```

并在 `settings.gradle` 的仓库中加入 `maven { url 'https://api.xposed.info/' }`。

### CI

`.github/workflows/android.yml` 会在 push / pull request 时执行：`./gradlew test`、`npm ci && npm test`、`./gradlew assembleRelease`，并上传 APK 构建产物。

## 测试

```bash
# Java 单元测试（JUnit 4，JVM 本地测试，不需要设备）
./gradlew test

# 页面脚本回归测试（jsdom）
npm ci
npm test          # 等价于 node test/probe.test.mjs
# 或者通过 Gradle 任务： ./gradlew jsTest
```

包含：
- `app/src/test/java/com/goutou/junshi/answer/NormTest.java`：答案归一化（选择/判断/填空/简答）。
- `app/src/test/java/com/goutou/junshi/answer/AxeBankTest.java`：AXE 题库请求体与响应解析。
- `app/src/test/java/com/goutou/junshi/answer/AiBankTest.java`：AI 兜底请求、响应解析、答案提取与拒答处理。
- `test/probe.test.mjs`：jsdom 场景验证——原有题页的 `ping / scan / fill / verify / next`；**完全改版页**（无已知类名、无隐藏字段）的锚点识别与模拟点击；**未知选中类名**从点击差异中学习；运行时规则 `setRules` / `__lumenRules`；`blind / blindFill` 兜底；以及注入脚本的隐藏标记行为。

## 目录结构

```
app/
  build.gradle               应用模块配置（SDK、版本、签名、依赖）
  proguard-rules.pro         混淆规则占位（当前未开启 minify）
  src/main/
    AndroidManifest.xml      模块声明、权限与作用域
    assets/xposed_init       入口类 com.goutou.junshi.Entry
    assets/js/probe.js       注入答题页的脚本（扫描/填写/校验/下一题/截图框）
    assets/js/stealth.js     仅隐藏自动化标记的轻量脚本
    res/                     图标、主题、字符串与作用域数组
    java/com/goutou/junshi/
      Entry.java             模块入口
      core/                  启动流程、配置快照、广播通道、Hook 封装、日志、HTTP
      stealth/               检测器对抗（Detect）与可选环境伪装（Env）
      ads/                   开屏广告拦截
      answer/                答题引擎、题库/AI/视觉客户端、截图、悬浮球、音量键
      ui/                    设置界面与配置持久化
  src/test/java/...          JUnit 单元测试
xposed-stub/                 Xposed API 82 编译期桩（Android library 模块，不打进 APK）
test/probe.test.mjs          jsdom 页面脚本测试
package.json / package-lock  Node 测试依赖与脚本
settings.gradle              模块与仓库声明
build.gradle                 根构建脚本（AGP 版本）
gradle.properties            Gradle/Android 构建属性
gradle/wrapper/              Gradle Wrapper
gradlew / gradlew.bat        跨平台构建入口
keystore.properties.example  发布签名配置模板
.github/workflows/android.yml  CI 工作流
```

## 安装与启用

1. 安装 APK 到已启用 LSPosed/Xposed 的设备。
2. 在框架中启用模块，作用域**只勾选「学习通」**。
3. 强制停止学习通后重新打开；打开模块设置页按需配置题库/AI 并保存。
4. 首次运行可查看 Xposed 日志（TAG `Lumen`），宿主私有日志位于学习通缓存目录 `lumen.log`，设置页可请求清空。

## 隐私与安全

- 除用户主动配置的 AXE 题库、自定义接口和 OpenAI 兼容 AI 服务外，模块不会向其他服务器发送数据。
- API Key 与题库 Token 仅存于私有配置；配置广播需要签名级权限；日志只写宿主私有缓存目录；`allowBackup=false`。
- 不再申请存储权限。
- 模块会对学习通进程内若干类做 Hook（`Runtime.exit`、检测器类、WebView 加载回调等），宿主升级后类名或结构变化可能导致部分功能失效，但不影响宿主基本运行（所有 Hook 都异常隔离）。
- 自定义接口允许 `http://` 明文地址，如使用远程服务请尽量使用 HTTPS，避免 API Key 在传输中泄露。
